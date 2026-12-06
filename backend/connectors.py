"""Connector actions the companion can use, as [[CONNECTOR: service.action {"arg": "value"}]].

An action only runs when that connector is set up in Settings > Connectors AND the permission it needs
(the toggles under each connector) is switched on. Keys come from the secure store
(connector-<service>, field "value"; Discord uses bot_token / webhook_url).
"Sign in" mode (your own account in Balsada's browser) needs no key: the companion reads the page with
[[BROWSE: url]] or you send the page to chat from the browser pane.
Reddit's public pages need no key or sign-in at all.
"""
from __future__ import annotations

import json
import re
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

import httpx

import discord_connector
import secret_store

UA = {"User-Agent": "Balsada/1.0 (desktop companion)"}
Action = Callable[[Dict[str, Any], str], Awaitable[Any]]


def _key(service: str) -> str:
    return secret_store.get_secret(f"connector-{service}", "value")


def _item(service: str) -> Optional[Dict[str, Any]]:
    return next((i for i in secret_store.list_items("connector") if i["id"] == f"connector-{service}"), None)


async def _get(url: str, headers: Dict[str, str], **kw) -> Any:
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as c:
        r = await c.get(url, headers={**UA, **headers}, **kw)
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code}: {r.text[:200]}")
    return r.json()


async def _post(url: str, headers: Dict[str, str], body: Any, method: str = "POST") -> Any:
    async with httpx.AsyncClient(timeout=20.0) as c:
        r = await c.request(method, url, headers={**UA, **headers}, json=body)
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code}: {r.text[:200]}")
    return r.json() if r.content else {"ok": True}


# ---------------------------------------------------------------- services
def _gh(k: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {k}", "Accept": "application/vnd.github+json"}


async def gh_notifications(a, k):
    rows = await _get("https://api.github.com/notifications", _gh(k), params={"per_page": 15})
    return [f"{n['repository']['full_name']}: {n['subject']['title']} ({n['reason']})" for n in rows]


async def gh_issues(a, k):
    rows = await _get("https://api.github.com/issues", _gh(k), params={"filter": a.get("filter", "assigned"), "per_page": 15})
    return [f"{i['repository']['full_name']}#{i['number']}: {i['title']}" for i in rows]


async def gh_repos(a, k):
    rows = await _get("https://api.github.com/user/repos", _gh(k), params={"sort": "updated", "per_page": 15})
    return [r["full_name"] for r in rows]


async def gh_comment(a, k):
    await _post(f"https://api.github.com/repos/{a['repo']}/issues/{int(a['number'])}/comments", _gh(k), {"body": a["text"]})
    return "Comment posted."


def _sl(k: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {k}"}


async def _slack(method: str, k: str, params: Optional[Dict[str, Any]] = None, body: Optional[Dict[str, Any]] = None) -> Any:
    url = f"https://slack.com/api/{method}"
    d = await (_post(url, _sl(k), body) if body is not None else _get(url, _sl(k), params=params or {}))
    if not d.get("ok"):
        raise ValueError(d.get("error", "Slack error"))
    return d


async def sl_channels(a, k):
    d = await _slack("conversations.list", k, {"limit": 100, "types": "public_channel,private_channel"})
    return [f"#{c['name']} ({c['id']})" for c in d.get("channels", [])]


async def sl_read(a, k):
    d = await _slack("conversations.history", k, {"channel": a["channel"], "limit": int(a.get("limit", 15))})
    return [f"{m.get('user', 'bot')}: {m.get('text', '')}" for m in reversed(d.get("messages", []))]


async def sl_post(a, k):
    await _slack("chat.postMessage", k, body={"channel": a["channel"], "text": a["text"]})
    return "Posted to Slack."


def _no(k: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {k}", "Notion-Version": "2022-06-28"}


async def no_search(a, k):
    d = await _post("https://api.notion.com/v1/search", _no(k), {"query": a.get("query", ""), "page_size": 10})
    out = []
    for r in d.get("results", []):
        title = ""
        for p in (r.get("properties") or {}).values():
            if p.get("type") == "title" and p.get("title"):
                title = "".join(t.get("plain_text", "") for t in p["title"])
        out.append(f"{title or r.get('object')} ({r['id']})")
    return out


async def no_append(a, k):
    block = {"object": "block", "type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": a["text"][:1900]}}]}}
    await _post(f"https://api.notion.com/v1/blocks/{a['page_id']}/children", _no(k), {"children": [block]}, method="PATCH")
    return "Added to the Notion page."


async def tg_updates(a, k):
    d = await _get(f"https://api.telegram.org/bot{k}/getUpdates", {}, params={"limit": 15})
    return [f"{u['message']['chat']['id']} {u['message'].get('from', {}).get('first_name', '')}: {u['message'].get('text', '')}"
            for u in d.get("result", []) if "message" in u]


async def tg_send(a, k):
    await _post(f"https://api.telegram.org/bot{k}/sendMessage", {}, {"chat_id": a["chat_id"], "text": a["text"]})
    return "Sent on Telegram."


def _sp(k: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {k}"}


async def sp_now(a, k):
    async with httpx.AsyncClient(timeout=15.0) as c:
        r = await c.get("https://api.spotify.com/v1/me/player/currently-playing", headers=_sp(k))
    if r.status_code == 204:
        return "Nothing is playing."
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code}: {r.text[:200]}")
    it = r.json().get("item") or {}
    return f"{it.get('name')} by {', '.join(x['name'] for x in it.get('artists', []))}"


async def sp_control(a, k):
    cmd = a.get("command", "pause")
    if cmd not in ("play", "pause", "next", "previous"):
        raise ValueError("command must be play, pause, next or previous")
    method = "PUT" if cmd in ("play", "pause") else "POST"
    async with httpx.AsyncClient(timeout=15.0) as c:
        r = await c.request(method, f"https://api.spotify.com/v1/me/player/{cmd}", headers=_sp(k))
    if r.status_code >= 400:
        raise ValueError(f"{r.status_code}: {r.text[:200]}")
    return f"Spotify: {cmd}."


BRIDGE_FILE = secret_store.DATA_DIR / ".browser_bridge.json"


async def _reddit(url: str, params: Dict[str, Any], persona: str) -> Any:
    """Reddit asks scripts to log in now, so read it through the signed-in browser pane (Electron bridge)."""
    from urllib.parse import urlencode
    full = f"{url}?{urlencode(params)}" if params else url
    try:
        bridge = json.loads(BRIDGE_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        bridge = None
    if bridge:
        async with httpx.AsyncClient(timeout=25.0) as c:
            r = await c.get(f"http://127.0.0.1:{bridge['port']}/fetch", params={"url": full, "persona": persona},
                            headers={"x-bridge-token": bridge["token"]})
        if r.status_code < 400:
            try:
                return r.json()
            except ValueError:
                pass
        if r.status_code in (401, 403) or "login" in r.text[:2000].lower():
            raise ValueError("Reddit wants you signed in. Open reddit.com in Balsada's browser pane and log in once.")
    return await _get(full, {})


async def rd_listing(a, k):
    sub = re.sub(r"[^A-Za-z0-9_]", "", a.get("subreddit", "all"))
    d = await _reddit(f"https://www.reddit.com/r/{sub}/{a.get('sort', 'hot')}.json", {"limit": int(a.get("limit", 10))}, a.get("_persona", ""))
    return [f"{p['data']['title']} (score {p['data']['score']}) https://www.reddit.com{p['data']['permalink']}"
            for p in d["data"]["children"]]


async def rd_search(a, k):
    d = await _reddit("https://www.reddit.com/search.json", {"q": a["query"], "limit": int(a.get("limit", 10))}, a.get("_persona", ""))
    return [f"r/{p['data']['subreddit']}: {p['data']['title']} https://www.reddit.com{p['data']['permalink']}"
            for p in d["data"]["children"]]


async def rd_post(a, k):
    url = a["url"].split("?")[0].rstrip("/")
    if not re.match(r"^https://(www\.|old\.)?reddit\.com/r/", url):
        raise ValueError("Give a reddit.com post link.")
    d = await _reddit(url + ".json", {"limit": 15}, a.get("_persona", ""))
    post = d[0]["data"]["children"][0]["data"]
    comments = [c["data"].get("body", "")[:300] for c in d[1]["data"]["children"] if c.get("kind") == "t1"][:10]
    return {"title": post["title"], "text": post.get("selftext", "")[:2000], "top_comments": comments}


def _goog(k: str) -> Dict[str, str]:
    return {"Authorization": f"Bearer {k}"}


async def gm_unread(a, k):
    d = await _get("https://gmail.googleapis.com/gmail/v1/users/me/messages", _goog(k), params={"q": a.get("query", "is:unread"), "maxResults": 10})
    out = []
    for m in d.get("messages", [])[:10]:
        full = await _get(f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{m['id']}", _goog(k),
                          params={"format": "metadata", "metadataHeaders": ["From", "Subject"]})
        h = {x["name"]: x["value"] for x in full.get("payload", {}).get("headers", [])}
        out.append(f"{h.get('From', '?')}: {h.get('Subject', '')} - {full.get('snippet', '')[:120]}")
    return out


async def gc_events(a, k):
    import datetime as dt
    now = dt.datetime.now(dt.timezone.utc)
    d = await _get("https://www.googleapis.com/calendar/v3/calendars/primary/events", _goog(k),
                   params={"timeMin": now.isoformat(), "timeMax": (now + dt.timedelta(days=int(a.get("days", 1)))).isoformat(),
                           "singleEvents": "true", "orderBy": "startTime", "maxResults": 20})
    return [f"{e['start'].get('dateTime', e['start'].get('date'))}: {e.get('summary', '(no title)')}" for e in d.get("items", [])]


async def gd_search(a, k):
    q = a.get("query", "").replace("'", "\\'")
    d = await _get("https://www.googleapis.com/drive/v3/files", _goog(k),
                   params={"q": f"name contains '{q}' and trashed = false", "pageSize": 15, "fields": "files(id,name,mimeType,webViewLink)"})
    return [f"{f['name']} {f.get('webViewLink', '')}" for f in d.get("files", [])]


async def dc_read(a, k):
    return await discord_connector.read(a["channel_id"], int(a.get("limit", 15)))


async def dc_send(a, k):
    item = _item("discord") or {}
    mode = "webhook" if item.get("meta", {}).get("mode") == "webhook" else "bot"
    return await discord_connector.send(mode, a["text"], a.get("channel_id", ""))


# service -> (needs key, {action: (function, permission toggle it needs, args help)})
SERVICES: Dict[str, Tuple[bool, Dict[str, Tuple[Action, str, str]]]] = {
    "github": (True, {"notifications": (gh_notifications, "Read repositories", ""),
                      "issues": (gh_issues, "Read repositories", '{"filter": "assigned|created|mentioned"}'),
                      "repos": (gh_repos, "Read repositories", ""),
                      "comment": (gh_comment, "Comment on issues", '{"repo": "owner/name", "number": 1, "text": "..."}')}),
    "slack": (True, {"channels": (sl_channels, "Read mentions", ""),
                     "read": (sl_read, "Read mentions", '{"channel": "C123"}'),
                     "post": (sl_post, "Post messages", '{"channel": "C123", "text": "..."}')}),
    "notion": (True, {"search": (no_search, "Search pages", '{"query": "..."}'),
                      "append": (no_append, "Append entries", '{"page_id": "...", "text": "..."}')}),
    "telegram": (True, {"updates": (tg_updates, "Send & receive messages", ""),
                        "send": (tg_send, "Send & receive messages", '{"chat_id": "123", "text": "..."}')}),
    "spotify": (True, {"now_playing": (sp_now, "Read playlists", ""),
                       "control": (sp_control, "Control playback", '{"command": "play|pause|next|previous"}')}),
    "reddit": (False, {"listing": (rd_listing, "Read saved posts", '{"subreddit": "cats", "sort": "hot|new|top"}'),
                       "search": (rd_search, "Read saved posts", '{"query": "..."}'),
                       "post": (rd_post, "Read saved posts", '{"url": "https://www.reddit.com/r/.../comments/..."}')}),
    "gmail": (True, {"unread": (gm_unread, "Read & summarize threads", '{"query": "is:unread"}')}),
    "gcal": (True, {"events": (gc_events, "Read events", '{"days": 1}')}),
    "gdrive": (True, {"search": (gd_search, "Search files", '{"query": "..."}')}),
    "discord": (True, {"read": (dc_read, "Read channels", '{"channel_id": "123"}'),
                       "send": (dc_send, "Post messages", '{"text": "...", "channel_id": "123 (bot mode)"}')}),
}


def _allowed(service: str, permission: str) -> Tuple[bool, str]:
    item = _item(service)
    needs_key = SERVICES[service][0]
    if not item:
        if not needs_key:
            return True, ""
        return False, f"{service} isn't set up. Add it in Settings > Connectors."
    meta = item.get("meta", {})
    if meta.get("mode") == "web" and needs_key:
        return False, f"{service} is set to Sign in mode: read it in the browser pane instead."
    if not meta.get(permission):
        return False, f"Switch on '{permission}' for {service} in Settings > Connectors first."
    return True, ""


async def run(service: str, action: str, args: Dict[str, Any], persona_id: str = "") -> Any:
    if service not in SERVICES or action not in SERVICES[service][1]:
        raise ValueError(f"Unknown connector action {service}.{action}")
    fn, perm, _ = SERVICES[service][1][action]
    ok, why = _allowed(service, perm)
    if not ok:
        raise ValueError(why)
    key = _key(service) if SERVICES[service][0] and service != "discord" else ""
    if SERVICES[service][0] and service != "discord" and not key:
        raise ValueError(f"No key saved for {service}.")
    return await fn({**args, "_persona": persona_id}, key)


def prompt_block() -> str:
    """Tells the companion which connector actions it may use right now."""
    lines = []
    for service, (needs_key, actions) in SERVICES.items():
        usable = [f"{service}.{name}{(' ' + h) if h else ''}" for name, (_, perm, h) in actions.items() if _allowed(service, perm)[0]]
        if usable and (needs_key or _item(service) is not None or service == "reddit"):
            lines += usable
    if not lines:
        return ""
    return ("\nConnected apps. To use one, write [[CONNECTOR: service.action {json args}]] on its own line, e.g. "
            "[[CONNECTOR: reddit.listing {\"subreddit\": \"cats\"}]]. Only post or send when the user asked you to.\n- "
            + "\n- ".join(lines))


async def run_inline(reply_text: str, persona_id: str = "") -> List[Dict[str, Any]]:
    runs = []
    for m in re.finditer(r"\[\[CONNECTOR:\s*([a-z]+)\.([a-z_]+)\s*(\{.*?\})?\s*\]\]", reply_text, re.S):
        service, action, raw = m.group(1), m.group(2), m.group(3) or "{}"
        try:
            result = await run(service, action, json.loads(raw), persona_id)
            runs.append({"tool": "connector", "ok": True, "name": f"{service}.{action}", "result": result})
        except Exception as exc:  # noqa: BLE001
            runs.append({"tool": "connector", "ok": False, "name": f"{service}.{action}", "result": str(exc)[:300]})
    return runs
