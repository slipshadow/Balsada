"""Cloud AI providers (OpenAI, Anthropic, Gemini, Mistral, Groq, ...).

Off by default: Balsada stays local unless the user adds a key in Settings > Models & providers.
Keys live in the encrypted secret store (secret_store.py) under `api_key-provider-<id>` and never go
back to the renderer. Model ids look like `cloud::<provider>::<model>`.

Anthropic goes through the official `anthropic` SDK (pip install anthropic); every other provider
speaks the OpenAI-compatible /chat/completions API, so those use httpx.
"""
from __future__ import annotations

import json
import time
from typing import Any, AsyncGenerator, Dict, List, Optional

import httpx

import db
import secret_store

CATALOG: Dict[str, Dict[str, Any]] = {
    "openai": {"name": "OpenAI", "base_url": "https://api.openai.com/v1", "keys_url": "https://platform.openai.com/api-keys"},
    "anthropic": {"name": "Anthropic (Claude)", "base_url": "https://api.anthropic.com", "native": "anthropic",
                  "keys_url": "https://console.anthropic.com/settings/keys"},
    "gemini": {"name": "Google Gemini", "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
               "keys_url": "https://aistudio.google.com/apikey"},
    "mistral": {"name": "Mistral", "base_url": "https://api.mistral.ai/v1", "keys_url": "https://console.mistral.ai/api-keys"},
    "groq": {"name": "Groq", "base_url": "https://api.groq.com/openai/v1", "keys_url": "https://console.groq.com/keys"},
    "deepseek": {"name": "DeepSeek", "base_url": "https://api.deepseek.com/v1", "keys_url": "https://platform.deepseek.com/api_keys"},
    "xai": {"name": "xAI (Grok)", "base_url": "https://api.x.ai/v1", "keys_url": "https://console.x.ai"},
    "openrouter": {"name": "OpenRouter", "base_url": "https://openrouter.ai/api/v1", "keys_url": "https://openrouter.ai/keys"},
    "together": {"name": "Together AI", "base_url": "https://api.together.xyz/v1", "keys_url": "https://api.together.ai/settings/api-keys"},
    "fireworks": {"name": "Fireworks AI", "base_url": "https://api.fireworks.ai/inference/v1",
                  "keys_url": "https://fireworks.ai/account/api-keys"},
    "perplexity": {"name": "Perplexity", "base_url": "https://api.perplexity.ai", "keys_url": "https://www.perplexity.ai/settings/api",
                   "static_models": ["sonar", "sonar-pro", "sonar-reasoning", "sonar-reasoning-pro"]},
    "cohere": {"name": "Cohere", "base_url": "https://api.cohere.ai/compatibility/v1", "keys_url": "https://dashboard.cohere.com/api-keys"},
    "custom": {"name": "Custom (OpenAI-compatible)", "base_url": "", "keys_url": ""},
}
MAX_MODELS_PER_PROVIDER = 80
_CACHE: Dict[str, Any] = {"at": 0.0, "models": [], "status": {}}


def _anthropic():
    try:
        import anthropic  # type: ignore
        return anthropic
    except ImportError:
        raise RuntimeError("Claude needs the Anthropic package. Run: pip install anthropic") from None


def secret_id(pid: str) -> str:
    return f"api_key-provider-{pid}"


def _config() -> Dict[str, Dict[str, Any]]:
    cfg = db.get_all_settings().get("cloud_providers") or {}
    return cfg if isinstance(cfg, dict) else {}


def _base_url(pid: str, cfg: Dict[str, Any]) -> str:
    return (cfg.get("base_url") or CATALOG.get(pid, {}).get("base_url") or "").rstrip("/")


def _key(pid: str) -> str:
    return secret_store.get_secret(secret_id(pid))


def provider_list() -> List[Dict[str, Any]]:
    """For Settings: catalog + whether each has a key / is on. Never includes the key itself."""
    cfg_all = _config()
    saved = {i["id"] for i in secret_store.list_items("api_key")}
    out = []
    for pid, meta in CATALOG.items():
        cfg = cfg_all.get(pid, {})
        out.append({
            "id": pid, "name": meta["name"], "base_url": _base_url(pid, cfg), "keys_url": meta.get("keys_url", ""),
            "enabled": bool(cfg.get("enabled")), "has_key": secret_id(pid) in saved,
            "status": _CACHE["status"].get(pid),
        })
    return out


def _is_chat_model(pid: str, mid: str) -> bool:
    low = mid.lower()
    if any(x in low for x in ("embed", "whisper", "tts", "dall-e", "image", "moderation", "transcribe", "audio", "rerank")):
        return False
    if pid == "openai":
        return low.startswith(("gpt-", "o1", "o3", "o4", "o5", "chatgpt"))
    return True


async def _list_models(client: httpx.AsyncClient, pid: str, cfg: Dict[str, Any], key: str) -> List[str]:
    meta = CATALOG.get(pid, {})
    if meta.get("static_models"):
        return list(meta["static_models"])
    if meta.get("native") == "anthropic":
        anthropic = _anthropic()
        ac = anthropic.AsyncAnthropic(api_key=key)
        ids: List[str] = []
        async for m in ac.models.list():
            ids.append(m.id)
        return ids
    r = await client.get(f"{_base_url(pid, cfg)}/models", headers={"Authorization": f"Bearer {key}"})
    r.raise_for_status()
    data = r.json()
    items = data.get("data", data if isinstance(data, list) else data.get("models", []))
    ids = []
    for m in items:
        mid = (m.get("id") or m.get("name") or "") if isinstance(m, dict) else str(m)
        mid = mid.removeprefix("models/")
        if mid and _is_chat_model(pid, mid):
            ids.append(mid)
    return sorted(set(ids))


async def discover(force: bool = False) -> List[Dict[str, Any]]:
    """Models from every enabled provider that has a key. Cached 10 minutes (these are paid APIs)."""
    if not force and time.time() - _CACHE["at"] < 600:
        return list(_CACHE["models"])
    models: List[Dict[str, Any]] = []
    status: Dict[str, Any] = {}
    async with httpx.AsyncClient(timeout=8.0) as client:
        for pid, cfg in _config().items():
            if pid not in CATALOG or not cfg.get("enabled"):
                continue
            key = _key(pid)
            if not key:
                status[pid] = {"ok": False, "error": "No API key saved"}
                continue
            try:
                ids = await _list_models(client, pid, cfg, key)
                status[pid] = {"ok": True, "count": len(ids)}
            except Exception as exc:  # noqa: BLE001
                status[pid] = {"ok": False, "error": str(exc)[:200]}
                continue
            name = CATALOG[pid]["name"]
            for mid in ids[:MAX_MODELS_PER_PROVIDER]:
                models.append({"id": f"cloud::{pid}::{mid}", "name": mid, "provider": "cloud", "providerLabel": name,
                               "endpoint": _base_url(pid, cfg), "sizeLabel": "Cloud API", "ready": True})
    _CACHE.update(at=time.time(), models=models, status=status)
    return list(models)


def invalidate() -> None:
    _CACHE["at"] = 0.0


async def test(pid: str) -> Dict[str, Any]:
    key = _key(pid)
    if not key:
        return {"ok": False, "error": "No API key saved"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            ids = await _list_models(client, pid, _config().get(pid, {}), key)
        return {"ok": True, "count": len(ids), "sample": ids[:6]}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc)[:300]}


async def stream_chat(model_id: str, messages: List[Dict[str, str]], temperature: float,
                      max_tokens: int) -> AsyncGenerator[str, None]:
    _, pid, mname = model_id.split("::", 2)
    cfg = _config().get(pid, {})
    key = _key(pid)
    if not key:
        yield f"[No API key saved for {CATALOG.get(pid, {}).get('name', pid)}. Add one in Settings > Models & providers.]"
        return

    if CATALOG.get(pid, {}).get("native") == "anthropic":
        try:
            anthropic = _anthropic()
        except RuntimeError as exc:
            yield f"[{exc}]"
            return

        system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
        convo = [{"role": m["role"], "content": m["content"]} for m in messages if m["role"] in ("user", "assistant")]
        if not convo or convo[0]["role"] != "user":
            convo.insert(0, {"role": "user", "content": "(conversation start)"})
        ac = anthropic.AsyncAnthropic(api_key=key)
        kwargs: Dict[str, Any] = {"model": mname, "max_tokens": max(max_tokens, 16000), "messages": convo}
        if system:
            kwargs["system"] = system
        try:
            async with ac.messages.stream(**kwargs) as stream:
                async for text in stream.text_stream:
                    yield text
                final = await stream.get_final_message()
                if final.stop_reason == "refusal":
                    yield "\n[Claude declined to answer this one.]"
        except anthropic.AuthenticationError:
            yield "[Anthropic rejected the API key. Check it in Settings > Models & providers.]"
        except anthropic.RateLimitError:
            yield "[Anthropic rate limit reached. Try again in a minute.]"
        except anthropic.APIStatusError as exc:
            yield f"[Anthropic error {exc.status_code}: {exc.message}]"
        except anthropic.APIConnectionError:
            yield "[Could not reach Anthropic. Check your internet connection.]"
        return

    payload = {"model": mname, "messages": messages, "stream": True, "temperature": temperature, "max_tokens": max_tokens}
    headers = {"Authorization": f"Bearer {key}"}
    if pid == "openrouter":
        headers.update({"X-Title": "Balsada"})
    async with httpx.AsyncClient(timeout=120.0) as client:
        async with client.stream("POST", f"{_base_url(pid, cfg)}/chat/completions", json=payload, headers=headers) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode(errors="replace")[:300]
                yield f"[{CATALOG.get(pid, {}).get('name', pid)} error {resp.status_code}: {body}]"
                return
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
