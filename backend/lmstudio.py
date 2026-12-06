"""LM Studio: find it, start its local server, and download models through it.

Balsada already chats with LM Studio's OpenAI-compatible server on http://127.0.0.1:1234. This module
makes that automatic: when LM Studio is installed but its server is off, Balsada starts it (the `lms`
command when present, otherwise the app, then `lms` once the app has set itself up). Downloads go
through LM Studio's REST API when it offers one, else `lms get <model> --yes`.
Turn auto-start off with the `lmstudio_autostart` setting.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

import db

BASE = "http://127.0.0.1:1234"
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_state: Dict[str, Any] = {"starting": False, "last_error": "", "tried_auto": False}
_downloads: Dict[str, Dict[str, Any]] = {}
_lock = threading.Lock()


def find_app() -> Optional[str]:
    local = os.environ.get("LOCALAPPDATA", "")
    for p in [Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "LM Studio" / "LM Studio.exe",
              Path(local) / "Programs" / "LM Studio" / "LM Studio.exe",
              Path(local) / "Programs" / "lm-studio" / "LM Studio.exe",
              Path("/Applications/LM Studio.app")]:
        if p.exists():
            return str(p)
    return None


def damaged(app: Optional[str]) -> bool:
    """A Windows install missing Chromium's data files closes at once (seen after disk clean-ups)."""
    if not app or not app.lower().endswith(".exe"):
        return False
    folder = Path(app).parent
    return not ((folder / "icudtl.dat").exists() and (folder / "resources.pak").exists())


def _home() -> Path:
    pointer = Path.home() / ".lmstudio-home-pointer"
    try:
        if pointer.exists():
            return Path(pointer.read_text(encoding="utf-8").strip())
    except OSError:
        pass
    return Path.home() / ".lmstudio"


def find_lms() -> Optional[str]:
    for name in ("lms.exe", "lms"):
        p = _home() / "bin" / name
        if p.exists():
            return str(p)
    return shutil.which("lms")


def server_up(timeout: float = 1.5) -> bool:
    try:
        return httpx.get(f"{BASE}/v1/models", timeout=timeout).status_code < 500
    except Exception:
        return False


def status() -> Dict[str, Any]:
    up = server_up()
    models: List[str] = []
    if up:
        try:
            models = [m.get("id", "") for m in httpx.get(f"{BASE}/v1/models", timeout=2).json().get("data", [])]
        except Exception:
            pass
    return {"installed": bool(find_app() or find_lms()), "app": find_app(), "damaged": damaged(find_app()), "lms": find_lms(), "server": up,
            "starting": _state["starting"], "error": _state["last_error"], "models": models,
            "autostart": db.get_all_settings().get("lmstudio_autostart", True),
            "downloads": list(_downloads.values())}


def _run_lms(*args: str, timeout: int = 60) -> subprocess.CompletedProcess:
    return subprocess.run([find_lms() or "lms", *args], capture_output=True, text=True, timeout=timeout,
                          creationflags=_NO_WINDOW, encoding="utf-8", errors="replace")


def _start_worker() -> None:
    try:
        _state["last_error"] = ""
        if not find_lms():
            app = find_app()
            if not app:
                _state["last_error"] = "LM Studio isn't installed. Get it from lmstudio.ai."
                return
            if damaged(app):
                _state["last_error"] = ("LM Studio's install is damaged (some of its files are missing), so it closes at once. "
                                        "Reinstall it from lmstudio.ai; your downloaded models are kept.")
                return
            # First launch also sets up LM Studio's home folder and its `lms` command.
            subprocess.Popen([app], creationflags=_NO_WINDOW, close_fds=True)
            for _ in range(90):
                if find_lms() or server_up(0.8):
                    break
                time.sleep(1)
        if not server_up() and find_lms():
            r = _run_lms("server", "start", timeout=90)
            if r.returncode != 0 and not server_up():
                _state["last_error"] = (r.stderr or r.stdout or "lms server start failed").strip()[:300]
        for _ in range(30):
            if server_up(0.8):
                return
            time.sleep(1)
        if not _state["last_error"]:
            _state["last_error"] = ("LM Studio opened, but its local server isn't on. In LM Studio open the Developer tab "
                                    "and switch on 'Start server', or finish its first-run setup.")
    except Exception as exc:  # noqa: BLE001
        _state["last_error"] = str(exc)[:300]
    finally:
        _state["starting"] = False


def start() -> Dict[str, Any]:
    with _lock:
        if server_up():
            return status()
        if not _state["starting"]:
            _state["starting"] = True
            threading.Thread(target=_start_worker, daemon=True).start()
    return status()


def maybe_autostart() -> None:
    """Called during model discovery: starts LM Studio once per run if it's installed and its server is off."""
    if _state["tried_auto"] or not db.get_all_settings().get("lmstudio_autostart", True):
        return
    _state["tried_auto"] = True
    if (find_lms() or (find_app() and not damaged(find_app()))) and not server_up(0.6):
        start()


def _resolve(name: str) -> str:
    """LM Studio only knows its own short list by bare name; anything else needs the Hugging Face 'owner/name'.
    Turns links into owner/name and looks bare names up on Hugging Face."""
    import hf_models
    repo = hf_models.parse_repo(name)
    if repo and "/" in repo:
        # LM Studio's own catalog uses owner/name too (e.g. google/gemma-3-4b): keep those; others become links
        return name if not name.startswith("http") and "gguf" not in repo.lower() else f"https://huggingface.co/{repo}"
    try:
        hits = [r["id"] for r in hf_models.search(name)["results"]]
    except Exception:
        return name
    want = name.lower().replace(" ", "-")
    exact = [h for h in hits if h.split("/", 1)[1].lower() == want]
    pick = (exact or hits or [name])[0] if (exact or (hits and "-gguf" in want)) else ""
    return f"https://huggingface.co/{pick}" if pick else name


def _plain_error(model: str, text: str) -> str:
    low = text.lower()
    if "staff pick" in low or "not found" in low or "model_not_found" in low:
        return (f"LM Studio couldn't find \"{model}\". Use the full Hugging Face name (owner/name), "
                "or search for it in \"Download a model\" above.")
    return text[-300:]


def _download_worker(model: str) -> None:
    d = _downloads[model]
    rest_error = ""
    try:
        resolved = _resolve(model)
        if resolved != model:
            d["detail"] = f"Found it on Hugging Face as {resolved}"
        model = resolved
        if not server_up() and not _state["starting"]:
            _state["starting"] = True
            _start_worker()
        # Newer LM Studio builds: REST download endpoint
        try:
            r = httpx.post(f"{BASE}/api/v1/models/download", json={"model": model}, timeout=15)
            if r.status_code >= 400:
                try:
                    rest_error = (r.json().get("error") or {}).get("message", "") or r.text
                except ValueError:
                    rest_error = r.text
            if r.status_code < 400:
                job = r.json()
                d.update(status="downloading", detail="LM Studio is downloading")
                jid = job.get("job_id") or job.get("id")
                for _ in range(7200):
                    if not jid:
                        break
                    s = httpx.get(f"{BASE}/api/v1/models/download/status/{jid}", timeout=10).json()
                    st = s.get("status", "")
                    total, done = s.get("total_size_bytes") or 0, s.get("downloaded_bytes") or 0
                    d["progress"] = round(100 * done / total) if total else d.get("progress", 0)
                    if st in ("completed", "failed", "already_downloaded"):
                        d.update(status="done" if st != "failed" else "error",
                                 detail=_plain_error(model, str(s.get("error"))) if st == "failed"
                                 else "Downloaded into LM Studio", progress=100 if st != "failed" else d["progress"])
                        return
                    time.sleep(1)
                if jid is None:
                    d.update(status="done", detail="Started in LM Studio")
                    return
        except Exception:
            pass
        if not find_lms():
            d.update(status="error", detail="LM Studio's `lms` command isn't set up yet. Open LM Studio once, then try again.")
            return
        proc = subprocess.Popen([find_lms(), "get", model, "--yes"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                text=True, encoding="utf-8", errors="replace", creationflags=_NO_WINDOW)
        d["status"] = "downloading"
        for line in proc.stdout:  # type: ignore[union-attr]
            line = line.strip()
            if line:
                d["detail"] = line[-200:]
                pct = [t for t in line.replace("%", "% ").split() if t.endswith("%")]
                if pct:
                    try:
                        d["progress"] = int(float(pct[-1][:-1]))
                    except ValueError:
                        pass
        proc.wait()
        if proc.returncode == 0:
            d.update(status="done", progress=100, detail="Downloaded into LM Studio")
        else:
            d.update(status="error", detail=_plain_error(model, rest_error or d.get("detail", "")))
    except Exception as exc:  # noqa: BLE001
        d.update(status="error", detail=str(exc)[:300])


def download(model: str) -> Dict[str, Any]:
    model = model.strip()
    if not model:
        raise ValueError("Type a model name, e.g. qwen3-8b or a Hugging Face link.")
    cur = _downloads.get(model)
    if cur and cur["status"] in ("queued", "downloading"):
        return cur
    _downloads[model] = {"model": model, "status": "queued", "progress": 0, "detail": ""}
    threading.Thread(target=_download_worker, args=(model,), daemon=True).start()
    return _downloads[model]
