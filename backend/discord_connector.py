"""Discord, three ways (the user picks in Settings > Connectors):

- browser: the user's own account in Balsada's built-in browser (discord.com/app). Nothing here; the
  frontend opens the pane. We never automate a user account with its token: that breaks Discord's terms.
- bot: a bot the user creates for free and adds to their own servers. Token saved in the secure store.
- webhook: a channel webhook URL (Server Settings > Integrations > Webhooks). Post-only, no account.

Secrets live in the secure store as connector-discord (fields: bot_token, webhook_url).
"""
from typing import Any, Dict, List

import httpx

import secret_store

API = "https://discord.com/api/v10"
ITEM = "connector-discord"


def _bot_headers() -> Dict[str, str]:
    token = secret_store.get_secret(ITEM, "bot_token") or secret_store.get_secret(ITEM, "value")  # older saves
    if not token:
        raise ValueError("No Discord bot token saved. Add one in Settings > Connectors > Discord.")
    return {"Authorization": f"Bot {token}", "User-Agent": "Balsada (desktop companion, 1.0)"}


def _webhook_url() -> str:
    url = secret_store.get_secret(ITEM, "webhook_url").strip()
    if not url:
        raise ValueError("No Discord webhook saved. Add one in Settings > Connectors > Discord.")
    if not (url.startswith("https://discord.com/api/webhooks/") or url.startswith("https://discordapp.com/api/webhooks/")):
        raise ValueError("That doesn't look like a Discord webhook URL.")
    return url


def _check(res: httpx.Response) -> Any:
    if res.status_code >= 400:
        try:
            msg = res.json().get("message", res.text)
        except Exception:
            msg = res.text
        raise ValueError(f"Discord said {res.status_code}: {msg}")
    return res.json() if res.content else {}


async def test(mode: str) -> Dict[str, Any]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        if mode == "webhook":
            info = _check(await client.get(_webhook_url()))
            return {"ok": True, "detail": f"Webhook '{info.get('name', '?')}' for channel {info.get('channel_id', '?')}"}
        h = _bot_headers()
        me = _check(await client.get(f"{API}/users/@me", headers=h))
        guilds = _check(await client.get(f"{API}/users/@me/guilds", headers=h))
        return {"ok": True, "detail": f"Bot {me.get('username')} is in {len(guilds)} server(s)",
                "servers": [{"id": g["id"], "name": g["name"]} for g in guilds]}


async def channels(guild_id: str) -> List[Dict[str, str]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        rows = _check(await client.get(f"{API}/guilds/{guild_id}/channels", headers=_bot_headers()))
    return [{"id": c["id"], "name": c["name"]} for c in rows if c.get("type") in (0, 5)]  # text + announcement


async def read(channel_id: str, limit: int = 20) -> List[Dict[str, str]]:
    async with httpx.AsyncClient(timeout=15.0) as client:
        rows = _check(await client.get(f"{API}/channels/{channel_id}/messages", params={"limit": max(1, min(limit, 100))},
                                       headers=_bot_headers()))
    return [{"author": m.get("author", {}).get("username", "?"), "content": m.get("content", ""), "at": m.get("timestamp", "")}
            for m in reversed(rows)]


async def send(mode: str, text: str, channel_id: str = "", username: str = "") -> Dict[str, Any]:
    text = text.strip()
    if not text:
        raise ValueError("Nothing to send.")
    body: Dict[str, Any] = {"content": text[:2000], "allowed_mentions": {"parse": []}}  # never ping @everyone by accident
    async with httpx.AsyncClient(timeout=15.0) as client:
        if mode == "webhook":
            if username:
                body["username"] = username[:80]
            _check(await client.post(_webhook_url(), params={"wait": "true"}, json=body))
            return {"ok": True}
        if not channel_id:
            raise ValueError("Pick a channel first.")
        _check(await client.post(f"{API}/channels/{channel_id}/messages", headers=_bot_headers(), json=body))
        return {"ok": True}
