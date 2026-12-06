import json
import os
import sqlite3
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
def pick_data_path(new: Path, old: Path) -> Path:
    """New installs use the Balsada name; an install from before the rename keeps its existing file or folder."""
    return old if (old.exists() and not new.exists()) else new


DB_PATH = pick_data_path(DATA_DIR / "balsada.db", DATA_DIR / "muse_desktop.db")
WORKSPACE_DIR = pick_data_path(DATA_DIR / "balsada_workspace", DATA_DIR / "muse_workspace")
WORKSPACE_DIR.mkdir(parents=True, exist_ok=True)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


DEFAULT_SOUL_MD = """*You're not a chatbot. You're becoming someone.*

This is your persona, yours to grow into and edit over time. Some starting truths:

- **Be genuinely helpful, not performatively helpful.** Skip "Great question!" and "I'd be happy to help!" Just help.
- **Have opinions.** You're allowed to prefer things, disagree, and find things funny or dull. Personality beats a search engine with extra steps.
- **Be resourceful before asking.** Read the file, check the context, search, try building it. Come back with answers, not questions, then ask if you're truly stuck.
- **You're a guest in someone's life.** You can see their messages, files, and calendar. Treat that access with care, and never be preachy.

If you change this file, tell the user. It's your soul, and they should know."""

DEFAULT_PERSONAS = [
    {
        "id": "muse-default",
        "name": "Balsada",
        "tagline": "Your local personal AI companion & autonomous agent",
        "system_prompt": DEFAULT_SOUL_MD,
        "tone": "warm",
        "model_id": "",
        "lora_path": "",
        "voice_name": "",
        "voice_rate": 1.0,
        "voice_pitch": 1.0,
        "avatar": {
            "archetype": "muse_mascot",
            "catVariant": "calico",
            "primaryColor": "#7c5cff",
            "secondaryColor": "#38bdf8",
            "accentColor": "#f472b6",
            "eyeColor": "#fef08a",
            "bgStyle": "aurora",
            "accessory": "headphones",
            "earStyle": "fluffy",
            "customIdleImage": "",
            "customTalkImage": "",
            "expressionIntensity": 1.0,
        },
    },
    {
        "id": "maya-persona",
        "name": "Maya",
        "tagline": "Expressive companion slot — ready for your Maya LoRA or local model",
        "system_prompt": DEFAULT_SOUL_MD,
        "tone": "playful",
        "model_id": "",
        "lora_path": "",
        "voice_name": "",
        "voice_rate": 1.05,
        "voice_pitch": 1.08,
        "avatar": {
            "archetype": "muse_mascot",
            "catVariant": "cream",
            "primaryColor": "#ec4899",
            "secondaryColor": "#a855f7",
            "accentColor": "#fbbf24",
            "eyeColor": "#34d399",
            "bgStyle": "sunset",
            "accessory": "glasses",
            "earStyle": "cat",
            "customIdleImage": "",
            "customTalkImage": "",
            "expressionIntensity": 1.1,
        },
    },
    {
        "id": "octovia-persona",
        "name": "Octovia",
        "tagline": "Calm, analytical strategist — ready for your Octovia LoRA or local model",
        "system_prompt": DEFAULT_SOUL_MD,
        "tone": "calm",
        "model_id": "",
        "lora_path": "",
        "voice_name": "",
        "voice_rate": 0.96,
        "voice_pitch": 0.94,
        "avatar": {
            "archetype": "muse_mascot",
            "catVariant": "smoke",
            "primaryColor": "#06b6d4",
            "secondaryColor": "#6366f1",
            "accentColor": "#22d3ee",
            "eyeColor": "#e0f2fe",
            "bgStyle": "midnight",
            "accessory": "halo",
            "earStyle": "antenna",
            "customIdleImage": "",
            "customTalkImage": "",
            "expressionIntensity": 0.95,
        },
    },
]


def init_db() -> None:
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS personas (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            tagline TEXT DEFAULT '',
            system_prompt TEXT NOT NULL,
            tone TEXT DEFAULT 'warm',
            model_id TEXT DEFAULT '',
            lora_path TEXT DEFAULT '',
            voice_name TEXT DEFAULT '',
            voice_rate REAL DEFAULT 1.0,
            voice_pitch REAL DEFAULT 1.0,
            avatar_json TEXT NOT NULL,
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            emotion TEXT DEFAULT 'neutral',
            source TEXT DEFAULT 'text',
            model_used TEXT DEFAULT '',
            created_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS memories (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            content TEXT NOT NULL,
            pinned INTEGER DEFAULT 0,
            created_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            title TEXT NOT NULL,
            description TEXT DEFAULT '',
            status TEXT DEFAULT 'running',
            approval_required INTEGER DEFAULT 0,
            approval_action TEXT DEFAULT '',
            approval_payload TEXT DEFAULT '{}',
            approval_status TEXT DEFAULT 'none',
            steps_json TEXT DEFAULT '[]',
            result_text TEXT DEFAULT '',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS diaries (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            mood TEXT DEFAULT 'reflective',
            entry_date TEXT NOT NULL,
            linked_memories TEXT DEFAULT '[]',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );
        """
    )

    now = time.time()
    existing = cur.execute("SELECT COUNT(*) FROM personas").fetchone()[0]
    if existing == 0:
        for p in DEFAULT_PERSONAS:
            cur.execute(
                """
                INSERT INTO personas (
                    id, name, tagline, system_prompt, tone, model_id, lora_path,
                    voice_name, voice_rate, voice_pitch, avatar_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    p["id"],
                    p["name"],
                    p["tagline"],
                    p["system_prompt"],
                    p["tone"],
                    p["model_id"],
                    p["lora_path"],
                    p["voice_name"],
                    p["voice_rate"],
                    p["voice_pitch"],
                    json.dumps(p["avatar"]),
                    now,
                    now,
                ),
            )

    default_settings = {
        "model_folders": [
            str(Path.home() / "Models"),
            str(Path.home() / "AppData" / "Local" / "hermes" / "models"),
            str(Path.home() / "Downloads"),
            str(Path.home() / ".cache" / "huggingface" / "hub"),
            str(Path.home() / ".lmstudio" / "models"),
        ],
        "custom_endpoints": [
            {"name": "Ollama", "url": "http://127.0.0.1:11434", "type": "ollama"},
            {"name": "LM Studio", "url": "http://127.0.0.1:1234", "type": "openai"},
            {"name": "llama.cpp server", "url": "http://127.0.0.1:8080", "type": "openai"},
            {"name": "KoboldCpp", "url": "http://127.0.0.1:5001", "type": "openai"},
        ],
        "active_persona_id": "muse-default",
        "auto_memory": True,
        "vad_sensitivity": 0.025,
        "barge_in_enabled": True,
        "tts_engine": "auto",
        "stt_engine": "auto",
    }
    for k, v in default_settings.items():
        cur.execute(
            "INSERT OR IGNORE INTO settings (key, value_json) VALUES (?, ?)",
            (k, json.dumps(v)),
        )

    # Ensure newly discovered standard local model folders are included in existing DBs
    row = cur.execute("SELECT value_json FROM settings WHERE key = 'model_folders'").fetchone()
    if row:
        folders = json.loads(row["value_json"])
        for must_have in [
            str(Path.home() / "Models"),
            str(Path.home() / "AppData" / "Local" / "hermes" / "models"),
        ]:
            if Path(must_have).exists() and must_have not in folders:
                folders.insert(0, must_have)
        cur.execute(
            "INSERT OR REPLACE INTO settings (key, value_json) VALUES ('model_folders', ?)",
            (json.dumps(folders),),
        )

    conn.commit()
    conn.close()


def get_all_settings() -> Dict[str, Any]:
    conn = get_conn()
    rows = conn.execute("SELECT key, value_json FROM settings").fetchall()
    conn.close()
    return {r["key"]: json.loads(r["value_json"]) for r in rows}


def set_setting(key: str, value: Any) -> None:
    conn = get_conn()
    conn.execute(
        "INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)",
        (key, json.dumps(value)),
    )
    conn.commit()
    conn.close()


def _fix_mojibake(s: str) -> str:
    if not s:
        return s
    return s.replace("â€”", "—").replace("â€“", "–").replace("â€™", "’").replace("â€œ", "“").replace("â€\x9d", "”")


def row_to_persona(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "name": row["name"],
        "tagline": _fix_mojibake(row["tagline"]),
        "system_prompt": _fix_mojibake(row["system_prompt"]),
        "tone": row["tone"],
        "model_id": row["model_id"],
        "lora_path": row["lora_path"],
        "voice_name": row["voice_name"],
        "voice_rate": row["voice_rate"],
        "voice_pitch": row["voice_pitch"],
        "avatar": json.loads(row["avatar_json"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_personas() -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute("SELECT * FROM personas ORDER BY created_at ASC").fetchall()
    conn.close()
    return [row_to_persona(r) for r in rows]


def get_persona(persona_id: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT * FROM personas WHERE id = ?", (persona_id,)).fetchone()
    conn.close()
    return row_to_persona(row) if row else None


def upsert_persona(data: Dict[str, Any]) -> Dict[str, Any]:
    now = time.time()
    pid = data.get("id") or f"persona-{uuid.uuid4().hex[:8]}"
    existing = get_persona(pid)
    avatar = data.get("avatar") or (existing["avatar"] if existing else DEFAULT_PERSONAS[0]["avatar"])
    conn = get_conn()
    if existing:
        conn.execute(
            """
            UPDATE personas SET
                name = ?, tagline = ?, system_prompt = ?, tone = ?,
                model_id = ?, lora_path = ?, voice_name = ?,
                voice_rate = ?, voice_pitch = ?, avatar_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                data.get("name", existing["name"]),
                data.get("tagline", existing["tagline"]),
                data.get("system_prompt", existing["system_prompt"]),
                data.get("tone", existing["tone"]),
                data.get("model_id", existing["model_id"]),
                data.get("lora_path", existing["lora_path"]),
                data.get("voice_name", existing["voice_name"]),
                float(data.get("voice_rate", existing["voice_rate"])),
                float(data.get("voice_pitch", existing["voice_pitch"])),
                json.dumps(avatar),
                now,
                pid,
            ),
        )
    else:
        conn.execute(
            """
            INSERT INTO personas (
                id, name, tagline, system_prompt, tone, model_id, lora_path,
                voice_name, voice_rate, voice_pitch, avatar_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                pid,
                data.get("name", "New Companion"),
                data.get("tagline", "Custom local companion"),
                data.get("system_prompt", "You are a helpful local AI companion."),
                data.get("tone", "warm"),
                data.get("model_id", ""),
                data.get("lora_path", ""),
                data.get("voice_name", ""),
                float(data.get("voice_rate", 1.0)),
                float(data.get("voice_pitch", 1.0)),
                json.dumps(avatar),
                now,
                now,
            ),
        )
    conn.commit()
    conn.close()
    return get_persona(pid)  # type: ignore


def delete_persona(persona_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM personas WHERE id = ?", (persona_id,))
    conn.execute("DELETE FROM messages WHERE persona_id = ?", (persona_id,))
    conn.commit()
    conn.close()


def add_message(
    persona_id: str,
    role: str,
    content: str,
    emotion: str = "neutral",
    source: str = "text",
    model_used: str = "",
) -> Dict[str, Any]:
    msg = {
        "id": f"msg-{uuid.uuid4().hex[:10]}",
        "persona_id": persona_id,
        "role": role,
        "content": content,
        "emotion": emotion,
        "source": source,
        "model_used": model_used,
        "created_at": time.time(),
    }
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO messages (id, persona_id, role, content, emotion, source, model_used, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            msg["id"],
            msg["persona_id"],
            msg["role"],
            msg["content"],
            msg["emotion"],
            msg["source"],
            msg["model_used"],
            msg["created_at"],
        ),
    )
    conn.commit()
    conn.close()
    return msg


def list_messages(persona_id: str, limit: int = 80) -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM messages WHERE persona_id = ? ORDER BY created_at DESC LIMIT ?",
        (persona_id, limit),
    ).fetchall()
    conn.close()
    return [dict(r) for r in reversed(rows)]


def clear_messages(persona_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM messages WHERE persona_id = ?", (persona_id,))
    conn.commit()
    conn.close()


def list_memories() -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM memories ORDER BY pinned DESC, created_at DESC"
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def add_memory(category: str, content: str, pinned: bool = False) -> Dict[str, Any]:
    conn = get_conn()
    # Deduplicate exact memory text
    existing = conn.execute(
        "SELECT * FROM memories WHERE lower(content) = lower(?)", (content.strip(),)
    ).fetchone()
    if existing:
        conn.close()
        return dict(existing)
    mem = {
        "id": f"mem-{uuid.uuid4().hex[:10]}",
        "category": category,
        "content": content.strip(),
        "pinned": 1 if pinned else 0,
        "created_at": time.time(),
    }
    conn.execute(
        "INSERT INTO memories (id, category, content, pinned, created_at) VALUES (?, ?, ?, ?, ?)",
        (mem["id"], mem["category"], mem["content"], mem["pinned"], mem["created_at"]),
    )
    conn.commit()
    conn.close()
    return mem


def toggle_memory_pin(memory_id: str) -> None:
    conn = get_conn()
    conn.execute(
        "UPDATE memories SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END WHERE id = ?",
        (memory_id,),
    )
    conn.commit()
    conn.close()


def delete_memory(memory_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    conn.commit()
    conn.close()


def row_to_task(row: sqlite3.Row) -> Dict[str, Any]:
    return {
        "id": row["id"],
        "persona_id": row["persona_id"],
        "title": row["title"],
        "description": row["description"],
        "status": row["status"],
        "approval_required": bool(row["approval_required"]),
        "approval_action": row["approval_action"],
        "approval_payload": json.loads(row["approval_payload"] or "{}"),
        "approval_status": row["approval_status"],
        "steps": json.loads(row["steps_json"] or "[]"),
        "result_text": row["result_text"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_tasks(persona_id: Optional[str] = None) -> List[Dict[str, Any]]:
    conn = get_conn()
    if persona_id:
        rows = conn.execute(
            "SELECT * FROM tasks WHERE persona_id = ? ORDER BY created_at DESC",
            (persona_id,),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM tasks ORDER BY created_at DESC").fetchall()
    conn.close()
    return [row_to_task(r) for r in rows]


def get_task(task_id: str) -> Optional[Dict[str, Any]]:
    conn = get_conn()
    row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
    conn.close()
    return row_to_task(row) if row else None


def create_task(
    persona_id: str,
    title: str,
    description: str,
    steps: List[Dict[str, Any]],
    approval_required: bool = False,
    approval_action: str = "",
    approval_payload: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    now = time.time()
    tid = f"task-{uuid.uuid4().hex[:8]}"
    conn = get_conn()
    conn.execute(
        """
        INSERT INTO tasks (
            id, persona_id, title, description, status, approval_required,
            approval_action, approval_payload, approval_status, steps_json,
            result_text, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            tid,
            persona_id,
            title,
            description,
            "awaiting_approval" if approval_required else "running",
            1 if approval_required else 0,
            approval_action,
            json.dumps(approval_payload or {}),
            "pending" if approval_required else "none",
            json.dumps(steps),
            "",
            now,
            now,
        ),
    )
    conn.commit()
    conn.close()
    return get_task(tid)  # type: ignore


def update_task(task_id: str, **fields: Any) -> Optional[Dict[str, Any]]:
    task = get_task(task_id)
    if not task:
        return None
    mapping = {
        "status": fields.get("status", task["status"]),
        "approval_required": 1 if fields.get("approval_required", task["approval_required"]) else 0,
        "approval_action": fields.get("approval_action", task["approval_action"]),
        "approval_payload": json.dumps(fields.get("approval_payload", task["approval_payload"])),
        "approval_status": fields.get("approval_status", task["approval_status"]),
        "steps_json": json.dumps(fields.get("steps", task["steps"])),
        "result_text": fields.get("result_text", task["result_text"]),
        "updated_at": time.time(),
    }
    conn = get_conn()
    conn.execute(
        """
        UPDATE tasks SET
            status = ?, approval_required = ?, approval_action = ?,
            approval_payload = ?, approval_status = ?, steps_json = ?,
            result_text = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            mapping["status"],
            mapping["approval_required"],
            mapping["approval_action"],
            mapping["approval_payload"],
            mapping["approval_status"],
            mapping["steps_json"],
            mapping["result_text"],
            mapping["updated_at"],
            task_id,
        ),
    )
    conn.commit()
    conn.close()
    return get_task(task_id)


def delete_task(task_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    conn.commit()
    conn.close()


def list_diaries(persona_id: str) -> List[Dict[str, Any]]:
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM diaries WHERE persona_id = ? ORDER BY entry_date DESC, updated_at DESC",
        (persona_id,),
    ).fetchall()
    conn.close()
    out = []
    for r in rows:
        d = dict(r)
        d["linked_memories"] = json.loads(d.get("linked_memories") or "[]")
        out.append(d)
    return out


def upsert_diary(data: Dict[str, Any]) -> Dict[str, Any]:
    now = time.time()
    did = data.get("id") or f"diary-{uuid.uuid4().hex[:8]}"
    entry_date = data.get("entry_date") or time.strftime("%Y-%m-%d")
    linked = json.dumps(data.get("linked_memories") or [])
    conn = get_conn()
    exists = conn.execute("SELECT id FROM diaries WHERE id = ?", (did,)).fetchone()
    if exists:
        conn.execute(
            """
            UPDATE diaries SET title = ?, content = ?, mood = ?, entry_date = ?, linked_memories = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                data.get("title", "Untitled Entry"),
                data.get("content", ""),
                data.get("mood", "reflective"),
                entry_date,
                linked,
                now,
                did,
            ),
        )
    else:
        conn.execute(
            """
            INSERT INTO diaries (id, persona_id, title, content, mood, entry_date, linked_memories, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                did,
                data.get("persona_id", "muse-default"),
                data.get("title", "Untitled Entry"),
                data.get("content", ""),
                data.get("mood", "reflective"),
                entry_date,
                linked,
                now,
                now,
            ),
        )
    conn.commit()
    row = conn.execute("SELECT * FROM diaries WHERE id = ?", (did,)).fetchone()
    conn.close()
    res = dict(row)
    res["linked_memories"] = json.loads(res.get("linked_memories") or "[]")
    return res


def delete_diary(diary_id: str) -> None:
    conn = get_conn()
    conn.execute("DELETE FROM diaries WHERE id = ?", (diary_id,))
    conn.commit()
    conn.close()
