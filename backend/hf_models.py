"""Download GGUF models straight from Hugging Face: no LM Studio, no account, no API key.

search(q) finds GGUF repos (most downloaded first); files(repo) lists the model files in one with their sizes;
download(repo, file) fetches it in the background into <models dir>/huggingface/<owner>__<repo>/, resuming after
a pause or a lost connection, and checks it against the SHA-256 Hugging Face publishes. Split models
(name-00001-of-00003.gguf) download all their parts. Finished files show up in the model list right away and run
on Balsada's own llama-server.
"""
from __future__ import annotations

import ctypes
import hashlib
import os
import re
import shutil
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

from glimmer import MODELS_DIR

HF = "https://huggingface.co"
DEST_ROOT = MODELS_DIR / "huggingface"
SPARE_BYTES = 2 * 1024**3
_REPO_RE = re.compile(r"^[\w.-]+/[\w.-]+$")
_SPLIT_RE = re.compile(r"-(\d{5})-of-(\d{5})\.gguf$", re.I)
_PREFERRED = ["Q4_K_M", "Q4_K_XL", "MXFP4", "Q4_K_S", "IQ4_XS", "Q5_K_M", "Q4_0", "Q3_K_M", "Q6_K", "Q8_0"]
_HELPER_PREFIXES = ("eagle", "mtp-", "dflash-", "draft-")

_lock = threading.Lock()
_jobs: Dict[str, Dict[str, Any]] = {}
_cancel: Dict[str, threading.Event] = {}


def ram_bytes() -> int:
    if sys.platform == "win32":
        class MS(ctypes.Structure):
            _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                        ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                        ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                        ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
        m = MS()
        m.dwLength = ctypes.sizeof(MS)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
            return int(m.ullTotalPhys)
    try:
        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except (ValueError, OSError, AttributeError):
        return 0


def parse_repo(text: str) -> Optional[str]:
    """'owner/repo', or any huggingface.co link to a repo or file -> 'owner/repo'."""
    t = text.strip()
    m = re.match(r"^(?:https?://)?(?:www\.)?(?:huggingface\.co|hf\.co)/([\w.-]+/[\w.-]+)", t)
    if m:
        return m.group(1)
    return t if _REPO_RE.match(t) else None


def search(q: str) -> Dict[str, Any]:
    """GGUF chat models plus image models (FLUX, SDXL...), most downloaded first."""
    q = q.strip()
    repo = parse_repo(q)
    if repo and "/" in q and " " not in q:
        return {"results": [{"id": repo, "downloads": None, "likes": None}], "ram": ram_bytes()}
    seen: Dict[str, Dict[str, Any]] = {}
    for extra in ({"filter": "gguf"}, {"pipeline_tag": "text-to-image"}):
        r = httpx.get(f"{HF}/api/models", params={"search": q, "sort": "downloads", "direction": "-1",
                                                   "limit": 25, **extra}, timeout=20)
        r.raise_for_status()
        for m in r.json():
            seen.setdefault(m["id"], {"id": m["id"], "downloads": m.get("downloads"), "likes": m.get("likes"),
                                      "task": m.get("pipeline_tag") or ""})
    out = sorted(seen.values(), key=lambda m: -(m["downloads"] or 0))[:30]
    return {"results": out, "ram": ram_bytes()}


_IMAGE_TASKS = ("text-to-image", "image-to-image", "image-text-to-image")
_DIFFUSERS_PART = re.compile(r"(diffusion_pytorch_model|model)(-\d{5}-of-\d{5})?\.safetensors$", re.I)


def image_folder(path: str) -> str:
    """Which subfolder of Balsada's image models folder a file belongs in (diffusion_models, text_encoders, vae, loras)."""
    low = path.lower()
    m = re.search(r"split_files/([\w-]+)/", low)
    if m:
        return m.group(1)
    name = low.rsplit("/", 1)[-1]
    if "lora" in low:
        return "loras"
    if "vae" in name or name.startswith("ae."):
        return "vae"
    if any(t in name for t in ("clip", "t5", "text_encoder", "umt5", "qwen", "llava", "mistral")):
        return "text_encoders"
    return "diffusion_models"


def image_root() -> Path:
    try:
        import model_catalog
        return Path(model_catalog.hardware()["image_dir"])
    except Exception:
        return MODELS_DIR / "image"


def _is_image_repo(repo: str) -> bool:
    try:
        meta = httpx.get(f"{HF}/api/models/{repo}", timeout=15).json()
        tag = meta.get("pipeline_tag") or ""
        if tag in _IMAGE_TASKS:
            return True
        lib = (meta.get("library_name") or "").lower()
        return lib in ("diffusers", "comfyui") or any(t in repo.lower() for t in ("flux", "sdxl", "stable-diffusion"))
    except Exception:
        return any(t in repo.lower() for t in ("flux", "sdxl", "stable-diffusion"))


def files(repo: str) -> Dict[str, Any]:
    if not _REPO_RE.match(repo):
        raise ValueError("That isn't a Hugging Face repo name (owner/name).")
    r = httpx.get(f"{HF}/api/models/{repo}/tree/main", params={"recursive": "true"}, timeout=20)
    if r.status_code in (401, 403, 404):
        raise ValueError("That repo doesn't exist, or it needs a Hugging Face login (gated models aren't supported).")
    r.raise_for_status()
    image = _is_image_repo(repo)
    root = image_root() if image else None
    groups: Dict[str, Dict[str, Any]] = {}
    for f in r.json():
        p = f.get("path", "")
        low = p.lower()
        if f.get("type") != "file":
            continue
        if not (low.endswith(".gguf") or (image and low.endswith(".safetensors"))):
            continue
        if "mmproj" in low or "imatrix" in low:          # vision projector / calibration data, not a chat model
            continue
        base = low.rsplit("/", 1)[-1]
        if base.startswith(_HELPER_PREFIXES) or low.startswith("mtp/"):  # speculative-decoding drafts, not models
            continue
        if image and low.endswith(".safetensors") and "/" in p and _DIFFUSERS_PART.search(base):
            continue                                     # diffusers-format pieces; the single files are what's wanted
        m = _SPLIT_RE.search(p)
        key = p[: m.start()] + ".gguf" if m else p
        g = groups.setdefault(key, {"file": key, "parts": [], "size": 0})
        part = {"path": p, "size": f.get("size") or 0, "sha256": (f.get("lfs") or {}).get("oid") or ""}
        if image:
            part.update(repo=repo, folder=image_folder(p), dest=str(root / image_folder(p) / Path(p).name))
        g["parts"].append(part)
        g["size"] += f.get("size") or 0
    items = []
    for g in groups.values():
        g["parts"].sort(key=lambda x: x["path"])
        name = Path(g["file"]).name
        quant = next((q for q in _PREFERRED + ["Q2_K", "Q3_K_S", "Q5_K_S", "Q5_0", "BF16", "F16", "F32", "FP8"]
                      if q.lower() in name.lower()), "")
        first = g["parts"][0]
        dest = Path(first["dest"]) if image else _final_path(repo, first["path"])
        items.append({"file": g["file"], "name": name, "size": g["size"], "parts": len(g["parts"]), "quant": quant,
                      "downloaded": dest.exists(), "folder": first.get("folder", "")})
    rank = {q: i for i, q in enumerate(_PREFERRED)}
    if image:
        order = {"diffusion_models": 0, "text_encoders": 1, "vae": 2, "loras": 3}
        items.sort(key=lambda x: (order.get(x["folder"], 9), rank.get(x["quant"], 50), x["size"]))
    else:
        items.sort(key=lambda x: (rank.get(x["quant"], 99), x["size"]))
    ram = ram_bytes()
    main = [i for i in items if not image or i["folder"] == "diffusion_models"] or items
    rec = next((i["file"] for i in main if not ram or i["size"] < ram * 0.6), main[0]["file"] if main else "")
    return {"repo": repo, "files": items, "recommended": rec, "ram": ram, "image": image,
            "image_dir": str(root) if root else "", "_groups": groups}


def _final_path(repo: str, path: str) -> Path:
    safe = repo.replace("/", "__")
    dest = (DEST_ROOT / safe / path).resolve()
    if DEST_ROOT.resolve() not in dest.parents:
        raise ValueError("Unexpected file path in that repo.")
    return dest


def status() -> Dict[str, Any]:
    with _lock:
        return {"downloads": [dict(j) for j in _jobs.values()], "folder": str(DEST_ROOT), "ram": ram_bytes()}


def _set(key: str, **kw: Any) -> None:
    with _lock:
        _jobs[key].update(kw)


def _fetch(key: str, repo: str, part: Dict[str, Any], done_before: int, total: int, stop: threading.Event) -> bool:
    dest = Path(part["dest"]) if part.get("dest") else _final_path(repo, part["path"])
    repo = part.get("repo") or repo
    if dest.exists() and dest.stat().st_size == part["size"]:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    have = tmp.stat().st_size if tmp.exists() else 0
    if have > part["size"]:
        tmp.unlink()
        have = 0
    sha = hashlib.sha256()
    if have:
        _set(key, status="checking", detail="Checking what's already downloaded")
        with open(tmp, "rb") as f:
            for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
                sha.update(chunk)
    url = f"{HF}/{repo}/resolve/main/{part['path']}"
    headers = {"Range": f"bytes={have}-"} if have else {}
    _set(key, status="downloading", detail="", done=done_before + have,
         progress=int((done_before + have) * 100 / total) if total else 0)
    with httpx.stream("GET", url, headers=headers, follow_redirects=True,
                      timeout=httpx.Timeout(60.0, connect=30.0)) as r:
        if have and r.status_code == 200:
            have, sha = 0, hashlib.sha256()
            tmp.unlink(missing_ok=True)
        elif r.status_code not in (200, 206):
            raise RuntimeError(f"Hugging Face answered HTTP {r.status_code}.")
        t0, n0 = time.time(), have
        with open(tmp, "ab") as f:
            for chunk in r.iter_bytes(1024 * 1024):
                if stop.is_set():
                    return False
                f.write(chunk)
                sha.update(chunk)
                have += len(chunk)
                dt = time.time() - t0
                cur = done_before + have
                _set(key, done=cur, progress=int(cur * 100 / total) if total else 0,
                     speed=int((have - n0) / dt) if dt > 1 else 0)
    if have != part["size"]:
        raise RuntimeError(f"Got {have} of {part['size']} bytes; press Download again to resume.")
    if part["sha256"] and sha.hexdigest() != part["sha256"]:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("The file didn't match Hugging Face's checksum and was deleted. Try again.")
    os.replace(tmp, dest)
    return True


def _worker(key: str, repo: str, parts: List[Dict[str, Any]], total: int, stop: threading.Event) -> None:
    try:
        done = 0
        for p in parts:
            if not _fetch(key, repo, p, done, total, stop):
                _set(key, status="paused", speed=0, detail="Paused; press Download to resume")
                return
            done += p["size"]
        first = parts[0]
        _set(key, status="done", progress=100, done=total, speed=0,
             detail=_jobs[key].get("done_detail") or "Ready in your model list",
             path=first.get("dest") or str(_final_path(repo, first["path"])))
        try:
            import models
            models.invalidate_model_scan()
        except Exception:
            pass
    except Exception as exc:
        _set(key, status="error", speed=0, detail=str(exc))


def download(repo: str, file: str) -> Dict[str, Any]:
    info = files(repo)
    g = info["_groups"].get(file)
    if not g:
        raise ValueError("That file isn't in the repo.")
    key = f"{repo}/{file}"
    if info.get("image"):
        return download_parts(key, Path(file).name, g["parts"],
                              done_detail=f"Ready in {Path(g['parts'][0]['dest']).parent}")
    with _lock:
        cur = _jobs.get(key)
        if cur and cur["status"] in ("queued", "checking", "downloading"):
            return dict(cur)
    DEST_ROOT.mkdir(parents=True, exist_ok=True)
    have = sum((_final_path(repo, p["path"]).with_name(Path(p["path"]).name + ".part").stat().st_size
                if _final_path(repo, p["path"]).with_name(Path(p["path"]).name + ".part").exists() else 0)
               for p in g["parts"])
    free = shutil.disk_usage(DEST_ROOT).free
    need = g["size"] - have + SPARE_BYTES
    if free < need:
        raise ValueError("Not enough disk space: %.1f GB needed in %s, %.1f GB free."
                         % (need / 1024**3, DEST_ROOT, free / 1024**3))
    stop = threading.Event()
    with _lock:
        _cancel[key] = stop
        _jobs[key] = {"key": key, "repo": repo, "file": file, "name": Path(file).name, "status": "queued",
                      "progress": 0, "done": 0, "total": g["size"], "speed": 0, "detail": ""}
    threading.Thread(target=_worker, args=(key, repo, g["parts"], g["size"], stop), daemon=True,
                     name="hf-download").start()
    return dict(_jobs[key])


def download_parts(key: str, name: str, parts: List[Dict[str, Any]], done_detail: str = "") -> Dict[str, Any]:
    """Download a set of files from any repos to explicit places (used for image models).
    Each part: {"repo", "path", "size", "sha256", "dest"}."""
    with _lock:
        cur = _jobs.get(key)
        if cur and cur["status"] in ("queued", "checking", "downloading"):
            return dict(cur)
    total = sum(p["size"] for p in parts)
    have = 0
    for p in parts:
        d = Path(p["dest"])
        d.parent.mkdir(parents=True, exist_ok=True)
        if d.exists() and d.stat().st_size == p["size"]:
            have += p["size"]
        elif d.with_name(d.name + ".part").exists():
            have += d.with_name(d.name + ".part").stat().st_size
    root = Path(parts[0]["dest"]).parent
    free = shutil.disk_usage(root).free
    need = total - have + SPARE_BYTES
    if free < need:
        raise ValueError("Not enough disk space: %.1f GB needed on %s, %.1f GB free."
                         % (need / 1024**3, root.anchor or root, free / 1024**3))
    stop = threading.Event()
    with _lock:
        _cancel[key] = stop
        _jobs[key] = {"key": key, "repo": parts[0]["repo"], "file": parts[0]["path"], "name": name, "status": "queued",
                      "progress": 0, "done": 0, "total": total, "speed": 0, "detail": "", "done_detail": done_detail}
    threading.Thread(target=_worker, args=(key, parts[0]["repo"], parts, total, stop), daemon=True,
                     name="hf-download").start()
    return dict(_jobs[key])


def pause(key: str) -> Dict[str, Any]:
    ev = _cancel.get(key)
    if ev:
        ev.set()
    return status()
