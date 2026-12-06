"""Encrypted local store for passwords, API keys, connector tokens and payment cards.

Secrets are encrypted with the operating system's per-user key:
- Windows: DPAPI (CryptProtectData), so only this Windows account can decrypt them.
- macOS / Linux: the `keyring` package (Keychain / Secret Service) when it is installed.
If neither is available, saving is refused rather than writing plain text.

The file on disk holds non-secret display fields in the clear (label, kind, username, site, last 4
digits) so lists can be shown without decrypting, and the secret fields as one encrypted blob.
"""
from __future__ import annotations

import base64
import json
import secrets as _secrets
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
STORE_PATH = DATA_DIR / "secure_store.json"
TOKEN_PATH = DATA_DIR / ".secret_token"
_LOCK = threading.Lock()
_ENTROPY = b"balsada-secure-store-v1"
KINDS = ("password", "api_key", "connector", "card", "note")


# --------------------------------------------------------------------------- OS encryption
if sys.platform == "win32":
    import ctypes
    from ctypes import wintypes

    class _Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    def _to_blob(data: bytes) -> _Blob:
        buf = ctypes.create_string_buffer(data, len(data))
        return _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))

    def _from_blob(blob: _Blob) -> bytes:
        out = ctypes.string_at(blob.pbData, blob.cbData)
        ctypes.windll.kernel32.LocalFree(blob.pbData)
        return out

    def _protect(data: bytes) -> str:
        src, ent, dst = _to_blob(data), _to_blob(_ENTROPY), _Blob()
        if not ctypes.windll.crypt32.CryptProtectData(ctypes.byref(src), None, ctypes.byref(ent), None, None, 0x1,
                                                      ctypes.byref(dst)):
            raise RuntimeError("Windows could not encrypt the secret (DPAPI).")
        return "dpapi:" + base64.b64encode(_from_blob(dst)).decode()

    def _unprotect(token: str) -> bytes:
        raw = base64.b64decode(token.split(":", 1)[1])
        src, ent, dst = _to_blob(raw), _to_blob(_ENTROPY), _Blob()
        if not ctypes.windll.crypt32.CryptUnprotectData(ctypes.byref(src), None, ctypes.byref(ent), None, None, 0x1,
                                                        ctypes.byref(dst)):
            raise RuntimeError("Windows could not decrypt the secret (DPAPI). Was it saved by another account?")
        return _from_blob(dst)

    def available() -> bool:
        return True
else:
    try:
        import keyring  # type: ignore
    except Exception:  # pragma: no cover
        keyring = None  # type: ignore

    def available() -> bool:
        return keyring is not None

    def _protect(data: bytes) -> str:
        if keyring is None:
            raise RuntimeError("No system keychain found. Install the 'keyring' Python package to save secrets.")
        ref = uuid.uuid4().hex
        keyring.set_password("balsada", ref, base64.b64encode(data).decode())
        return "keyring:" + ref

    def _unprotect(token: str) -> bytes:
        if keyring is None:
            raise RuntimeError("No system keychain found.")
        val = keyring.get_password("balsada", token.split(":", 1)[1])
        if val is None:
            raise RuntimeError("Secret is missing from the system keychain.")
        return base64.b64decode(val)


def _forget(token: str) -> None:
    if token.startswith("keyring:") and sys.platform != "win32" and keyring is not None:  # type: ignore[name-defined]
        try:
            keyring.delete_password("balsada", token.split(":", 1)[1])  # type: ignore[name-defined]
        except Exception:
            pass


# --------------------------------------------------------------------------- access token
def session_token() -> str:
    """Random token the desktop app must send to read or change secrets. The backend's CORS allows any
    origin, so without this a web page open in a browser could call the local API. Electron reads this
    file (same user) and passes the token on; web pages cannot read local files."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if TOKEN_PATH.exists():
        tok = TOKEN_PATH.read_text(encoding="utf-8").strip()
        if len(tok) >= 32:
            return tok
    tok = _secrets.token_urlsafe(32)
    TOKEN_PATH.write_text(tok, encoding="utf-8")
    return tok


# --------------------------------------------------------------------------- store
def _load() -> List[Dict[str, Any]]:
    if not STORE_PATH.exists():
        return []
    try:
        return json.loads(STORE_PATH.read_text(encoding="utf-8")).get("items", [])
    except Exception:
        return []


def _save(items: List[Dict[str, Any]]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STORE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps({"version": 1, "items": items}, indent=1), encoding="utf-8")
    tmp.replace(STORE_PATH)


def _public(item: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in item.items() if k != "blob"}


def list_items(kind: Optional[str] = None) -> List[Dict[str, Any]]:
    with _LOCK:
        return [_public(i) for i in _load() if kind is None or i.get("kind") == kind]


def save_item(kind: str, label: str, secret: Dict[str, str], meta: Optional[Dict[str, Any]] = None,
              item_id: Optional[str] = None) -> Dict[str, Any]:
    if kind not in KINDS:
        raise ValueError(f"Unknown kind {kind!r}")
    meta = {k: v for k, v in (meta or {}).items() if isinstance(v, (str, int, float, bool)) or v is None}
    with _LOCK:
        items = _load()
        existing = next((i for i in items if i["id"] == item_id), None) if item_id else None
        now = time.time()
        if existing:
            if secret:  # keep the old secret when only the label/meta changes
                old = json.loads(_unprotect(existing["blob"]).decode())
                old.update({k: v for k, v in secret.items() if v != ""})
                _forget(existing["blob"])
                existing["blob"] = _protect(json.dumps(old).encode())
            existing.update(label=label, meta=meta, updated=now)
            item = existing
        else:
            item = {"id": item_id or f"{kind}-{uuid.uuid4().hex[:10]}", "kind": kind, "label": label, "meta": meta,
                    "created": now, "updated": now, "blob": _protect(json.dumps(secret).encode())}
            items.append(item)
        _save(items)
        return _public(item)


def reveal(item_id: str) -> Dict[str, str]:
    with _LOCK:
        item = next((i for i in _load() if i["id"] == item_id), None)
    if not item:
        raise KeyError(item_id)
    return json.loads(_unprotect(item["blob"]).decode())


def get_secret(item_id: str, field: str = "value") -> str:
    """For backend use (cloud providers): returns one decrypted field, or '' when missing."""
    try:
        return reveal(item_id).get(field, "")
    except Exception:
        return ""


def delete_item(item_id: str) -> bool:
    with _LOCK:
        items = _load()
        keep = [i for i in items if i["id"] != item_id]
        for i in items:
            if i["id"] == item_id:
                _forget(i["blob"])
        _save(keep)
        return len(keep) != len(items)
