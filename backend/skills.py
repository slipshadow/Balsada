"""Skills: folders with a SKILL.md (the AgentSkills format Hermes Agent uses).

Where skills come from:
- third_party/hermes-agent/skills/           Hermes core skills (on by default)
- third_party/hermes-agent/optional-skills/  Hermes optional skills (off until turned on)
- data/skills/                               your own skills (on by default)

Each SKILL.md starts with YAML front matter (name, description, platforms, metadata.hermes.tags).
The companion sees a short list of the turned-on skills; the full text of the ones that match the
message is added to the system prompt, and [[SKILL: name]] shows one on request.
On/off choices live in the `skills_enabled` setting ({skill id: bool}).
"""
from __future__ import annotations

import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import db

ROOT = Path(__file__).resolve().parent.parent
SOURCES = [
    ("core", ROOT / "third_party" / "hermes-agent" / "skills", True),
    ("optional", ROOT / "third_party" / "hermes-agent" / "optional-skills", False),
    ("user", ROOT / "data" / "skills", True),
]
PLATFORM = {"win32": "windows", "darwin": "macos"}.get(sys.platform, "linux")
MAX_BODY = 6000
_CACHE: Dict[str, Any] = {"at": 0.0, "skills": []}
_WORD = re.compile(r"[a-z0-9]{3,}")
_STOP = {"the", "and", "for", "with", "via", "you", "your", "use", "using", "from", "into", "that", "this", "when", "what",
         "can", "how", "are", "make", "help", "please", "want", "need", "about", "all", "any", "get", "new"}


def _front_matter(text: str) -> tuple[Dict[str, Any], str]:
    if not text.startswith("---"):
        return {}, text
    end = text.find("\n---", 3)
    if end < 0:
        return {}, text
    raw, body = text[3:end], text[end + 4:].lstrip("\n")
    try:
        import yaml  # type: ignore
        meta = yaml.safe_load(raw) or {}
        return (meta if isinstance(meta, dict) else {}), body
    except Exception:
        meta: Dict[str, Any] = {}
        for line in raw.splitlines():
            m = re.match(r"^(\w+):\s*(.*)$", line)
            if m:
                meta[m.group(1)] = m.group(2).strip().strip('"\'')
        return meta, body


def _scan() -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    seen = set()
    for source, folder, default_on in SOURCES:
        if not folder.exists():
            continue
        for path in sorted(folder.rglob("SKILL.md")):
            try:
                meta, body = _front_matter(path.read_text(encoding="utf-8", errors="replace"))
            except OSError:
                continue
            name = str(meta.get("name") or path.parent.name)
            sid = f"{source}:{name}"
            if sid in seen:
                continue
            seen.add(sid)
            platforms = meta.get("platforms") or []
            if isinstance(platforms, str):
                platforms = [p.strip() for p in platforms.strip("[]").split(",") if p.strip()]
            tags = (((meta.get("metadata") or {}).get("hermes") or {}).get("tags") or []) if isinstance(meta.get("metadata"), dict) else []
            out.append({
                "id": sid, "name": name, "description": str(meta.get("description") or "")[:300],
                "source": source, "category": path.parent.parent.name if path.parent.parent != folder else "",
                "platforms": platforms, "tags": [str(t) for t in tags][:12],
                "license": str(meta.get("license") or ""), "supported": not platforms or PLATFORM in platforms,
                "default_on": default_on, "path": str(path), "_body": body,
            })
    return out


def _all(force: bool = False) -> List[Dict[str, Any]]:
    if force or time.time() - _CACHE["at"] > 120:
        _CACHE["skills"], _CACHE["at"] = _scan(), time.time()
    return _CACHE["skills"]


def _enabled_map() -> Dict[str, bool]:
    m = db.get_all_settings().get("skills_enabled") or {}
    return m if isinstance(m, dict) else {}


def is_on(s: Dict[str, Any], overrides: Optional[Dict[str, bool]] = None) -> bool:
    overrides = _enabled_map() if overrides is None else overrides
    return bool(overrides.get(s["id"], s["default_on"])) and s["supported"]


def list_skills(force: bool = False) -> List[Dict[str, Any]]:
    ov = _enabled_map()
    return [{**{k: v for k, v in s.items() if not k.startswith("_")}, "enabled": is_on(s, ov)} for s in _all(force)]


def set_enabled(skill_id: str, on: bool) -> None:
    m = _enabled_map()
    m[skill_id] = bool(on)
    db.set_setting("skills_enabled", m)


def get(name: str) -> Optional[Dict[str, Any]]:
    name = name.strip().lower()
    for s in _all():
        if s["name"].lower() == name or s["id"].lower() == name:
            return s
    return None


def _words(text: str) -> set:
    return {w for w in _WORD.findall(text.lower()) if w not in _STOP}


def prompt_block(user_text: str, big_model: bool = False) -> str:
    """Index of turned-on skills, plus the full text of the best matches for this message.
    Small local models get names only and one trimmed match, so their short context isn't used up."""
    max_index, max_full, body_cap = (60, 2, MAX_BODY) if big_model else (40, 1, 2500)
    ov = _enabled_map()
    on = [s for s in _all() if is_on(s, ov)]
    if not on:
        return ""
    msg = _words(user_text)
    scored = []
    for s in on:
        name_words = _words(s["name"].replace("-", " "))
        hay = _words(" ".join([s["description"], " ".join(s["tags"])]))
        score = 3 * len(msg & name_words) + len(msg & hay)
        if score >= 2:
            scored.append((score, s))
    scored.sort(key=lambda x: -x[0])
    lines = ["\nSkills you can use (say [[SKILL: name]] to read one in full):"]
    if big_model:
        lines += [f"- {s['name']}: {s['description']}" for s in on[:max_index]]
    else:
        lines.append(", ".join(s["name"] for s in on[:max_index]))
    if len(on) > max_index:
        lines.append(f"- …and {len(on) - max_index} more.")
    for _, s in scored[:max_full]:
        lines.append(f"\n## Skill: {s['name']} (matches this request)\n{s['_body'][:body_cap]}")
    return "\n".join(lines)


def run_inline(reply_text: str) -> List[Dict[str, Any]]:
    """Handles [[SKILL: name]] in a reply."""
    runs = []
    for m in re.finditer(r"\[\[SKILL:\s*([^\]]+)\]\]", reply_text):
        s = get(m.group(1))
        runs.append({"tool": "skill", "ok": bool(s), "name": m.group(1).strip(),
                     "text": s["_body"][:MAX_BODY] if s else "No skill by that name."})
    return runs
