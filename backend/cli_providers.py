"""Use your AI subscription: chat through the official command-line tools you installed and signed in to.

- Claude Code (`claude`): signed in with your Claude plan, or an Anthropic key.
- Codex CLI (`codex`): signed in with your ChatGPT plan, or an OpenAI key.
- Gemini CLI (`gemini`): signed in with your Google account.

Balsada never sees or stores these sign-ins: each tool keeps its own login, and Balsada runs it on this
computer the same way you would in a terminal. Usage counts against your plan's limits. The tools run
with their own tools switched off (or read-only), in an empty folder, so they only answer the chat.
Off until turned on in Settings > Models & providers (`cli_providers` setting). Model ids: `cli::<id>::<model>`.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, AsyncGenerator, Dict, List

import db

SANDBOX = Path(__file__).resolve().parent.parent / "data" / "cli_sandbox"
HOME = Path.home()
CATALOG: Dict[str, Dict[str, Any]] = {
    "claude": {"name": "Claude Code (your Claude plan)", "cmd": "claude", "models": ["default", "sonnet", "opus", "haiku"],
               "signed_in": [HOME / ".claude" / ".credentials.json"], "login": "claude",
               "login_hint": "In the window that opens, type /login and follow the steps, then close it.",
               "get": "https://docs.anthropic.com/en/docs/claude-code/setup"},
    "codex": {"name": "Codex (your ChatGPT plan)", "cmd": "codex", "models": ["default"],
              "signed_in": [HOME / ".codex" / "auth.json"], "login": "codex login",
              "login_hint": "Your browser opens; sign in with your ChatGPT account.",
              "get": "https://developers.openai.com/codex/cli"},
    "gemini": {"name": "Gemini CLI (your Google account)", "cmd": "gemini", "models": ["default"],
               "signed_in": [HOME / ".gemini" / "oauth_creds.json"], "login": "gemini",
               "login_hint": "Pick 'Login with Google' in the window that opens, then close it.",
               "get": "https://github.com/google-gemini/gemini-cli"},
}


def _exe(pid: str) -> str | None:
    return shutil.which(CATALOG[pid]["cmd"])


def _enabled() -> Dict[str, bool]:
    m = db.get_all_settings().get("cli_providers") or {}
    return m if isinstance(m, dict) else {}


def provider_list() -> List[Dict[str, Any]]:
    on = _enabled()
    return [{"id": pid, "name": c["name"], "installed": bool(_exe(pid)),
             "signed_in": any(p.exists() for p in c["signed_in"]), "enabled": bool(on.get(pid)),
             "login_hint": c["login_hint"], "get_url": c["get"]} for pid, c in CATALOG.items()]


def set_enabled(pid: str, on: bool) -> None:
    if pid not in CATALOG:
        raise ValueError("Unknown tool")
    m = _enabled()
    m[pid] = bool(on)
    db.set_setting("cli_providers", m)


def discover() -> List[Dict[str, Any]]:
    out = []
    for p in provider_list():
        if p["enabled"] and p["installed"]:
            for mid in CATALOG[p["id"]]["models"]:
                out.append({"id": f"cli::{p['id']}::{mid}", "name": f"{p['name']} · {mid}", "provider": "cli",
                            "providerLabel": "Your subscription", "sizeLabel": "Plan", "ready": True})
    return out


def open_login(pid: str) -> None:
    """Opens a terminal window running the tool's own sign-in. Balsada never sees the login."""
    if pid not in CATALOG:
        raise ValueError("Unknown tool")
    if not _exe(pid):
        raise ValueError(f"{CATALOG[pid]['name']} isn't installed.")
    cmd = CATALOG[pid]["login"]
    if sys.platform == "win32":
        subprocess.Popen(["cmd", "/c", "start", "Sign in", "cmd", "/k", cmd], cwd=str(HOME))
    elif sys.platform == "darwin":
        subprocess.Popen(["osascript", "-e", f'tell app "Terminal" to do script "{cmd}"'])
    else:
        subprocess.Popen(["x-terminal-emulator", "-e", cmd])


def _transcript(messages: List[Dict[str, str]]) -> str:
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    turns = [m for m in messages if m["role"] in ("user", "assistant")]
    lines = []
    if system:
        lines.append(f"<instructions>\n{system}\n</instructions>\n")
    if len(turns) > 1:
        lines.append("<conversation_so_far>")
        for m in turns[:-1]:
            lines.append(f"{'User' if m['role'] == 'user' else 'You'}: {m['content']}")
        lines.append("</conversation_so_far>\n")
    if turns:
        lines.append(turns[-1]["content"])
    return "\n".join(lines)


async def stream_chat(model_id: str, messages: List[Dict[str, str]]) -> AsyncGenerator[str, None]:
    _, pid, mname = model_id.split("::", 2)
    exe = _exe(pid) if pid in CATALOG else None
    if not exe:
        yield f"[{CATALOG.get(pid, {}).get('name', pid)} isn't installed on this computer.]"
        return
    SANDBOX.mkdir(parents=True, exist_ok=True)
    prompt = _transcript(messages)
    persona_note = "You are the companion described in the <instructions> block. Reply only as that companion."
    if pid == "claude":
        args = [exe, "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
                "--tools", "", "--no-session-persistence", "--system-prompt", persona_note]
    elif pid == "codex":
        args = [exe, "exec", "--json", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-"]
    else:
        args = [exe, "-p", persona_note, "--approval-mode", "plan"]
    if mname and mname != "default":
        if pid == "codex":
            args.insert(-1, "-m")
            args.insert(-1, mname)
        else:
            args += ["--model", mname]
    env = {**os.environ, "NO_COLOR": "1"}
    try:
        proc = await asyncio.create_subprocess_exec(*args, cwd=str(SANDBOX), env=env, stdin=asyncio.subprocess.PIPE,
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError as exc:
        yield f"[Couldn't start {CATALOG[pid]['name']}: {exc}]"
        return
    assert proc.stdin and proc.stdout and proc.stderr
    proc.stdin.write(prompt.encode("utf-8"))
    await proc.stdin.drain()
    proc.stdin.close()

    said = False
    codex_err = False
    if pid == "gemini":
        while chunk := await proc.stdout.read(256):
            said = True
            yield chunk.decode("utf-8", errors="replace")
    else:
        async for raw in proc.stdout:
            try:
                ev = json.loads(raw.decode("utf-8", errors="replace"))
            except ValueError:
                continue
            text = ""
            if pid == "claude":
                if ev.get("type") == "stream_event":
                    d = (ev.get("event") or {}).get("delta") or {}
                    if d.get("type") == "text_delta":
                        text = d.get("text", "")
                elif ev.get("type") == "result" and ev.get("is_error"):
                    text = f"\n[{ev.get('result') or 'Claude Code reported an error'}]"
            else:  # codex: one finished message per item
                item = ev.get("item") or {}
                if ev.get("type") == "item.completed" and item.get("type") in ("agent_message", "assistant_message"):
                    text = item.get("text", "")
                elif ev.get("type") in ("error", "turn.failed") and not codex_err:
                    msg = (ev.get("error") or {}).get("message") or ev.get("message") or "Codex reported an error"
                    try:  # sometimes the raw API error as JSON
                        msg = json.loads(msg).get("error", {}).get("message", msg)
                    except (ValueError, AttributeError):
                        pass
                    codex_err = True
                    text = f"\n[Codex: {msg}]"
            if text:
                said = True
                yield text
    err = (await proc.stderr.read()).decode("utf-8", errors="replace").strip()
    await proc.wait()
    if not said:
        hint = " Sign in from Settings > Models & providers." if "login" in err.lower() or "auth" in err.lower() else ""
        yield f"[{CATALOG[pid]['name']} gave no answer.{hint} {err[-300:]}]"
