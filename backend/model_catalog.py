"""A short, hand-picked list of local models to download in one click (Settings > Models > Local models).

Chat models are GGUF files that run on Balsada's own llama-server. Image models (FLUX) go straight into
Balsada's own models folder (<models dir>/image/<kind>).

Sizes, context lengths and "already downloaded" are read live from Hugging Face and this computer, not typed in
here, so the list stays honest when a repo changes. Each model is tagged with how it fits this machine:
  gpu      fits in the graphics card's memory (fastest)
  ram      runs, but part of it lives in system memory (slower)
  too_big  more than this computer can hold
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

import hf_models
from glimmer import MODELS_DIR

HF = "https://huggingface.co"
GB = 1024**3

CHAT = [
    ("qwen3.8-27b", "Qwen3.8 27B", "Best all-round agent model; long context stays fast", "unsloth/Qwen3.8-27B-GGUF"),
    ("qwen4-35b-a3b", "Qwen4 35B-A3B", "Mixture-of-experts with very long memory; quick for its size", "unsloth/Qwen4-35B-A3B-GGUF"),
    ("nemotron-3.5-bolt", "Nemotron 3.5 Bolt", "NVIDIA's 74B mixture-of-experts in a 2-bit build",
     "nvidia/NVIDIA-Nemotron-3.5-Bolt-74B-A9B-24GB-GGUF"),
    ("qwen3.6-35b-a3b", "Qwen3.6 35B-A3B", "Bigger mixture-of-experts; strong writer and coder", "unsloth/Qwen3.6-35B-A3B-GGUF"),
    ("gemma-4-26b-a4b", "Gemma 4 26B-A4B", "Google's mixture-of-experts; warm, natural conversation", "unsloth/gemma-4-26B-A4B-it-GGUF"),
    ("gemma-4-12b", "Gemma 4 12B", "Good companion chat that runs on most laptops", "unsloth/gemma-4-12b-it-GGUF"),
    ("mistral-small-3.2", "Mistral Small 3.2 24B", "Steady, follows instructions well", "unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF"),
    ("gpt-oss-20b", "gpt-oss 20B", "OpenAI's open model; good at reasoning and tools", "ggml-org/gpt-oss-20b-GGUF"),
    ("qwen3.5-9b", "Qwen3.5 9B", "Small and quick; fits a 6-8 GB graphics card", "unsloth/Qwen3.5-9B-GGUF"),
    ("ministral-3-8b", "Ministral 3 8B", "Mistral's small model; light and fast", "mistralai/Ministral-3-8B-Instruct-2512-GGUF"),
    ("nemotron-3.5-bolt-e4b", "Nemotron 3.5 Bolt E4B", "Tiny NVIDIA model for older or low-memory machines",
     "unsloth/NVIDIA-Nemotron-3.5-Bolt-E4B-GGUF"),
    ("gemma-4-e4b", "Gemma 4 E4B", "Tiny and very fast; good for quick replies", "unsloth/gemma-4-E4B-it-GGUF"),
    ("qwen3.8-flash-next", "Qwen3.8 Flash Next", "Frontier-scale mixture-of-experts", "unsloth/Qwen3.8-Flash-Next-GGUF"),
]

# Image models. folder = subfolder of Balsada's image models folder.
IMAGE = [
    {"id": "flux2-klein-4b", "name": "FLUX.2 klein 4B",
     "blurb": "Fast, sharp images in about 4 steps; fits a 6 GB graphics card. Free to use (Apache 2.0)",
     "files": [
         ("black-forest-labs/FLUX.2-klein-4b-fp8", "flux-2-klein-4b-fp8.safetensors", "diffusion_models"),
         ("Comfy-Org/Flux-2-Klein-4B", "split_files/text_encoders/qwen_3_4b.safetensors", "text_encoders"),
         ("Comfy-Org/Flux-2-Klein-4B", "split_files/vae/flux2-vae.safetensors", "vae"),
     ]},
    {"id": "flux1-schnell", "name": "FLUX.1 schnell",
     "blurb": "The classic fast FLUX, all in one file; part of it runs from system memory on a 6 GB card. Apache 2.0",
     "files": [("Comfy-Org/Flux-1-Schnell", "flux1-schnell-fp8.safetensors", "checkpoints")]},
]

_cache: Dict[str, Any] = {"at": 0.0, "data": None}
_cache_lock = threading.Lock()
_hw: Dict[str, Any] = {}


# ---------------------------------------------------------------- this computer
def _vram() -> tuple[int, str]:
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=8,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.strip().splitlines()
        if out:
            name, mib = out[0].rsplit(",", 1)
            return int(float(mib)) * 1024**2, name.strip()
    except Exception:
        pass
    return 0, ""


def hardware() -> Dict[str, Any]:
    if not _hw:
        vram, gpu = _vram()
        _hw.update(ram=hf_models.ram_bytes(), vram=vram, gpu=gpu)
    return {**_hw, "image_dir": str(MODELS_DIR / "image")}


def _fit(size: int, hw: Dict[str, Any], image: bool = False) -> str:
    if not size:
        return "unknown"
    # image models: the text encoder can sit in system memory, so the diffusion model alone is what must fit the card
    if hw["vram"] and size + 0.8 * GB <= hw["vram"]:
        return "gpu"
    if not hw["ram"] or size + 4 * GB <= hw["ram"]:
        return "ram"
    return "too_big"


# ---------------------------------------------------------------- Hugging Face lookups
def _tree(repo: str) -> List[Dict[str, Any]]:
    r = httpx.get(f"{HF}/api/models/{repo}/tree/main", params={"recursive": "true"}, timeout=20)
    r.raise_for_status()
    return r.json()


def _chat_entry(cid: str, name: str, blurb: str, repo: str, hw: Dict[str, Any]) -> Dict[str, Any]:
    e: Dict[str, Any] = {"id": cid, "kind": "chat", "name": name, "blurb": blurb, "repo": repo}
    try:
        info = hf_models.files(repo)
        items = info["files"]
        if not items:
            raise ValueError("no GGUF files")
        pick = next((i for q in ("Q4_K_M", "Q4_K_XL", "MXFP4") for i in items if i["quant"] == q), None) or next(
            (i for i in items if i["file"] == info["recommended"]), items[0])
        if _fit(pick["size"], hw) == "too_big":
            # the usual size won't fit; offer the biggest smaller build (3-bit and up) that does, if there is one
            fits = [i for i in items if _fit(i["size"], hw) != "too_big" and i["quant"] not in ("BF16", "F16", "F32")
                    and not any(t in i["name"].upper() for t in ("IQ1", "IQ2", "Q2_K"))]
            if fits:
                pick = max(fits, key=lambda i: i["size"])
        e.update(file=pick["file"], size=pick["size"], quant=pick["quant"], downloaded=pick["downloaded"],
                 fit=_fit(pick["size"], hw))
        try:
            meta = httpx.get(f"{HF}/api/models/{repo}", timeout=15).json()
            e["context"] = int((meta.get("gguf") or {}).get("context_length") or 0)
        except Exception:
            e["context"] = 0
        if pick["downloaded"]:
            e["path"] = str(hf_models._final_path(repo, pick["file"]))
    except Exception as exc:
        e.update(error=f"Couldn't check this model on Hugging Face ({exc})", size=0, fit="unknown")
    return e


def _image_parts(entry: Dict[str, Any], hw: Dict[str, Any]) -> List[Dict[str, Any]]:
    root = Path(hw["image_dir"])
    trees: Dict[str, List[Dict[str, Any]]] = {}
    parts = []
    for repo, path, folder in entry["files"]:
        if repo not in trees:
            trees[repo] = _tree(repo)
        f = next((x for x in trees[repo] if x.get("path") == path), None)
        if not f:
            raise ValueError(f"{path} is no longer in {repo}")
        parts.append({"repo": repo, "path": path, "size": f.get("size") or 0,
                      "sha256": (f.get("lfs") or {}).get("oid") or "", "dest": str(root / folder / Path(path).name),
                      "folder": folder})
    return parts


def _image_entry(entry: Dict[str, Any], hw: Dict[str, Any]) -> Dict[str, Any]:
    e: Dict[str, Any] = {"id": entry["id"], "kind": "image", "name": entry["name"], "blurb": entry["blurb"],
                         "repo": entry["files"][0][0]}
    try:
        parts = _image_parts(entry, hw)
        size = sum(p["size"] for p in parts)
        main = parts[0]["size"]
        e.update(size=size, fit=_fit(main, hw, image=True),
                 downloaded=all(Path(p["dest"]).exists() and Path(p["dest"]).stat().st_size == p["size"] for p in parts),
                 files=[{"name": Path(p["dest"]).name, "folder": p["folder"], "size": p["size"]} for p in parts])
    except Exception as exc:
        e.update(error=f"Couldn't check this model on Hugging Face ({exc})", size=0, fit="unknown")
    return e


CACHE_FILE = MODELS_DIR / "catalog-cache.json"
_refreshing = threading.Event()


def _lookup(hw: Dict[str, Any]) -> Dict[str, Any]:
    with ThreadPoolExecutor(max_workers=10) as ex:
        chat = list(ex.map(lambda c: _chat_entry(*c, hw), CHAT))
        image = list(ex.map(lambda i: _image_entry(i, hw), IMAGE))
    data = {"chat": chat, "image": image, "checked": time.time()}
    with _cache_lock:
        _cache.update(at=time.time(), data=data)
    try:
        CACHE_FILE.parent.mkdir(parents=True, exist_ok=True)
        CACHE_FILE.write_text(json.dumps(data), encoding="utf-8")
    except OSError:
        pass
    return data


def _refresh_in_background(hw: Dict[str, Any]) -> None:
    if _refreshing.is_set():
        return
    _refreshing.set()

    def run() -> None:
        try:
            _lookup(hw)
        finally:
            _refreshing.clear()
    threading.Thread(target=run, daemon=True, name="model-catalog").start()


def _mark_local(data: Dict[str, Any], hw: Dict[str, Any]) -> Dict[str, Any]:
    """'Downloaded' comes from this computer every time, even when the Hugging Face details are from the cache."""
    root = Path(hw["image_dir"])
    for e in data["chat"]:
        if e.get("file"):
            try:
                p = hf_models._final_path(e["repo"], e["file"])
                e["downloaded"] = p.exists()
                e["path"] = str(p) if p.exists() else ""
            except ValueError:
                pass
    for e in data["image"]:
        if e.get("files"):
            e["downloaded"] = all((root / f["folder"] / f["name"]).exists()
                                  and (root / f["folder"] / f["name"]).stat().st_size == f["size"] for f in e["files"])
    return data


def catalog(refresh: bool = False) -> Dict[str, Any]:
    """Answers at once from the last lookup (memory, then disk) and refreshes from Hugging Face in the background
    when that is over 10 minutes old. The very first lookup on a computer waits for Hugging Face."""
    hw = hardware()
    with _cache_lock:
        data, at = _cache["data"], _cache["at"]
    if data is None and not refresh:
        try:
            data = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
            at = float(data.get("checked") or 0)
            with _cache_lock:
                _cache.update(at=at, data=data)
        except (OSError, ValueError):
            data = None
    if data is None or refresh:
        data = _lookup(hw)
    elif time.time() - at > 600:
        _refresh_in_background(hw)
    data = json.loads(json.dumps(data))
    return {**_mark_local(data, hw), "hardware": hw, "refreshing": _refreshing.is_set()}


def _invalidate() -> None:
    pass  # 'downloaded' is re-read from disk on every call, so nothing cached needs clearing


def _find(mid: str) -> tuple[str, Any]:
    for c in CHAT:
        if c[0] == mid:
            return "chat", c
    for i in IMAGE:
        if i["id"] == mid:
            return "image", i
    raise ValueError("That model isn't in the list.")


def job_key(mid: str) -> str:
    return f"catalog/{mid}"


def download(mid: str) -> Dict[str, Any]:
    kind, c = _find(mid)
    hw = hardware()
    _invalidate()
    if kind == "chat":
        e = _chat_entry(*c, hw)
        if e.get("error"):
            raise ValueError(e["error"])
        return hf_models.download(e["repo"], e["file"])
    parts = _image_parts(c, hw)
    return hf_models.download_parts(job_key(mid), c["name"], parts, done_detail=f"Ready in {hw['image_dir']}")


def remove(mid: str) -> Dict[str, Any]:
    """Delete a downloaded catalog model's files from this computer (the UI confirms first)."""
    kind, c = _find(mid)
    hw = hardware()
    _invalidate()
    removed: List[str] = []
    if kind == "chat":
        e = _chat_entry(*c, hw)
        if e.get("file"):
            info = hf_models.files(e["repo"])
            for p in info["_groups"][e["file"]]["parts"]:
                f = hf_models._final_path(e["repo"], p["path"])
                for x in (f, f.with_name(f.name + ".part")):
                    if x.exists():
                        x.unlink()
                        removed.append(str(x))
        try:
            import models
            models.invalidate_model_scan()
        except Exception:
            pass
    else:
        # shared files (a text encoder another catalog model also uses) are kept
        keep: set = set()
        for other in IMAGE:
            if other["id"] != mid:
                for repo, path, folder in other["files"]:
                    keep.add(str(Path(hw["image_dir"]) / folder / Path(path).name))
        for repo, path, folder in c["files"]:
            f = Path(hw["image_dir"]) / folder / Path(path).name
            if str(f) in keep:
                continue
            for x in (f, f.with_name(f.name + ".part")):
                if x.exists():
                    x.unlink()
                    removed.append(str(x))
    return {"removed": removed}
