"""
Gets Balsada's default model ready on first start, so a fresh install works without any manual setup:

  1. Balsada's IQ2_XXS quantization of Meta's Muse Glimmer 30B (8.1 GB, tuned with an importance matrix so it keeps
     the persona-relevant weights sharper), from GLIMMER_REPO. Until that repo is set, Unsloth's public
     UD-IQ2_XXS (10.7 GB) is used instead. Both are Apache-2.0, like the original model.
  2. a llama.cpp server to run it (official Windows Vulkan build, ~39 MB), unless one is already installed
  3. the persona add-ons (LoRAs) for Maya, Octovia and Madelynn, from the same repo

Downloads resume after a pause, a crash or a lost connection, and every file is checked against its SHA-256
before it is used. Files go to BALSADA_MODELS_DIR (default: ~/Models/Balsada); anything already there is reused.
"""
import hashlib
import os
import shutil
import threading
import time
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

_NEW_MODELS_DIR = Path.home() / "Models" / "Balsada"
_OLD_MODELS_DIR = Path.home() / "Models" / "MuseGlimmer"  # used before the rename; reused so nothing downloads twice
MODELS_DIR = Path(
    os.environ.get("BALSADA_MODELS_DIR") or os.environ.get("MUSE_MODELS_DIR")
    or (_OLD_MODELS_DIR if _OLD_MODELS_DIR.exists() and not _NEW_MODELS_DIR.exists() else _NEW_MODELS_DIR)
)
SERVER_DIR = MODELS_DIR / "llama.cpp"
LORA_DIR = MODELS_DIR / "lora"

# Hugging Face repo holding our model and the add-ons:
#   Muse-Glimmer-30B-IQ2_XXS.gguf, maya/maya-lora.gguf, octovia/octovia-lora.gguf, madelynn/madelynn-lora.gguf
# Set it here before publishing, or with the BALSADA_GLIMMER_REPO environment variable.
GLIMMER_REPO = os.environ.get("BALSADA_GLIMMER_REPO") or os.environ.get("MUSE_GLIMMER_REPO") or os.environ.get("MUSE_ADDONS_REPO") or ""
ADDONS_REPO = GLIMMER_REPO

OUR_BASE = {
    "label": "Muse Glimmer 30B",
    "file": "Muse-Glimmer-30B-IQ2_XXS.gguf",
    "url": f"https://huggingface.co/{GLIMMER_REPO}/resolve/main/Muse-Glimmer-30B-IQ2_XXS.gguf",
    "size": 8102257152,
    "sha256": "6f0803db0cfca99c56592ff2c96d5e55e2a1d6cd300ee922209bfbb539013d52",
}
UNSLOTH_BASE = {
    "label": "Muse Glimmer 30B",
    "file": "Muse-Glimmer-30B-UD-IQ2_XXS.gguf",
    "url": "https://huggingface.co/unsloth/Muse-Glimmer-30B-GGUF/resolve/main/Muse-Glimmer-30B-UD-IQ2_XXS.gguf",
    "size": 10746373152,
    "sha256": "3e9bd0e609df9d0121ba18c6556de496e7be880184cf22c5dbafbc0600875ad9",
}
BASE = OUR_BASE if GLIMMER_REPO else UNSLOTH_BASE
SERVER = {
    "label": "llama.cpp server",
    "file": "llama-b12992-bin-win-vulkan-x64.zip",
    "url": "https://github.com/ggml-org/llama.cpp/releases/download/b12992/llama-b12992-bin-win-vulkan-x64.zip",
    "size": 38600227,
    "sha256": "3ecc777fd8c24dc846a7d6deafd16f8aac6b45fa87e2cdc4be46c27d08586ab2",
}

# Add-on -> the built-in persona that uses it (None = available in the add-on list only).
ADDONS = {"maya": "maya-persona", "octovia": "octovia-persona", "madelynn": None}

SPARE_BYTES = 2 * 1024**3          # keep this much disk free after downloading

_lock = threading.Lock()
_thread: Optional[threading.Thread] = None
_pause = threading.Event()
_unavailable: set = set()          # add-ons the repo doesn't have (yet); not counted as missing
_state: Dict[str, Any] = {"state": "idle", "item": "", "done": 0, "total": 0, "speed": 0, "error": "", "log": []}


# ---------------------------------------------------------------- what's already here

def base_path() -> Optional[Path]:
    """The Glimmer model to use: the downloaded one, or any full Muse Glimmer GGUF already in the folder."""
    for b in (OUR_BASE, UNSLOTH_BASE):           # ours first: smaller and tuned for the personas
        for p in (MODELS_DIR / b["file"], MODELS_DIR / "quant" / b["file"]):
            if p.exists() and p.stat().st_size == b["size"]:
                return p
    if MODELS_DIR.exists():
        found = [f for f in MODELS_DIR.rglob("*.gguf")
                 if f.name.lower().startswith("muse-glimmer") and f.stat().st_size > 5 * 1024**3
                 and not any(w in f.name.lower() for w in ("test", "imatrix", "lora"))]
        if found:                               # the smallest full model is the one that fits in memory
            return min(found, key=lambda f: f.stat().st_size)
    return None


def server_path() -> Optional[Path]:
    exe = SERVER_DIR / "llama-server.exe"
    return exe if exe.exists() else None


def addon_path(name: str) -> Optional[Path]:
    p = LORA_DIR / name / f"{name}-lora.gguf"
    return p if p.exists() else None


def status() -> Dict[str, Any]:
    import models  # late import: models imports this module
    b = base_path()
    have_server = bool(server_path() or models.find_llama_server())
    addons = {n: str(addon_path(n) or "") for n in ADDONS}
    missing = []
    if not b:
        missing.append(BASE["label"])
    if not have_server:
        missing.append(SERVER["label"])
    if ADDONS_REPO:
        missing += [f"{n.capitalize()} add-on" for n, p in addons.items() if not p and n not in _unavailable]
    with _lock:
        s = dict(_state, log=list(_state["log"][-6:]))
    s.update({
        "ready": bool(b) and have_server,
        "complete": not missing,
        "missing": missing,
        "base": str(b or ""),
        "server": str(server_path() or models.find_llama_server() or ""),
        "addons": addons,
        "addons_repo": ADDONS_REPO,
        "models_dir": str(MODELS_DIR),
        "download_bytes": _bytes_needed(),
    })
    return s


# ---------------------------------------------------------------- downloading

def _set(**kw: Any) -> None:
    with _lock:
        _state.update(kw)


def _log(msg: str) -> None:
    with _lock:
        _state["log"].append(time.strftime("%H:%M ") + msg)
        _state["log"] = _state["log"][-30:]


def _addon_items() -> List[Dict[str, Any]]:
    """Add-on files with their size and checksum, read from the Hugging Face repo's file list."""
    if not ADDONS_REPO:
        return []
    r = httpx.get(f"https://huggingface.co/api/models/{ADDONS_REPO}/tree/main", params={"recursive": "true"},
                  timeout=30, follow_redirects=True)
    r.raise_for_status()
    files = {f["path"]: f for f in r.json() if f.get("type") == "file"}
    items = []
    for name in ADDONS:
        rel = f"{name}/{name}-lora.gguf"
        f = files.get(rel)
        if not f:
            _log(f"{name.capitalize()} add-on isn't in {ADDONS_REPO} yet; skipped.")
            _unavailable.add(name)
            continue
        _unavailable.discard(name)
        items.append({"label": f"{name.capitalize()} add-on", "dest": LORA_DIR / name / f"{name}-lora.gguf",
                      "url": f"https://huggingface.co/{ADDONS_REPO}/resolve/main/{rel}",
                      "size": f["size"], "sha256": (f.get("lfs") or {}).get("oid", "")})
    return items


def _bytes_needed() -> int:
    n = 0 if base_path() else BASE["size"]
    if not (server_path() or _other_server()):
        n += SERVER["size"]
    return n


def _other_server() -> Optional[str]:
    import models
    return models.find_llama_server()


def _download(item: Dict[str, Any]) -> None:
    """Fetch one file to <dest>.part (resuming), check its SHA-256, then move it into place."""
    dest: Path = item["dest"]
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    have = part.stat().st_size if part.exists() else 0
    if have > item["size"]:
        part.unlink()
        have = 0
    free = shutil.disk_usage(dest.parent).free
    if free < item["size"] - have + SPARE_BYTES:
        raise RuntimeError("Not enough disk space for %s: needs %.1f GB free in %s, %.1f GB available."
                           % (item["label"], (item["size"] - have + SPARE_BYTES) / 1024**3, dest.parent, free / 1024**3))

    sha = hashlib.sha256()
    if have:                                   # resuming: hash what is already there first
        _set(state="checking", item=item["label"], done=have, total=item["size"], speed=0)
        with open(part, "rb") as f:
            for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
                sha.update(chunk)
    _set(state="downloading", item=item["label"], done=have, total=item["size"], speed=0, error="")
    _log(("Resuming " if have else "Downloading ") + item["label"])

    headers = {"Range": f"bytes={have}-"} if have else {}
    with httpx.stream("GET", item["url"], headers=headers, follow_redirects=True,
                      timeout=httpx.Timeout(60.0, connect=30.0)) as r:
        if have and r.status_code == 200:      # server ignored the range: start over
            have, sha = 0, hashlib.sha256()
            part.unlink(missing_ok=True)
        elif r.status_code not in (200, 206):
            raise RuntimeError(f"{item['label']}: download failed (HTTP {r.status_code}).")
        t0, n0 = time.time(), have
        with open(part, "ab") as f:
            for chunk in r.iter_bytes(1024 * 1024):
                if _pause.is_set():
                    _set(state="paused", speed=0)
                    _log("Paused")
                    return
                f.write(chunk)
                sha.update(chunk)
                have += len(chunk)
                dt = time.time() - t0
                _set(done=have, speed=int((have - n0) / dt) if dt > 1 else 0)

    if have != item["size"]:
        raise RuntimeError(f"{item['label']}: got {have} of {item['size']} bytes; will resume next time.")
    if item.get("sha256") and sha.hexdigest() != item["sha256"]:
        part.unlink(missing_ok=True)
        raise RuntimeError(f"{item['label']}: file didn't match its checksum and was deleted. Try again.")
    os.replace(part, dest)
    _log(item["label"] + " ready")


def _unpack_server(zip_path: Path) -> None:
    SERVER_DIR.mkdir(parents=True, exist_ok=True)
    root = SERVER_DIR.resolve()
    with zipfile.ZipFile(zip_path) as z:
        for m in z.infolist():
            target = (SERVER_DIR / m.filename).resolve()
            if root not in target.parents and target != root:   # refuse paths that escape the folder
                raise RuntimeError("Unexpected file path in the llama.cpp download: " + m.filename)
        z.extractall(SERVER_DIR)
    # Some releases put everything in a subfolder: lift llama-server.exe's folder up.
    if not (SERVER_DIR / "llama-server.exe").exists():
        found = next(SERVER_DIR.rglob("llama-server.exe"), None)
        if found:
            for f in found.parent.iterdir():
                shutil.move(str(f), str(SERVER_DIR / f.name))
    zip_path.unlink(missing_ok=True)


def _run() -> None:
    try:
        MODELS_DIR.mkdir(parents=True, exist_ok=True)
        plan: List[Dict[str, Any]] = []
        if not (server_path() or _other_server()):
            plan.append({**SERVER, "dest": MODELS_DIR / SERVER["file"]})
        if not base_path():
            plan.append({**BASE, "dest": MODELS_DIR / BASE["file"]})
        try:
            plan += [i for i in _addon_items() if not i["dest"].exists()]
        except Exception as exc:  # add-ons are optional: the model still works without them
            _log(f"Couldn't list the add-ons ({exc}); continuing without them.")
        for item in plan:
            _download(item)
            if _pause.is_set():
                return
            if item.get("file") == SERVER["file"]:
                _unpack_server(item["dest"])
        _set(state="done", item="", speed=0, error="")
        if plan:
            _log("Muse Glimmer is ready")
    except Exception as exc:
        _set(state="error", speed=0, error=str(exc))
        _log("Stopped: " + str(exc))


def start() -> Dict[str, Any]:
    global _thread
    with _lock:
        running = _thread is not None and _thread.is_alive()
    if not running:
        _pause.clear()
        _set(state="starting", error="", speed=0)
        _thread = threading.Thread(target=_run, name="glimmer-download", daemon=True)
        _thread.start()
    return status()


def pause() -> Dict[str, Any]:
    _pause.set()
    return status()


def auto_start() -> None:
    """Called when the backend starts: fetch whatever is missing unless the user turned that off."""
    import db
    if db.get_all_settings().get("glimmer_auto_download", True) and not status()["complete"]:
        start()


def assign_addons(personas: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Give Maya and Octovia their add-on once, when it first arrives. A later change by the user is kept."""
    import db
    done = set(db.get_all_settings().get("glimmer_addons_assigned", []))
    out, changed = [], False
    for p in personas:
        for name, pid in ADDONS.items():
            path = addon_path(name)
            if pid == p["id"] and path and pid not in done:
                if not p.get("lora_path"):
                    p = db.upsert_persona({**p, "lora_path": str(path)})
                done.add(pid)
                changed = True
        out.append(p)
    if changed:
        db.set_setting("glimmer_addons_assigned", sorted(done))
    return out
