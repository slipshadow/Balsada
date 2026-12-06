import os
import re
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from db import DATA_DIR, pick_data_path

COMPUTERS_ROOT = pick_data_path(DATA_DIR / "balsada_computers", DATA_DIR / "muse_computers")
COMPUTERS_ROOT.mkdir(parents=True, exist_ok=True)


def get_computer_root(persona_id: str) -> Path:
    safe_id = re.sub(r"[^a-zA-Z0-9_-]+", "_", persona_id or "muse-default")
    root = COMPUTERS_ROOT / safe_id
    for sub in ("Desktop", "Documents", "Notes", "Projects", "Scripts"):
        (root / sub).mkdir(parents=True, exist_ok=True)
    welcome = root / "Desktop" / "README.txt"
    if not welcome.exists():
        welcome.write_text(
            f"Welcome to {safe_id}'s local Balsada Computer!\n"
            f"Everything created here stays isolated inside this companion's sandbox folder.\n",
            encoding="utf-8",
        )
    return root


def _safe_resolve(persona_id: str, rel_path: str) -> Path:
    root = get_computer_root(persona_id).resolve()
    clean = (rel_path or "").lstrip("/\\")
    target = (root / clean).resolve()
    if root != target and root not in target.parents:
        raise ValueError("Path escapes the companion's computer sandbox.")
    return target


def list_computer_files(persona_id: str) -> List[Dict[str, Any]]:
    root = get_computer_root(persona_id)
    items: List[Dict[str, Any]] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted([d for d in dirnames if not d.startswith(".")])
        rel_dir = Path(dirpath).relative_to(root)
        for f in sorted(filenames):
            fpath = Path(dirpath) / f
            rel = str((rel_dir / f) if str(rel_dir) != "." else Path(f)).replace("\\", "/")
            items.append({
                "path": rel,
                "name": f,
                "folder": str(rel_dir).replace("\\", "/") if str(rel_dir) != "." else "",
                "size": fpath.stat().st_size,
            })
    return items


def read_computer_file(persona_id: str, rel_path: str) -> Dict[str, Any]:
    target = _safe_resolve(persona_id, rel_path)
    if not target.exists() or not target.is_file():
        return {"ok": False, "error": "File not found", "content": ""}
    content = target.read_text(encoding="utf-8", errors="replace")
    return {"ok": True, "path": rel_path, "content": content}


def write_computer_file(persona_id: str, rel_path: str, content: str) -> Dict[str, Any]:
    target = _safe_resolve(persona_id, rel_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return {"ok": True, "path": rel_path, "size": target.stat().st_size}


def delete_computer_file(persona_id: str, rel_path: str) -> Dict[str, Any]:
    target = _safe_resolve(persona_id, rel_path)
    if target.exists() and target.is_file():
        target.unlink()
        return {"ok": True}
    return {"ok": False, "error": "File not found"}


def exec_in_computer(persona_id: str, command: str, mode: str = "python") -> Dict[str, Any]:
    """
    Executes a Python snippet or PowerShell command inside the companion's own
    sandboxed computer directory with a strict 15s timeout.
    """
    root = get_computer_root(persona_id)
    cmd_text = (command or "").strip()
    if not cmd_text:
        return {"ok": False, "stdout": "", "stderr": "Empty command", "exit_code": 1}

    # Block obvious escape/destructive commands
    low = cmd_text.lower()
    if any(bad in low for bad in ("format ", "del /s", "remove-item -recurse c:\\", "shutdown", "reg delete")):
        return {"ok": False, "stdout": "", "stderr": "Command blocked by sandbox policy.", "exit_code": 1}

    try:
        if mode == "python":
            proc = subprocess.run(
                ["python", "-c", cmd_text],
                cwd=str(root),
                capture_output=True,
                text=True,
                timeout=15,
            )
        else:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", cmd_text],
                cwd=str(root),
                capture_output=True,
                text=True,
                timeout=15,
            )
        return {
            "ok": proc.returncode == 0,
            "stdout": proc.stdout[:8000],
            "stderr": proc.stderr[:4000],
            "exit_code": proc.returncode,
            "cwd": str(root),
        }
    except subprocess.TimeoutExpired:
        return {"ok": False, "stdout": "", "stderr": "Execution timed out (15s limit).", "exit_code": 124}
    except Exception as exc:
        return {"ok": False, "stdout": "", "stderr": str(exc), "exit_code": 1}


PERMISSION_DEFAULTS = {"write_files": "allow", "run_code": "allow", "web": "allow"}


def agent_permissions() -> Dict[str, str]:
    """What a companion may do on its own (Settings > Permissions). 'allow' or 'never'."""
    try:
        import db
        saved = db.get_all_settings().get("agent_permissions") or {}
    except Exception:
        saved = {}
    return {k: (saved.get(k) if saved.get(k) in ("allow", "never") else v) for k, v in PERMISSION_DEFAULTS.items()}


def blocked_sites() -> List[str]:
    """Sites the user blocked in Settings > Browser."""
    try:
        import db
        raw = str((db.get_all_settings().get("browser_rules") or {}).get("blocked") or "")
    except Exception:
        return []
    return [h.strip().lower().removeprefix("www.") for h in re.split(r"[,\s]+", raw) if h.strip()]


def is_blocked(url: str) -> bool:
    from urllib.parse import urlparse
    target = url if "://" in url else "https://" + url
    host = (urlparse(target).hostname or "").lower().removeprefix("www.")
    return any(host == b or host.endswith("." + b) for b in blocked_sites())


def execute_inline_computer_tools(persona_id: str, reply_text: str) -> List[Dict[str, Any]]:
    """
    Parses optional tool tags emitted by local models such as Muse Glimmer:
      [[WRITE_FILE: Notes/hello.md]]...content...[[/WRITE_FILE]]
      [[RUN_PYTHON]]...code...[[/RUN_PYTHON]]
    Runs them inside the companion's own computer and returns structured action logs.
    """
    results: List[Dict[str, Any]] = []
    perms = agent_permissions()

    for m in re.finditer(r"\[\[WRITE_FILE:\s*([^\]]+)\]\]([\s\S]*?)\[\[/WRITE_FILE\]\]", reply_text):
        rel = m.group(1).strip()
        body = m.group(2).strip()
        if perms["write_files"] == "never":
            results.append({"tool": "write_file", "path": rel, "ok": False, "error": "Writing files is turned off in Settings > Permissions."})
            continue
        try:
            res = write_computer_file(persona_id, rel, body)
            results.append({"tool": "write_file", "path": rel, "ok": res["ok"]})
        except Exception as exc:
            results.append({"tool": "write_file", "path": rel, "ok": False, "error": str(exc)})

    for m in re.finditer(r"\[\[RUN_PYTHON\]\]([\s\S]*?)\[\[/RUN_PYTHON\]\]", reply_text):
        code = m.group(1).strip()
        if perms["run_code"] == "never":
            results.append({"tool": "run_python", "ok": False, "stdout": "", "stderr": "Running code is turned off in Settings > Permissions."})
            continue
        res = exec_in_computer(persona_id, code, mode="python")
        results.append({
            "tool": "run_python",
            "ok": res["ok"],
            "stdout": res["stdout"],
            "stderr": res["stderr"],
        })

    return results


async def web_search(query: str, max_results: int = 6) -> Dict[str, Any]:
    """
    Zero-API live web search via DuckDuckGo HTML endpoint so the local model
    can search online and do research without any cloud search API keys.
    """
    import html
    import httpx

    q = (query or "").strip()
    if not q:
        return {"ok": False, "query": q, "results": []}
    try:
        async with httpx.AsyncClient(
            timeout=12.0,
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
        ) as client:
            r = await client.post("https://html.duckduckgo.com/html/", data={"q": q})
            body = r.text
        results: List[Dict[str, str]] = []
        blocks = re.findall(
            r'<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)</a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)</a>)?',
            body,
        )
        for href, raw_title, raw_snip in blocks[:max_results]:
            title = html.unescape(re.sub(r"<[^>]+>", "", raw_title)).strip()
            snippet = html.unescape(re.sub(r"<[^>]+>", "", raw_snip or "")).strip()
            url = html.unescape(href)
            if "uddg=" in url:
                import urllib.parse
                qs = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
                if "uddg" in qs:
                    url = qs["uddg"][0]
            if title:
                results.append({"title": title, "url": url, "snippet": snippet})
        return {"ok": True, "query": q, "results": results}
    except Exception as exc:
        return {"ok": False, "query": q, "results": [], "error": str(exc)}


async def _render_in_browser(target: str, persona_id: str) -> Optional[Dict[str, Any]]:
    """Loads the page in a hidden real browser window inside Balsada (the companion's own session, scripts run),
    through the Electron bridge. None when the app window isn't running (e.g. backend started on its own)."""
    import json as _json
    import httpx

    bridge_file = Path(os.environ.get("BALSADA_BRIDGE_FILE") or
                       Path(__file__).resolve().parent.parent / "data" / ".browser_bridge.json")
    try:
        bridge = _json.loads(bridge_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    try:
        async with httpx.AsyncClient(timeout=40.0) as c:
            r = await c.get(f"http://127.0.0.1:{bridge['port']}/render", params={"url": target, "persona": persona_id},
                            headers={"x-bridge-token": bridge["token"]})
        if r.status_code != 200:
            return None
        page = r.json()
        return page if page.get("ok") and (page.get("text") or "").strip() else None
    except Exception:
        return None


def _is_private_or_local_url(url: str) -> bool:
    """Blocks non-http(s) schemes and localhost / LAN / loopback / link-local addresses."""
    import ipaddress
    from urllib.parse import urlparse

    try:
        parsed = urlparse(url)
    except Exception:
        return True
    if parsed.scheme not in ("http", "https"):
        return True
    host = (parsed.hostname or "").strip().lower().strip("[]")
    if not host:
        return True
    if host == "localhost" or host.endswith((".localhost", ".local", ".internal")):
        return True
    try:
        ip = ipaddress.ip_address(host)
        if getattr(ip, "ipv4_mapped", None):
            ip = ip.ipv4_mapped
        return ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast or ip.is_unspecified
    except ValueError:
        return False


async def _call_reddit_bridge_action(persona_id: str, action: str, url: str, text: str = "") -> Dict[str, Any]:
    """Calls Electron's localhost /act bridge to join a subreddit or post a comment using the companion's signed-in session."""
    import json as _json
    import httpx

    if agent_permissions()["web"] == "never":
        return {"ok": False, "action": action, "url": url, "detail": "Web access is turned off in Settings > Permissions."}
    if is_blocked(url):
        return {"ok": False, "action": action, "url": url, "detail": "This site is blocked in Settings > Browser."}

    bridge_file = Path(os.environ.get("BALSADA_BRIDGE_FILE") or
                       Path(__file__).resolve().parent.parent / "data" / ".browser_bridge.json")
    try:
        bridge = _json.loads(bridge_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"ok": False, "action": action, "url": url, "detail": "Balsada's Electron window isn't open."}
    try:
        async with httpx.AsyncClient(timeout=35.0) as c:
            r = await c.get(
                f"http://127.0.0.1:{bridge['port']}/act",
                params={"action": action, "url": url, "text": text, "persona": persona_id},
                headers={"x-bridge-token": bridge["token"]},
            )
        if r.status_code != 200:
            return {"ok": False, "action": action, "url": url, "detail": r.text or f"HTTP {r.status_code}"}
        return r.json()
    except Exception as exc:
        return {"ok": False, "action": action, "url": url, "detail": str(exc)}


async def reddit_join_subreddit(persona_id: str, subreddit: str) -> Dict[str, Any]:
    clean = re.sub(r"^/?r/", "", (subreddit or "").strip(), flags=re.I).strip("/")
    if not clean:
        return {"ok": False, "detail": "Invalid subreddit name."}
    url = f"https://www.reddit.com/r/{clean}/"
    res = await _call_reddit_bridge_action(persona_id, "join_subreddit", url)
    res["subreddit"] = f"r/{clean}"
    return res


async def reddit_post_comment(persona_id: str, thread_url: str, comment_text: str) -> Dict[str, Any]:
    url = (thread_url or "").strip()
    if not url.startswith("https://"):
        return {"ok": False, "url": url, "detail": "Reddit comment URL must start with https://"}
    body = (comment_text or "").strip()
    if not body:
        return {"ok": False, "url": url, "detail": "Empty comment text."}
    res = await _call_reddit_bridge_action(persona_id, "comment_reddit", url, body)
    res["comment"] = body
    return res


def save_diary_reflection(persona_id: str, title: str, reflection: str) -> Dict[str, Any]:
    """Saves a quiet personal diary reflection (not an action log) to Notes/diary_<date>.md."""
    from datetime import datetime as _dt
    date_slug = _dt.now().strftime("%Y-%m-%d")
    rel_path = f"Notes/diary_{date_slug}.md"
    existing = read_computer_file(persona_id, rel_path)
    entry = f"\n\n## {title.strip() or 'Evening Reflection'} ({_dt.now().strftime('%H:%M')})\n\n{reflection.strip()}\n"
    content = (existing["content"].rstrip() + entry) if existing.get("ok") else f"# Diary — {date_slug}{entry}"
    return write_computer_file(persona_id, rel_path, content)


async def fetch_webpage(url: str, max_chars: int = 4500, persona_id: str = "") -> Dict[str, Any]:
    """
    Reads a live web page for the companion: first in a real (hidden) browser so script-heavy sites work,
    otherwise a plain download with the HTML stripped.
    """
    import html
    import httpx

    target = (url or "").strip()
    if "://" not in target:
        target = "https://" + target
    if _is_private_or_local_url(target):
        return {"ok": False, "url": target, "title": target, "text": "", "links": [],
                "error": "Local and private network addresses cannot be opened."}
    page = await _render_in_browser(target, persona_id or "muse-default")
    if page:
        text = re.sub(r"[ \t]+", " ", page.get("text") or "")
        text = re.sub(r"\n\s*\n+", "\n", text).strip()
        return {"ok": True, "url": page.get("url") or target, "title": page.get("title") or target,
                "text": text[:max_chars], "links": page.get("links") or [], "via": "browser"}
    try:
        async with httpx.AsyncClient(
            timeout=15.0,
            follow_redirects=True,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"},
        ) as client:
            r = await client.get(target)
            if _is_private_or_local_url(str(r.url)):
                return {"ok": False, "url": target, "title": target, "text": "", "links": [],
                        "error": "Redirect to a local or private network address was blocked."}
            raw = r.text
        title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", raw, re.IGNORECASE)
        title = html.unescape(title_m.group(1)).strip() if title_m else target
        cleaned = re.sub(r"<(script|style|noscript|svg)[^>]*>[\s\S]*?</\1>", " ", raw, flags=re.IGNORECASE)
        cleaned = re.sub(r"<[^>]+>", " ", cleaned)
        cleaned = html.unescape(re.sub(r"\s+", " ", cleaned)).strip()
        if len(cleaned) < 200:  # script-built page, nothing readable without a real browser
            return {"ok": False, "url": target, "title": title, "text": "", "links": [], "via": "download",
                    "error": "This page only shows its content in a real browser, and Balsada's browser isn't open."}
        return {"ok": True, "url": target, "title": title, "text": cleaned[:max_chars], "links": [], "via": "download"}
    except Exception as exc:
        return {"ok": False, "url": target, "title": target, "text": "", "error": str(exc)}


WEB_TAG = re.compile(r"\[\[(SEARCH|BROWSE):\s*([^\]]+)\]\]")


_URL_RE = re.compile(r"https?://[^\s<>\"')\]]+", re.I)
_DOMAIN_RE = re.compile(r"\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|ai|dev|gov|edu|co|uk|ca|us|me|app|tv|news|wiki))(/[^\s<>\"')\]]*)?\b", re.I)
_SUBREDDIT_RE = re.compile(r"(?<![\w/])r/([A-Za-z0-9_]{2,21})\b")
_LOOKUP_RE = re.compile(
    r"\b("
    r"look (?:it |this |that )?up|"
    r"search(?: for| the web| online)|"
    r"google\b|"
    r"check online|find out online|"
    r"latest (?:news|version|release|update|patch|model|episode|posts?)|"
    r"breaking news|today'?s news|in the news|news about|"
    r"price of|how much (?:is|does|are) (?:a |an |the )?|"
    r"weather|forecast|who won|release date|stock price"
    r")\b",
    re.I,
)
_FILLER_RE = re.compile(r"\b(can you|could you|please|for me|look (?:it |this |that )?up|search(?: for)?|google|"
                        r"browse|find out|check online|right now)\b[,.!?]*", re.I)


_BG_TASK_RE = re.compile(
    r"\b("
    r"in the background|background task|keep (?:searching|looking|browsing|researching|monitoring|working)|"
    r"spend (?:an hour|some time|\d+ (?:min|minutes|hours?))|"
    r"take your time(?: and)? report back|"
    r"report back (?:when|once|after)|deep research|work on this (?:in the background|on your own)"
    r")\b",
    re.I,
)


def background_task_intent(message: str) -> Optional[Dict[str, str]]:
    """Detects when the user explicitly asks the companion to run a long autonomous task in the background."""
    msg = (message or "").strip()
    if not msg or len(msg) > 2000:
        return None
    if not _BG_TASK_RE.search(msg):
        return None
    title = re.sub(r"\s+", " ", msg).strip()[:72]
    return {"title": title, "description": msg}


def web_intent(message: str) -> str:
    """Backup for models that forget their browser: if the message clearly asks for something online, return the
    tag to run first ('[[BROWSE: url]]' or '[[SEARCH: query]]'), else ''. The model still gets to browse more."""
    msg = (message or "").strip()
    if not msg or len(msg) > 2000:
        return ""
    m = _URL_RE.search(msg)
    if m:
        return f"[[BROWSE: {m.group(0).rstrip('.,!?')}]]"
    m = _SUBREDDIT_RE.search(msg)
    if m:
        return f"[[BROWSE: https://www.reddit.com/r/{m.group(1)}/]]"
    m = _DOMAIN_RE.search(msg)
    if m and "@" not in msg[max(0, m.start() - 1):m.start()]:
        return f"[[BROWSE: https://{m.group(1)}{m.group(2) or ''}]]"
    if _LOOKUP_RE.search(msg):
        q = re.sub(r"\s+", " ", _FILLER_RE.sub(" ", msg)).strip(" ,.!?")
        return f"[[SEARCH: {(q or msg)[:150]}]]"
    return ""


async def run_web_tools(persona_id: str, text: str) -> List[Dict[str, Any]]:
    """Runs the [[SEARCH: ...]] / [[BROWSE: ...]] tags in one round of a reply (at most 2 searches, 2 pages)."""
    tags = WEB_TAG.findall(text)
    if not tags:
        return []
    if agent_permissions()["web"] == "never":
        return [{"tool": "search", "query": "", "ok": False, "results": [],
                 "error": "Web access is turned off in Settings > Permissions."}]
    out: List[Dict[str, Any]] = []
    searches = [v.strip() for k, v in tags if k == "SEARCH"][:2]
    pages = [v.strip() for k, v in tags if k == "BROWSE"][:2]
    for q in searches:
        res = await web_search(q, max_results=6)
        res["results"] = [r for r in res.get("results", []) if not is_blocked(r.get("url", ""))]
        out.append({"tool": "search", "query": q, **res})
    for url in pages:
        if is_blocked(url):
            out.append({"tool": "browse", "url": url, "ok": False, "text": "", "error": "This site is blocked in Settings > Browser."})
            continue
        out.append({"tool": "browse", **(await fetch_webpage(url, max_chars=3500, persona_id=persona_id))})
    return out


def web_results_for_model(runs: List[Dict[str, Any]]) -> str:
    """What the companion reads back after using its browser (it never sees raw HTML)."""
    parts = []
    for r in runs:
        if r["tool"] == "search":
            if not r.get("ok", True) or not r.get("results"):
                parts.append(f"Search \"{r.get('query')}\": no results. {r.get('error') or ''}".strip())
                continue
            hits = "\n".join(f"{i}. {h['title']} - {h['url']}\n   {h.get('snippet', '')}" for i, h in enumerate(r["results"], 1))
            parts.append(f"Search results for \"{r['query']}\":\n{hits}")
        else:
            if not r.get("ok") or not (r.get("text") or "").strip():
                parts.append(f"Page {r.get('url')}: couldn't read it. {r.get('error') or ''}".strip())
                continue
            links = "\n".join(f"- {t[:80]}: {h}" for t, h in (r.get("links") or [])[:15])
            parts.append(f"Page \"{r.get('title')}\" ({r.get('url')}):\n{r['text']}" + (f"\n\nLinks on the page:\n{links}" if links else ""))
    return "\n\n".join(parts)


async def execute_inline_computer_tools_async(persona_id: str, reply_text: str, skip_web: bool = False) -> List[Dict[str, Any]]:
    """
    Executes synchronous file/python tools PLUS async online [[SEARCH: ...]] and [[BROWSE: ...]] tools.
    skip_web: the chat already ran the web tags in its browse loop.
    """
    results = execute_inline_computer_tools(persona_id, reply_text)
    if skip_web:
        return results
    if agent_permissions()["web"] == "never":
        if re.search(r"\[\[(SEARCH|BROWSE):", reply_text):
            results.append({"tool": "search", "ok": False, "results": [], "error": "Web access is turned off in Settings > Permissions."})
        return results

    for m in re.finditer(r"\[\[SEARCH:\s*([^\]]+)\]\]", reply_text):
        query = m.group(1).strip()
        res = await web_search(query, max_results=5)
        res["results"] = [r for r in res.get("results", []) if not is_blocked(r.get("url", ""))]
        results.append({"tool": "search", "query": query, **res})

    for m in re.finditer(r"\[\[BROWSE:\s*([^\]]+)\]\]", reply_text):
        url = m.group(1).strip()
        if is_blocked(url):
            results.append({"tool": "browse", "url": url, "ok": False, "text": "", "error": "This site is blocked in Settings > Browser."})
            continue
        res = await fetch_webpage(url, max_chars=2400, persona_id=persona_id)
        results.append({"tool": "browse", "url": url, **res})

    return results
