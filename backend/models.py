import asyncio
import atexit
import importlib.util
import json
import os
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple

import httpx

from db import DATA_DIR, get_all_settings

# Cached direct-loaded local models & managed llama-server process
_LLAMA_CACHE: Dict[str, Any] = {}
_HF_CACHE: Dict[str, Any] = {}
_MODEL_LOCK = threading.Lock()

_LLAMA_PROC: Optional[subprocess.Popen] = None
_LLAMA_PROC_KEY: str = ""
_LLAMA_SERVER_PORT = 8766
_LLAMA_STATUS: Dict[str, Any] = {"state": "idle", "model": "", "lora": "", "error": ""}
# One model load at a time: the window's model-load call and the first chat message often arrive together,
# and the second must wait for the first load to finish rather than send its request to a half-loaded server.
_LLAMA_START_LOCK = asyncio.Lock()
_LLAMA_LOG_PATH = DATA_DIR / "llama_server.log"


def _cleanup_llama_proc() -> None:
    global _LLAMA_PROC, _LLAMA_PROC_KEY
    if _LLAMA_PROC and _LLAMA_PROC.poll() is None:
        try:
            _LLAMA_PROC.terminate()
            _LLAMA_PROC.wait(timeout=4)
        except Exception:
            try:
                _LLAMA_PROC.kill()
            except Exception:
                pass
    _LLAMA_PROC = None
    _LLAMA_PROC_KEY = ""


atexit.register(_cleanup_llama_proc)


# --- Keep the managed llama-server tied to this backend (Windows) -------------------------------
# atexit doesn't run when Electron or the launcher force-kills the backend, so without this every
# restart left a 30B llama-server (~8 GB) running in the background. A Job object with
# KILL_ON_JOB_CLOSE makes Windows end the model server as soon as this backend process ends.
_KILL_JOB = None


def _kill_on_close_job():
    global _KILL_JOB
    if _KILL_JOB is not None or os.name != "nt":
        return _KILL_JOB
    try:
        import ctypes
        from ctypes import wintypes

        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.CreateJobObjectW.restype = wintypes.HANDLE
        job = k32.CreateJobObjectW(None, None)
        if not job:
            return None

        class _BASIC(ctypes.Structure):
            _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                        ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                        ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                        ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                        ("SchedulingClass", wintypes.DWORD)]

        class _IO(ctypes.Structure):
            _fields_ = [(n, ctypes.c_uint64) for n in ("ReadOperationCount", "WriteOperationCount",
                                                       "OtherOperationCount", "ReadTransferCount",
                                                       "WriteTransferCount", "OtherTransferCount")]

        class _EXTENDED(ctypes.Structure):
            _fields_ = [("BasicLimitInformation", _BASIC), ("IoInfo", _IO),
                        ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                        ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

        info = _EXTENDED()
        info.BasicLimitInformation.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):  # 9 = Extended
            return None
        _KILL_JOB = (k32, job)
    except Exception:
        _KILL_JOB = None
    return _KILL_JOB


def _bind_to_backend_lifetime(proc: subprocess.Popen) -> None:
    job = _kill_on_close_job()
    if not job:
        return
    try:
        k32, handle = job
        k32.AssignProcessToJobObject(handle, int(proc._handle))  # type: ignore[attr-defined]
    except Exception:
        pass


def reap_stale_llama_servers() -> int:
    """Ends llama-server processes left on Balsada's private port (8766) by an earlier backend that was
    force-closed. Only processes whose command line carries Balsada's port are touched; other local model
    servers (LM Studio, Ollama, other llama-servers) are left alone. Returns how many were ended."""
    if os.name != "nt":
        return 0
    script = (
        "Get-CimInstance Win32_Process -Filter \"Name='llama-server.exe'\" | "
        f"Where-Object {{ $_.CommandLine -match '--port\\s+{_LLAMA_SERVER_PORT}(\\s|$)' -and $_.ProcessId -ne {os.getpid()} }} | "
        "ForEach-Object { $_.ProcessId }"
    )
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True,
                             timeout=20, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    except Exception:
        return 0
    mine = _LLAMA_PROC.pid if _LLAMA_PROC and _LLAMA_PROC.poll() is None else -1
    ended = 0
    for pid in [int(x) for x in out.split() if x.strip().isdigit()]:
        if pid == mine:
            continue
        try:
            subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True, timeout=10,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            ended += 1
        except Exception:
            pass
    return ended


def get_loader_status() -> Dict[str, Any]:
    if _LLAMA_PROC and _LLAMA_PROC.poll() is not None and _LLAMA_STATUS["state"] == "ready":
        _LLAMA_STATUS["state"] = "idle"
    return dict(_LLAMA_STATUS)


def has_pkg(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def find_llama_server() -> Optional[str]:
    """Locates llama-server.exe: the one Balsada downloaded, then PATH, then C:\\Users\\<user>\\Models."""
    import glimmer
    mine = glimmer.server_path()
    if mine:
        return str(mine)
    on_path = shutil.which("llama-server")
    if on_path:
        return on_path
    candidates = [
        Path.home() / "Models" / "Balsada" / "llama.cpp" / "llama-server.exe",
        Path.home() / "Models" / "MuseGlimmer" / "llama.cpp" / "llama-server.exe",
        Path.home() / "Models" / "llama.cpp" / "llama-server.exe",
    ]
    for c in candidates:
        if c.exists():
            return str(c)
    models_root = Path.home() / "Models"
    if models_root.exists():
        for p in models_root.rglob("llama-server.exe"):
            return str(p)
    return None


def _tail_llama_log() -> str:
    try:
        if _LLAMA_LOG_PATH.exists():
            txt = _LLAMA_LOG_PATH.read_text(encoding="utf-8", errors="ignore")
            lines = [l.strip() for l in txt.splitlines() if l.strip()]
            return " | ".join(lines[-8:])
    except Exception:
        pass
    return ""


async def _spawn_and_wait(
    exe: str,
    model_path: str,
    lora_path: str,
    ngl: int,
    ctx_size: int = 4096,
    cache_key: str = "",
) -> str:
    global _LLAMA_PROC, _LLAMA_PROC_KEY
    _cleanup_llama_proc()
    # Anything still on Balsada's port now is a leftover from a closed session: it would answer the health
    # check below in place of the new server and hold another copy of the model in memory.
    await asyncio.to_thread(reap_stale_llama_servers)
    base_url = f"http://127.0.0.1:{_LLAMA_SERVER_PORT}"

    cmd = [
        exe,
        "-m",
        model_path,
        "--host",
        "127.0.0.1",
        "--port",
        str(_LLAMA_SERVER_PORT),
        "-c",
        str(ctx_size),
        "-ngl",
        str(ngl),
    ]
    if lora_path and lora_path.lower().endswith(".gguf") and Path(lora_path).exists():
        cmd.extend(["--lora", lora_path])

    log_f = open(_LLAMA_LOG_PATH, "w", encoding="utf-8", errors="ignore")
    _LLAMA_PROC = subprocess.Popen(
        cmd,
        cwd=str(Path(exe).parent),
        stdout=log_f,
        stderr=log_f,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    _bind_to_backend_lifetime(_LLAMA_PROC)
    # The key marks the server as usable, so it is set only once the model has loaded (below).
    _LLAMA_PROC_KEY = ""

    async with httpx.AsyncClient(timeout=2.0) as client:
        for _ in range(120):
            if _LLAMA_PROC.poll() is not None:
                log_f.close()
                raise RuntimeError(_tail_llama_log() or "llama-server exited unexpectedly")
            try:
                r = await client.get(f"{base_url}/health")
                if r.status_code == 200:
                    data = r.json()
                    if data.get("status") in ("ok", "no slot available"):
                        _LLAMA_PROC_KEY = cache_key or f"{model_path}||{lora_path}"
                        return base_url
            except Exception:
                pass
            await asyncio.sleep(0.8)

    raise RuntimeError("Timed out waiting for llama-server to finish loading.")


async def ensure_llama_server(model_path: str, lora_path: str = "") -> str:
    """
    Launches (or reuses) local llama-server.exe for the chosen .gguf model + optional .gguf LoRA.
    Automatically tries GPU offload (-ngl 99) first and falls back to CPU/partial (-ngl 0) if VRAM is exceeded.
    If the attached LoRA doesn't match the selected model architecture, retries cleanly without the LoRA.
    """
    exe = find_llama_server()
    if not exe:
        raise RuntimeError("llama-server.exe not found")

    key = f"{model_path}||{lora_path}"
    base_url = f"http://127.0.0.1:{_LLAMA_SERVER_PORT}"

    if _LLAMA_PROC and _LLAMA_PROC.poll() is None and _LLAMA_PROC_KEY == key:
        _LLAMA_STATUS.update({"state": "ready", "model": Path(model_path).stem, "lora": lora_path, "error": ""})
        return base_url

    async with _LLAMA_START_LOCK:
        # Another caller may have finished loading this model while we waited for the lock.
        if _LLAMA_PROC and _LLAMA_PROC.poll() is None and _LLAMA_PROC_KEY == key:
            return base_url
        return await _start_llama_server(exe, model_path, lora_path)


async def _start_llama_server(exe: str, model_path: str, lora_path: str) -> str:
    _LLAMA_STATUS.update({"state": "loading", "model": Path(model_path).stem, "lora": lora_path, "error": ""})
    requested_key = f"{model_path}||{lora_path}"

    # Choose sensible initial GPU layers for 6GB VRAM laptop GPU
    size_gb = Path(model_path).stat().st_size / (1024**3) if Path(model_path).exists() else 4.0
    ngl_plan = [99, 16, 0] if size_gb <= 8.5 else [12, 0]

    has_valid_lora = bool(lora_path and lora_path.lower().endswith(".gguf") and Path(lora_path).exists())
    lora_variants = [lora_path, ""] if has_valid_lora else [""]

    last_err = ""
    for active_lora in lora_variants:
        for ngl in ngl_plan:
            try:
                url = await _spawn_and_wait(
                    exe, model_path, active_lora, ngl, ctx_size=4096, cache_key=requested_key
                )
                _LLAMA_STATUS.update({"state": "ready", "model": Path(model_path).stem, "lora": active_lora, "error": ""})
                return url
            except Exception as exc:
                last_err = str(exc)
                low = last_err.lower()
                # If the LoRA architecture doesn't match the model, don't waste retries on other -ngl values with it.
                if active_lora and ("lora" in low or "mismatch" in low):
                    break
                continue

    # Final safety fallback: CPU-only, smaller context window, no LoRA
    try:
        url = await _spawn_and_wait(exe, model_path, "", 0, ctx_size=2048, cache_key=requested_key)
        _LLAMA_STATUS.update({"state": "ready", "model": Path(model_path).stem, "lora": "", "error": ""})
        return url
    except Exception as exc:
        last_err = str(exc)

    _LLAMA_STATUS.update({"state": "error", "model": Path(model_path).stem, "lora": lora_path, "error": last_err})
    raise RuntimeError(last_err)


def _scan_model_folders(folders: List[str], hf_ready: bool, peft_ready: bool, llama_ready: bool,
                        llama_server_exe: Optional[str]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Walks the model folders for GGUF files, HF cache repos and LoRA adapters. Slow (seconds), so it
    runs in a worker thread and its result is cached; see _cached_folder_scan."""
    models: List[Dict[str, Any]] = []
    loras: List[Dict[str, Any]] = []
    seen_paths = set()
    for folder_str in folders:
        folder = Path(folder_str).expanduser()
        if not folder.exists() or not folder.is_dir():
            continue

        if folder.name == "hub" or any(folder.glob("models--*")):
            for repo_dir in folder.glob("models--*"):
                if not repo_dir.is_dir():
                    continue
                snapshots = repo_dir / "snapshots"
                if not snapshots.exists():
                    continue
                snaps = sorted([d for d in snapshots.iterdir() if d.is_dir()], key=lambda p: p.stat().st_mtime, reverse=True)
                if not snaps:
                    continue
                snap = snaps[0]
                if not ((snap / "config.json").exists() or (snap / "adapter_config.json").exists()):
                    continue
                repo_label = repo_dir.name.replace("models--", "").replace("--", "/")
                if (snap / "adapter_config.json").exists():
                    loras.append({
                        "id": str(snap),
                        "name": repo_label,
                        "path": str(snap),
                        "ready": hf_ready and peft_ready,
                    })
                else:
                    models.append({
                        "id": f"hf::{str(snap)}",
                        "name": repo_label,
                        "provider": "huggingface",
                        "providerLabel": "HuggingFace Cache",
                        "path": str(snap),
                        "sizeLabel": "HF Local" if hf_ready else "Install transformers+torch",
                        "ready": hf_ready,
                    })

        try:
            for root, dirs, files in os.walk(folder):
                rel_depth = len(Path(root).relative_to(folder).parts)
                if rel_depth > 4:
                    dirs[:] = []
                    continue
                dirs[:] = [
                    d for d in dirs
                    if d not in ("node_modules", ".git", "__pycache__", "Saved", "Intermediate", "Binaries", "llama.cpp-src")
                ]

                if "adapter_config.json" in files:
                    p = str(Path(root))
                    if p not in seen_paths:
                        seen_paths.add(p)
                        loras.append({
                            "id": p,
                            "name": f"{Path(root).name} (PEFT)",
                            "path": p,
                            "ready": hf_ready and peft_ready,
                        })

                for fname in files:
                    low = fname.lower()
                    if not low.endswith(".gguf"):
                        continue
                    if low.startswith(("ggml-vocab", "imatrix", "mmproj")):
                        continue
                    if "-of-" in low and not low.rsplit("-of-", 1)[0].endswith("-00001"):
                        continue  # later parts of a split model; llama-server loads them via part 1
                    fpath = Path(root) / fname
                    fstr = str(fpath)
                    if fstr in seen_paths:
                        continue
                    seen_paths.add(fstr)
                    size_mb = round(fpath.stat().st_size / (1024**2), 1)
                    size_gb = round(fpath.stat().st_size / (1024**3), 2)

                    if "lora" in low:
                        loras.append({
                            "id": fstr,
                            "name": f"{fpath.stem} ({size_mb} MB GGUF)",
                            "path": fstr,
                            "ready": llama_ready,
                        })
                    else:
                        models.append({
                            "id": f"gguf::{fstr}",
                            "name": fpath.stem,
                            "provider": "gguf",
                            "providerLabel": "Local GGUF (llama-server)" if llama_server_exe else "Local GGUF",
                            "path": fstr,
                            "sizeLabel": f"{size_gb} GB",
                            "ready": llama_ready,
                        })
        except Exception:
            continue

    return models, loras


_SCAN_CACHE: Dict[str, Any] = {"key": None, "at": 0.0, "result": None}
_SCAN_LOCK: Optional[asyncio.Lock] = None
_SCAN_TTL_S = 300.0


def invalidate_model_scan() -> None:
    """Forget the cached folder scan, e.g. after the model folders change."""
    _SCAN_CACHE.update({"key": None, "at": 0.0, "result": None})


async def _cached_folder_scan(folders: List[str], hf_ready: bool, peft_ready: bool, llama_ready: bool,
                              llama_server_exe: Optional[str], force: bool = False):
    global _SCAN_LOCK
    if _SCAN_LOCK is None:
        _SCAN_LOCK = asyncio.Lock()
    key = repr((folders, hf_ready, peft_ready, llama_ready, llama_server_exe))
    async with _SCAN_LOCK:  # concurrent callers share one scan instead of each walking the disk
        fresh = time.time() - _SCAN_CACHE["at"] < _SCAN_TTL_S
        if not force and _SCAN_CACHE["key"] == key and fresh and _SCAN_CACHE["result"] is not None:
            return _SCAN_CACHE["result"]
        result = await asyncio.to_thread(
            _scan_model_folders, folders, hf_ready, peft_ready, llama_ready, llama_server_exe)
        _SCAN_CACHE.update({"key": key, "at": time.time(), "result": result})
        return result


async def pick_default_local_model() -> str:
    """
    Returns the best ready local model (preferring a fast local GGUF or online Ollama/LM Studio model)
    instead of Local Fallback whenever real local models exist on disk.
    """
    disc = await discover_models()
    real_models = [m for m in disc["models"] if m["provider"] not in ("builtin", "cloud") and m.get("ready")]
    if not real_models:
        return "builtin::muse-offline-lite"

    # Prefer modified Muse Glimmer GGUF first
    for pref in ("muse-glimmer-30b-iq2_xxs", "muse-glimmer-30b-ud-iq2_xxs", "muse-glimmer", "qwen3vl-4b", "mistral-nemo"):
        for m in real_models:
            if pref in m["name"].lower() and "test" not in m["name"].lower():
                return m["id"]
    return real_models[0]["id"]


async def _port_open(url: str, timeout: float = 0.35) -> bool:
    """Fast check that something listens on a local server's port. On Windows a refused localhost
    connection takes about 2 s to fail over HTTP, so probing offline servers that way stalls discovery."""
    from urllib.parse import urlparse
    u = urlparse(url)
    host = u.hostname or "127.0.0.1"
    port = u.port or (443 if u.scheme == "https" else 80)
    try:
        _r, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout)
        w.close()
        return True
    except Exception:
        return False


async def _probe_endpoint(client: httpx.AsyncClient, ep: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Checks one local model server (Ollama, LM Studio / OpenAI-compatible, HF Space); returns (engines, models).
    discover_models runs these in parallel."""
    models: List[Dict[str, Any]] = []
    engines: List[Dict[str, Any]] = []
    url0 = (ep.get("url") or "").rstrip("/")
    ep_type0 = ep.get("type", "openai")
    host0 = url0.split("://", 1)[-1].split("/", 1)[0].rsplit(":", 1)[0].strip("[]").lower()
    if url0 and ep_type0 != "hf_space" and host0 in ("127.0.0.1", "localhost", "0.0.0.0", "::1") \
            and not await _port_open(url0):
        engines.append({"name": ep.get("name", "Local Server"), "type": "ollama" if ep_type0 == "ollama" else "openai",
                        "url": url0, "online": False, "count": 0})
        return engines, models
    for ep in (ep,):  # single pass, so the original loop body (with its `continue`s) works unchanged
            name = ep.get("name", "Local Server")
            url = ep.get("url", "").rstrip("/")
            ep_type = ep.get("type", "openai")
            if not url:
                continue

            if ep_type == "hf_space":
                # HuggingFace Space connector (supports .hf.space URLs or huggingface.co/spaces/owner/name)
                space_url = url
                if "huggingface.co/spaces/" in space_url:
                    slug = space_url.split("huggingface.co/spaces/", 1)[1].strip("/").replace("/", "-").replace("_", "-").lower()
                    space_url = f"https://{slug}.hf.space"
                online = False
                try:
                    r = await client.get(f"{space_url}/", timeout=2.5)
                    online = r.status_code < 500
                except Exception:
                    online = False
                engines.append({"name": name, "type": "hf_space", "url": space_url, "online": online, "count": 1 if online else 0})
                models.append({
                    "id": f"hf_space::{space_url}::{name}",
                    "name": f"{name} (HF Space)",
                    "provider": "hf_space",
                    "providerLabel": "HuggingFace Space",
                    "endpoint": space_url,
                    "sizeLabel": "Online" if online else "Space URL",
                    "ready": True,
                })
                continue

            if ep_type == "ollama":
                try:
                    r = await client.get(f"{url}/api/tags")
                    if r.status_code == 200:
                        items = r.json().get("models", [])
                        engines.append({"name": name, "type": "ollama", "url": url, "online": True, "count": len(items)})
                        for m in items:
                            mname = m.get("name", "")
                            size_gb = round((m.get("size", 0) or 0) / (1024**3), 2)
                            models.append({
                                "id": f"ollama::{url}::{mname}",
                                "name": mname,
                                "provider": "ollama",
                                "providerLabel": name,
                                "endpoint": url,
                                "sizeLabel": f"{size_gb} GB" if size_gb else "Local",
                                "ready": True,
                            })
                        continue
                except Exception:
                    pass
                engines.append({"name": name, "type": "ollama", "url": url, "online": False, "count": 0})
            else:
                # OpenAI-compatible + LM Studio (/v1/models and /api/v0/models)
                found_items: List[Dict[str, Any]] = []
                online = False
                for probe in (f"{url}/v1/models", f"{url}/api/v0/models"):
                    try:
                        r = await client.get(probe)
                        if r.status_code == 200:
                            online = True
                            data = r.json()
                            items = data.get("data", data if isinstance(data, list) else [])
                            for m in items:
                                mid = m.get("id") or m.get("name") or "local-model"
                                if not any(x["id"] == mid for x in found_items):
                                    found_items.append({"id": mid, "state": m.get("state", "loaded")})
                    except Exception:
                        continue
                engines.append({"name": name, "type": "openai", "url": url, "online": online, "count": len(found_items)})
                for m in found_items:
                    models.append({
                        "id": f"openai::{url}::{m['id']}",
                        "name": m["id"],
                        "provider": "openai",
                        "providerLabel": name,
                        "endpoint": url,
                        "sizeLabel": m.get("state", "Local API"),
                        "ready": True,
                    })
    return engines, models


async def discover_models(force: bool = False) -> Dict[str, Any]:
    settings = get_all_settings()
    endpoints = settings.get("custom_endpoints", [])
    folders = list(settings.get("model_folders", []))
    import glimmer
    if str(glimmer.MODELS_DIR) not in folders and not any(
            str(glimmer.MODELS_DIR).lower().startswith(str(Path(f).expanduser()).lower()) for f in folders):
        folders.insert(0, str(glimmer.MODELS_DIR))

    models: List[Dict[str, Any]] = []
    loras: List[Dict[str, Any]] = []
    engines: List[Dict[str, Any]] = []

    llama_server_exe = find_llama_server()
    llama_ready = bool(llama_server_exe) or has_pkg("llama_cpp")
    hf_ready = has_pkg("transformers") and has_pkg("torch")
    peft_ready = has_pkg("peft")

    if llama_server_exe:
        engines.append({
            "name": "llama-server.exe",
            "type": "llama_server",
            "url": llama_server_exe,
            "online": True,
            "count": 1,
        })

    try:  # LM Studio installed but its server is off: start it (once per run, in the background)
        import lmstudio
        await asyncio.to_thread(lmstudio.maybe_autostart)
    except Exception:
        pass
    async with httpx.AsyncClient(timeout=1.5) as client:
        probed = await asyncio.gather(*[_probe_endpoint(client, ep) for ep in endpoints])
    for ep_engines, ep_models in probed:
        engines.extend(ep_engines)
        models.extend(ep_models)

    scanned_models, scanned_loras = await _cached_folder_scan(
        folders, hf_ready, peft_ready, llama_ready, llama_server_exe, force=force)
    models.extend(scanned_models)
    loras.extend(scanned_loras)

    try:  # Your subscription, through installed CLIs (Claude Code, Codex, Gemini) the user turned on
        import cli_providers
        models.extend(cli_providers.discover())
    except Exception:
        pass

    # Cloud providers the user turned on in Settings (off by default; never picked automatically).
    try:
        import cloud_providers
        models.extend(await cloud_providers.discover(force))
    except Exception:
        pass

    models.append({
        "id": "builtin::muse-offline-lite",
        "name": "Balsada Local Fallback (No LLM Required)",
        "provider": "builtin",
        "providerLabel": "Built-in Offline",
        "sizeLabel": "Instant",
        "ready": True,
    })

    return {
        "models": models,
        "loras": loras,
        "engines": engines,
        "loader": get_loader_status(),
        "capabilities": {
            "llama_server": bool(llama_server_exe),
            "llama_cpp": has_pkg("llama_cpp"),
            "transformers": hf_ready,
            "peft": peft_ready,
            "faster_whisper": has_pkg("faster_whisper"),
        },
    }


def _build_builtin_reply(
    persona: Dict[str, Any],
    messages: List[Dict[str, str]],
) -> str:
    last_user = ""
    for m in reversed(messages):
        if m["role"] == "user":
            last_user = m["content"].strip()
            break
    name = persona.get("name", "Balsada")
    return (
        f"Hey! I'm {name} in Local Fallback mode. Click Model in the top-right to pick one of your "
        f"installed local GGUF models. You said: \"{last_user}\""
    )


async def stream_chat(
    model_id: str,
    lora_path: str,
    messages: List[Dict[str, str]],
    persona: Dict[str, Any],
    memories: List[Dict[str, Any]],
    temperature: float = 0.75,
    max_tokens: int = 512,
) -> AsyncGenerator[str, None]:
    # Automatically use a real installed local model if persona has no model_id set yet
    if not model_id:
        model_id = await pick_default_local_model()

    if model_id.startswith("builtin::"):
        reply = _build_builtin_reply(persona, messages)
        for idx, w in enumerate(reply.split(" ")):
            yield w + (" " if idx < len(reply.split(" ")) - 1 else "")
            await asyncio.sleep(0.02)
        return

    if model_id.startswith("cli::"):
        import cli_providers
        async for tok in cli_providers.stream_chat(model_id, messages):
            yield tok
        return
    if model_id.startswith("cloud::"):
        import cloud_providers
        async for tok in cloud_providers.stream_chat(model_id, messages, temperature, max_tokens):
            yield tok
        return

    if model_id.startswith("ollama::"):
        _, url, mname = model_id.split("::", 2)
        payload = {
            "model": mname,
            "messages": messages,
            "stream": True,
            "options": {"temperature": temperature, "num_predict": max_tokens},
        }
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream("POST", f"{url}/api/chat", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.strip():
                        continue
                    try:
                        chunk = json.loads(line)
                        tok = chunk.get("message", {}).get("content", "")
                        if tok:
                            yield tok
                        if chunk.get("done"):
                            break
                    except Exception:
                        continue
        return

    if model_id.startswith("hf_space::"):
        _, space_url, _ = model_id.split("::", 2)
        last_user = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
        async with httpx.AsyncClient(timeout=90.0) as client:
            # 1. Try OpenAI-compatible endpoint if the Space exposes one
            try:
                r = await client.post(
                    f"{space_url}/v1/chat/completions",
                    json={"model": "default", "messages": messages, "temperature": temperature, "max_tokens": max_tokens},
                )
                if r.status_code == 200:
                    txt = r.json()["choices"][0]["message"]["content"]
                    yield txt
                    return
            except Exception:
                pass

            # 2. Try Gradio 4/5 /gradio_api/call/chat or /call/predict
            for fn_name in ("chat", "predict", "respond"):
                try:
                    call_r = await client.post(
                        f"{space_url}/gradio_api/call/{fn_name}",
                        json={"data": [last_user]},
                    )
                    if call_r.status_code == 200 and "event_id" in call_r.json():
                        ev_id = call_r.json()["event_id"]
                        async with client.stream("GET", f"{space_url}/gradio_api/call/{fn_name}/{ev_id}") as ev_resp:
                            async for line in ev_resp.aiter_lines():
                                if line.startswith("data:"):
                                    raw = line[5:].strip()
                                    try:
                                        parsed = json.loads(raw)
                                        if isinstance(parsed, list) and parsed:
                                            yield str(parsed[0])
                                            return
                                    except Exception:
                                        continue
                except Exception:
                    continue
        yield f"[Could not reach chat endpoint on HuggingFace Space {space_url}. Make sure the Space is awake and exposes Gradio chat or /v1/chat/completions.]"
        return

    if model_id.startswith("openai::"):
        _, url, mname = model_id.split("::", 2)
        payload = {
            "model": mname,
            "messages": messages,
            "stream": True,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream("POST", f"{url}/v1/chat/completions", json=payload) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if raw == "[DONE]":
                        break
                    try:
                        tok = json.loads(raw)["choices"][0].get("delta", {}).get("content", "")
                        if tok:
                            yield tok
                    except Exception:
                        continue
        return

    if model_id.startswith("gguf::"):
        fpath = model_id.split("::", 1)[1]
        if find_llama_server():
            try:
                base_url = await ensure_llama_server(fpath, lora_path)
            except Exception as exc:
                yield f"[Could not start llama-server for {Path(fpath).name}: {exc}]"
                return
            # Muse Glimmer reasons before it answers, and those hidden tokens count against max_tokens:
            # at the default effort a 360-token budget could go entirely to reasoning and the reply came
            # back empty. Keep reasoning short (setting `reasoning_effort`, default "low") and give it
            # its own headroom on top of the reply budget.
            effort = str(get_all_settings().get("reasoning_effort", "low") or "low")
            payload = {
                "model": Path(fpath).stem,
                "messages": messages,
                "stream": True,
                "temperature": temperature,
                "max_tokens": max_tokens + 448,
                "chat_template_kwargs": {"reasoning_effort": effort},
            }
            async with httpx.AsyncClient(timeout=600.0) as client:
                # llama-server answers 503 while a model is still loading; wait (up to ~3 min) instead of failing.
                for _ in range(90):
                    probe = await client.get(f"{base_url}/health", timeout=5.0)
                    if probe.status_code != 503:
                        break
                    await asyncio.sleep(2.0)
                async with client.stream("POST", f"{base_url}/v1/chat/completions", json=payload) as resp:
                    resp.raise_for_status()
                    async for line in resp.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        raw = line[5:].strip()
                        if raw == "[DONE]":
                            break
                        try:
                            tok = json.loads(raw)["choices"][0].get("delta", {}).get("content", "")
                            if tok:
                                yield tok
                        except Exception:
                            continue
            return

        if has_pkg("llama_cpp"):
            queue: asyncio.Queue[Optional[str]] = asyncio.Queue()
            loop = asyncio.get_running_loop()

            def _run_gguf() -> None:
                try:
                    from llama_cpp import Llama  # type: ignore

                    with _MODEL_LOCK:
                        llm = _LLAMA_CACHE.get(fpath)
                        if llm is None:
                            llm = Llama(model_path=fpath, n_ctx=4096, n_gpu_layers=-1, verbose=False)
                            _LLAMA_CACHE.clear()
                            _LLAMA_CACHE[fpath] = llm
                    for chunk in llm.create_chat_completion(
                        messages=messages, temperature=temperature, max_tokens=max_tokens, stream=True
                    ):
                        tok = chunk["choices"][0].get("delta", {}).get("content", "")
                        if tok:
                            loop.call_soon_threadsafe(queue.put_nowait, tok)
                except Exception as exc:
                    loop.call_soon_threadsafe(queue.put_nowait, f"\n[GGUF Error: {exc}]")
                finally:
                    loop.call_soon_threadsafe(queue.put_nowait, None)

            threading.Thread(target=_run_gguf, daemon=True).start()
            while True:
                item = await queue.get()
                if item is None:
                    break
                yield item
            return

        yield "Install `llama-cpp-python` or place `llama-server.exe` in your Models folder to run this GGUF directly."
        return

    yield "Selected model provider is not recognized."
