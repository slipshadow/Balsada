"""
Local Image Generation Model Slot for Balsada (Flux / Forge / Automatic1111 / ComfyUI).
Zero cloud APIs — connects to whichever local image generator is running on the user's PC
and saves generated PNGs straight into the companion's sandboxed Computer (Images/ folder).
"""
import base64
import json
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

import computer
import db

DEFAULT_IMAGE_SLOT = {
    "backend": "auto",  # auto | forge | comfyui
    "forge_url": "http://127.0.0.1:7860",
    "comfy_url": "http://127.0.0.1:8188",
    "model": "flux1-schnell-bnb-nf4.safetensors",
    "steps": 6,
    "width": 768,
    "height": 768,
}


def get_image_slot_config() -> Dict[str, Any]:
    saved = db.get_all_settings().get("image_model_slot") or {}
    return {**DEFAULT_IMAGE_SLOT, **(saved if isinstance(saved, dict) else {})}


def save_image_slot_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    merged = {**get_image_slot_config(), **cfg}
    db.set_setting("image_model_slot", merged)
    return merged


async def detect_image_backends() -> Dict[str, Any]:
    """Probes local Forge/Automatic1111 (7860) and ComfyUI (8188) and lists installed Flux/SD models."""
    import httpx

    cfg = get_image_slot_config()
    forge_url = cfg["forge_url"].rstrip("/")
    comfy_url = cfg["comfy_url"].rstrip("/")
    forge_ok = False
    comfy_ok = False
    models_found: List[str] = []

    async with httpx.AsyncClient(timeout=2.5) as client:
        try:
            r = await client.get(f"{forge_url}/sdapi/v1/sd-models")
            if r.status_code == 200:
                forge_ok = True
                for item in r.json() if isinstance(r.json(), list) else []:
                    name = item.get("model_name") or item.get("title") or ""
                    if name:
                        models_found.append(name)
        except Exception:
            pass

        try:
            r = await client.get(f"{comfy_url}/object_info/CheckpointLoaderSimple")
            if r.status_code == 200:
                comfy_ok = True
                info = r.json()
                ckpts = info.get("CheckpointLoaderSimple", {}).get("input", {}).get("required", {}).get("ckpt_name", [[]])[0]
                if isinstance(ckpts, list):
                    for c in ckpts:
                        if c not in models_found:
                            models_found.append(str(c))
        except Exception:
            pass

    return {
        "config": cfg,
        "forge_online": forge_ok,
        "comfy_online": comfy_ok,
        "ready": forge_ok or comfy_ok,
        "models": models_found[:50],
    }


async def _gen_via_forge(prompt: str, cfg: Dict[str, Any]) -> Optional[bytes]:
    import httpx

    url = cfg["forge_url"].rstrip("/")
    payload: Dict[str, Any] = {
        "prompt": prompt,
        "negative_prompt": "blurry, deformed, watermark, lowres",
        "steps": int(cfg.get("steps") or 6),
        "width": int(cfg.get("width") or 768),
        "height": int(cfg.get("height") or 768),
        "cfg_scale": 1.0 if "flux" in str(cfg.get("model", "")).lower() else 6.5,
    }
    if cfg.get("model"):
        payload["override_settings"] = {"sd_model_checkpoint": cfg["model"]}
    async with httpx.AsyncClient(timeout=180.0) as client:
        r = await client.post(f"{url}/sdapi/v1/txt2img", json=payload)
        if r.status_code != 200:
            return None
        imgs = (r.json() or {}).get("images") or []
        if not imgs:
            return None
        return base64.b64decode(imgs[0].split(",", 1)[-1])


async def _gen_via_comfy(prompt: str, cfg: Dict[str, Any]) -> Optional[bytes]:
    import asyncio
    import httpx

    url = cfg["comfy_url"].rstrip("/")
    ckpt = cfg.get("model") or "flux1-schnell-bnb-nf4.safetensors"
    is_flux = "flux" in ckpt.lower()
    workflow = {
        "3": {"class_type": "KSampler", "inputs": {
            "seed": int(time.time() * 1000) % 2147483647,
            "steps": int(cfg.get("steps") or (4 if is_flux else 20)),
            "cfg": 1.0 if is_flux else 7.0,
            "sampler_name": "euler",
            "scheduler": "simple",
            "denoise": 1.0,
            "model": ["4", 0],
            "positive": ["6", 0],
            "negative": ["7", 0],
            "latent_image": ["5", 0],
        }},
        "4": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
        "5": {"class_type": "EmptyLatentImage", "inputs": {
            "width": int(cfg.get("width") or 768),
            "height": int(cfg.get("height") or 768),
            "batch_size": 1,
        }},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 1]}},
        "7": {"class_type": "CLIPTextEncode", "inputs": {"text": "blurry, watermark, lowres", "clip": ["4", 1]}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["3", 0], "vae": ["4", 2]}},
        "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "balsada_gen", "images": ["8", 0]}},
    }
    async with httpx.AsyncClient(timeout=180.0) as client:
        r = await client.post(f"{url}/prompt", json={"prompt": workflow})
        if r.status_code != 200:
            return None
        pid = (r.json() or {}).get("prompt_id")
        if not pid:
            return None
        for _ in range(90):
            await asyncio.sleep(1.5)
            hr = await client.get(f"{url}/history/{pid}")
            if hr.status_code == 200:
                hist = (hr.json() or {}).get(pid)
                if hist and hist.get("outputs"):
                    for node_out in hist["outputs"].values():
                        imgs = node_out.get("images") or []
                        if imgs:
                            im = imgs[0]
                            vr = await client.get(
                                f"{url}/view",
                                params={"filename": im["filename"], "subfolder": im.get("subfolder", ""), "type": im.get("type", "output")},
                            )
                            if vr.status_code == 200:
                                return vr.content
    return None


async def generate_local_image(persona_id: str, prompt: str) -> Dict[str, Any]:
    """
    Generates an image using the configured local Image Model Slot (Flux via Forge/A1111 or ComfyUI)
    and saves it to <companion_computer>/Images/gen_<timestamp>.png.
    """
    clean_prompt = (prompt or "").strip()
    if not clean_prompt:
        return {"ok": False, "error": "Empty image prompt."}

    cfg = get_image_slot_config()
    backend = cfg.get("backend", "auto")
    img_bytes: Optional[bytes] = None
    used_backend = ""

    if backend in ("auto", "forge"):
        try:
            img_bytes = await _gen_via_forge(clean_prompt, cfg)
            if img_bytes:
                used_backend = "forge"
        except Exception:
            img_bytes = None

    if img_bytes is None and backend in ("auto", "comfyui"):
        try:
            img_bytes = await _gen_via_comfy(clean_prompt, cfg)
            if img_bytes:
                used_backend = "comfyui"
        except Exception:
            img_bytes = None

    if not img_bytes:
        return {
            "ok": False,
            "error": (
                "No local image generator responded. Start Flux in Forge/Automatic1111 "
                f"({cfg['forge_url']}) or ComfyUI ({cfg['comfy_url']}), or update your Image Model Slot in Models."
            ),
        }

    root = computer.get_computer_root(persona_id)
    img_dir = root / "Images"
    img_dir.mkdir(parents=True, exist_ok=True)
    fname = f"gen_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"
    rel_path = f"Images/{fname}"
    (img_dir / fname).write_bytes(img_bytes)
    media_url = f"http://127.0.0.1:8765/api/computer/media/{persona_id}/{rel_path}"
    return {
        "ok": True,
        "path": rel_path,
        "filename": fname,
        "url": media_url,
        "backend": used_backend,
        "model": cfg.get("model", ""),
        "prompt": clean_prompt,
    }
