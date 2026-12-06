import json
import math
import re
import sqlite3
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from db import DB_PATH

STOPWORDS = {
    "the", "a", "an", "is", "are", "was", "were", "be", "been", "to", "of", "in",
    "on", "at", "for", "with", "that", "this", "it", "i", "you", "my", "your",
    "me", "we", "they", "and", "or", "but", "about", "from", "have", "has", "had",
    "do", "does", "did", "can", "could", "would", "should", "just", "so", "if",
}


def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    c.row_factory = sqlite3.Row
    return c


def init_cognitive_memory() -> None:
    c = _conn()
    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS cog_memories (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            layer TEXT NOT NULL DEFAULT 'episodic',
            content TEXT NOT NULL,
            emotion TEXT DEFAULT 'neutral',
            salience REAL DEFAULT 0.6,
            strength REAL DEFAULT 0.75,
            decay_rate REAL DEFAULT 0.04,
            recall_count INTEGER DEFAULT 0,
            pinned INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            due_hint TEXT DEFAULT '',
            version_history TEXT DEFAULT '[]',
            consolidated_from TEXT DEFAULT '[]',
            created_at REAL NOT NULL,
            last_recalled_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS dream_logs (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            summary TEXT NOT NULL,
            merged_count INTEGER DEFAULT 0,
            consolidated_count INTEGER DEFAULT 0,
            faded_count INTEGER DEFAULT 0,
            created_at REAL NOT NULL
        );
        """
    )
    # Migrate any legacy memories from old `memories` table once. A marker records that it ran:
    # checking "is cog_memories empty?" alone re-imported every legacy memory whenever the user
    # deleted their last one, so deleted memories kept coming back.
    c.execute("CREATE TABLE IF NOT EXISTS cog_meta (key TEXT PRIMARY KEY, value TEXT)")
    migrated = c.execute("SELECT value FROM cog_meta WHERE key = 'legacy_migrated'").fetchone()
    legacy_count = c.execute("SELECT COUNT(*) FROM cog_memories").fetchone()[0]
    if not migrated:
        c.execute("INSERT OR REPLACE INTO cog_meta (key, value) VALUES ('legacy_migrated', '1')")
        c.commit()
    if not migrated and legacy_count == 0:
        try:
            old_rows = c.execute("SELECT * FROM memories").fetchall()
            now = time.time()
            for r in old_rows:
                layer = "semantic" if r["category"] in ("profile", "preference") else "episodic"
                c.execute(
                    """
                    INSERT OR IGNORE INTO cog_memories (
                        id, persona_id, layer, content, emotion, salience, strength,
                        decay_rate, recall_count, pinned, status, due_hint,
                        version_history, consolidated_from, created_at, last_recalled_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["id"],
                        "muse-default",
                        layer,
                        r["content"],
                        "neutral",
                        0.75 if r["pinned"] else 0.6,
                        0.9 if r["pinned"] else 0.75,
                        0.02 if r["pinned"] else 0.04,
                        1,
                        r["pinned"],
                        "active",
                        "",
                        "[]",
                        "[]",
                        r["created_at"],
                        now,
                        now,
                    ),
                )
        except Exception:
            pass
    c.commit()
    c.close()


def _tokenize(text: str) -> set:
    words = re.findall(r"[a-z0-9']+", (text or "").lower())
    return {w for w in words if len(w) > 2 and w not in STOPWORDS}


def _jaccard(a: str, b: str) -> float:
    ta, tb = _tokenize(a), _tokenize(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / max(1, len(ta | tb))


def _effective_strength(row: Dict[str, Any], now: Optional[float] = None) -> float:
    if row.get("pinned"):
        return 1.0
    t = now or time.time()
    days = max(0.0, (t - float(row.get("last_recalled_at") or row.get("created_at") or t)) / 86400.0)
    base = float(row.get("strength", 0.7))
    rate = float(row.get("decay_rate", 0.04))
    # High-salience / semantic memories decay slower (emotional modulation)
    salience = float(row.get("salience", 0.6))
    eff_rate = rate * max(0.25, 1.15 - salience * 0.7)
    return round(max(0.05, min(1.0, base * math.exp(-eff_rate * days))), 3)


def _row_to_dict(r: sqlite3.Row) -> Dict[str, Any]:
    d = dict(r)
    d["version_history"] = json.loads(d.get("version_history") or "[]")
    d["consolidated_from"] = json.loads(d.get("consolidated_from") or "[]")
    d["effective_strength"] = _effective_strength(d)
    return d


def score_salience_and_emotion(text: str) -> Tuple[float, str, str]:
    """
    Cognitive Encoding & Emotional Modulation:
    Scores importance (0.3..0.95), emotion, and default layer (episodic/semantic/prospective).
    """
    low = (text or "").lower()
    if any(k in low for k in ("remind me", "next time", "don't forget", "tomorrow", "follow up", "later we should", "bring up")):
        return 0.85, "curious", "prospective"
    if any(k in low for k in ("my name is", "call me", "i always", "i never", "i prefer", "i hate", "i love", "my favorite")):
        return 0.88, "warm", "semantic"
    if any(k in low for k in ("goal", "working on", "building", "decided", "switched to", "important", "deadline")):
        return 0.82, "focused", "episodic"
    if any(k in low for k in ("stressed", "worried", "excited", "proud", "frustrated", "happy", "sad")):
        return 0.80, "empathetic", "episodic"
    return 0.62, "reflective", "episodic"


def encode_memory(
    persona_id: str,
    content: str,
    layer: Optional[str] = None,
    salience: Optional[float] = None,
    emotion: Optional[str] = None,
    pinned: bool = False,
    due_hint: str = "",
) -> Dict[str, Any]:
    """
    Encodes a new memory OR reconsolidates an existing closely-overlapping memory
    (preserving prior text in version_history — Counterparts reconsolidation!).
    """
    init_cognitive_memory()
    clean = (content or "").strip()
    if not clean:
        raise ValueError("Empty memory content")

    auto_sal, auto_emo, auto_layer = score_salience_and_emotion(clean)
    final_layer = layer or auto_layer
    final_sal = float(salience if salience is not None else auto_sal)
    final_emo = emotion or auto_emo
    now = time.time()

    c = _conn()
    # Check for interference / reconsolidation candidate among active memories
    existing = c.execute(
        "SELECT * FROM cog_memories WHERE persona_id = ? AND status = 'active'",
        (persona_id,),
    ).fetchall()

    best_match = None
    best_sim = 0.0
    for row in existing:
        sim = _jaccard(clean, row["content"])
        if sim > best_sim:
            best_sim = sim
            best_match = row

    if best_match is not None and best_sim >= 0.62:
        # Reconsolidate existing memory instead of creating a conflicting duplicate
        hist = json.loads(best_match["version_history"] or "[]")
        if best_match["content"].lower() != clean.lower():
            hist.append({"previous": best_match["content"], "changed_at": now})
        new_strength = min(1.0, float(best_match["strength"]) + 0.12)
        new_sal = max(float(best_match["salience"]), final_sal)
        c.execute(
            """
            UPDATE cog_memories SET
                content = ?, salience = ?, strength = ?, emotion = ?,
                recall_count = recall_count + 1, version_history = ?,
                last_recalled_at = ?, updated_at = ?
            WHERE id = ?
            """,
            (clean, new_sal, new_strength, final_emo, json.dumps(hist[-8:]), now, now, best_match["id"]),
        )
        c.commit()
        updated = c.execute("SELECT * FROM cog_memories WHERE id = ?", (best_match["id"],)).fetchone()
        c.close()
        return _row_to_dict(updated)

    mid = f"cmem-{uuid.uuid4().hex[:8]}"
    decay = 0.01 if final_layer in ("semantic", "schema", "procedural") else 0.045
    emb_json = json.dumps(compute_local_embedding(clean))
    c.execute(
        """
        INSERT INTO cog_memories (
            id, persona_id, layer, content, emotion, salience, strength,
            decay_rate, recall_count, pinned, status, due_hint,
            version_history, consolidated_from, embedding, created_at, last_recalled_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            mid,
            persona_id,
            final_layer,
            clean,
            final_emo,
            final_sal,
            min(1.0, 0.55 + final_sal * 0.4),
            decay,
            0,
            1 if pinned else 0,
            "active",
            due_hint,
            "[]",
            "[]",
            emb_json,
            now,
            now,
            now,
        ),
    )
    c.commit()
    row = c.execute("SELECT * FROM cog_memories WHERE id = ?", (mid,)).fetchone()
    c.close()
    return _row_to_dict(row)


def reconsolidate_memory(memory_id: str, new_content: str, layer: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """
    Explicitly rewrites a memory with new context while keeping its prior wording in version_history.
    """
    init_cognitive_memory()
    c = _conn()
    row = c.execute("SELECT * FROM cog_memories WHERE id = ?", (memory_id,)).fetchone()
    if not row:
        c.close()
        return None
    now = time.time()
    hist = json.loads(row["version_history"] or "[]")
    if row["content"].strip() != new_content.strip():
        hist.append({"previous": row["content"], "changed_at": now})
    c.execute(
        """
        UPDATE cog_memories SET
            content = ?, layer = ?, strength = ?, recall_count = recall_count + 1,
            version_history = ?, status = 'active', last_recalled_at = ?, updated_at = ?
        WHERE id = ?
        """,
        (
            new_content.strip(),
            layer or row["layer"],
            min(1.0, float(row["strength"]) + 0.15),
            json.dumps(hist[-10:]),
            now,
            now,
            memory_id,
        ),
    )
    c.commit()
    updated = c.execute("SELECT * FROM cog_memories WHERE id = ?", (memory_id,)).fetchone()
    c.close()
    return _row_to_dict(updated)


def list_cognitive_memories(persona_id: str, include_faded: bool = True) -> List[Dict[str, Any]]:
    init_cognitive_memory()
    c = _conn()
    if include_faded:
        rows = c.execute(
            "SELECT * FROM cog_memories WHERE persona_id = ? ORDER BY pinned DESC, updated_at DESC",
            (persona_id,),
        ).fetchall()
    else:
        rows = c.execute(
            "SELECT * FROM cog_memories WHERE persona_id = ? AND status = 'active' ORDER BY pinned DESC, updated_at DESC",
            (persona_id,),
        ).fetchall()
    c.close()
    return [_row_to_dict(r) for r in rows]


def retrieve_for_context(persona_id: str, query: str, limit: int = 12) -> List[Dict[str, Any]]:
    """
    Associative Cognitive Retrieval + Retrieval-Induced Strengthening:
    Scores active memories by relevance to `query`, effective strength (after decay),
    salience, and prospective priority. Boosts recalled memories!
    """
    init_cognitive_memory()
    all_active = list_cognitive_memories(persona_id, include_faded=False)
    if not all_active:
        return []

    now = time.time()
    scored: List[Tuple[float, Dict[str, Any]]] = []
    for m in all_active:
        sim = _jaccard(query, m["content"])
        eff = m["effective_strength"]
        sal = float(m["salience"])
        prospective_boost = 0.45 if m["layer"] == "prospective" else 0.0
        pin_boost = 0.35 if m["pinned"] else 0.0
        schema_boost = 0.2 if m["layer"] in ("semantic", "schema") else 0.0
        score = sim * 1.4 + eff * 0.45 + sal * 0.3 + prospective_boost + pin_boost + schema_boost
        scored.append((score, m))

    scored.sort(key=lambda x: x[0], reverse=True)
    chosen = [m for _, m in scored[:limit]]

    # Retrieval-induced strengthening (spacing effect)
    c = _conn()
    for m in chosen:
        new_str = min(1.0, float(m["strength"]) + 0.05)
        c.execute(
            "UPDATE cog_memories SET recall_count = recall_count + 1, strength = ?, last_recalled_at = ? WHERE id = ?",
            (new_str, now, m["id"]),
        )
    c.commit()
    c.close()
    return chosen


def run_dream_consolidation(persona_id: str) -> Dict[str, Any]:
    """
    Counterparts 'Nightly Dream' Consolidation:
    1. Forgetting & Decay: archives unpinned low-strength memories to 'faded'
    2. Interference Resolution: merges overlapping active memories & preserves version history
    3. Episodic -> Semantic Gist Extraction: distills clusters of episodic memories into a durable schema/semantic node
    """
    init_cognitive_memory()
    c = _conn()
    rows = [
        _row_to_dict(r)
        for r in c.execute(
            "SELECT * FROM cog_memories WHERE persona_id = ? AND status = 'active' ORDER BY created_at ASC",
            (persona_id,),
        ).fetchall()
    ]
    now = time.time()
    faded_count = 0
    merged_count = 0
    consolidated_count = 0

    # 1. Decay & Forgetting
    survivors: List[Dict[str, Any]] = []
    for m in rows:
        if not m["pinned"] and m["layer"] == "episodic" and m["effective_strength"] < 0.22:
            c.execute("UPDATE cog_memories SET status = 'faded', updated_at = ? WHERE id = ?", (now, m["id"]))
            faded_count += 1
        else:
            survivors.append(m)

    # 2. Interference / Duplicate Reconsolidation
    consumed = set()
    for i in range(len(survivors)):
        if survivors[i]["id"] in consumed:
            continue
        for j in range(i + 1, len(survivors)):
            if survivors[j]["id"] in consumed:
                continue
            if _jaccard(survivors[i]["content"], survivors[j]["content"]) >= 0.52:
                keeper = survivors[j]  # newer wording wins
                older = survivors[i]
                hist = list(keeper["version_history"])
                hist.append({"previous": older["content"], "changed_at": now})
                c.execute(
                    "UPDATE cog_memories SET version_history = ?, strength = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(hist[-10:]), min(1.0, float(keeper["strength"]) + 0.14), now, keeper["id"]),
                )
                c.execute("UPDATE cog_memories SET status = 'consolidated', updated_at = ? WHERE id = ?", (now, older["id"]))
                consumed.add(older["id"])
                merged_count += 1
                break

    # 3. Episodic -> Semantic Gist Consolidation (if >= 4 active episodic notes exist)
    episodics = [m for m in survivors if m["id"] not in consumed and m["layer"] == "episodic" and not m["pinned"]]
    if len(episodics) >= 4:
        batch = episodics[:4]
        gist = "Consolidated reflection: " + " · ".join(m["content"].rstrip(".") for m in batch)
        cid = f"cmem-{uuid.uuid4().hex[:8]}"
        c.execute(
            """
            INSERT INTO cog_memories (
                id, persona_id, layer, content, emotion, salience, strength,
                decay_rate, recall_count, pinned, status, due_hint,
                version_history, consolidated_from, created_at, last_recalled_at, updated_at
            ) VALUES (?, ?, 'schema', ?, 'reflective', 0.85, 0.9, 0.015, 1, 0, 'active', '', '[]', ?, ?, ?, ?)
            """,
            (cid, persona_id, gist, json.dumps([m["id"] for m in batch]), now, now, now),
        )
        for m in batch:
            c.execute("UPDATE cog_memories SET status = 'consolidated', updated_at = ? WHERE id = ?", (now, m["id"]))
        consolidated_count = len(batch)

    summary = (
        f"Dream complete: merged {merged_count} overlapping memories, "
        f"consolidated {consolidated_count} episodes into schema, faded {faded_count} stale traces."
    )
    c.execute(
        """
        INSERT INTO dream_logs (id, persona_id, summary, merged_count, consolidated_count, faded_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (f"dream-{uuid.uuid4().hex[:8]}", persona_id, summary, merged_count, consolidated_count, faded_count, now),
    )
    c.commit()
    c.close()
    return {
        "ok": True,
        "summary": summary,
        "merged_count": merged_count,
        "consolidated_count": consolidated_count,
        "faded_count": faded_count,
    }


def toggle_pin(memory_id: str) -> None:
    init_cognitive_memory()
    c = _conn()
    c.execute(
        "UPDATE cog_memories SET pinned = CASE WHEN pinned = 1 THEN 0 ELSE 1 END, updated_at = ? WHERE id = ?",
        (time.time(), memory_id),
    )
    c.commit()
    c.close()


def forget_memory(memory_id: str) -> None:
    init_cognitive_memory()
    c = _conn()
    c.execute("DELETE FROM cog_memories WHERE id = ?", (memory_id,))
    try:  # also drop a legacy copy with the same id, so it can't be imported again
        c.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
    except sqlite3.Error:
        pass
    c.commit()
    c.close()


def parse_and_apply_ai_memory_tools(persona_id: str, reply_text: str) -> List[Dict[str, Any]]:
    """
    Allows the local model to self-manage its own memory in its own words:
      [[REMEMBER: semantic | text...]]
      [[RECONSOLIDATE: cmem-1234abcd | updated text...]]
      [[FORGET: cmem-1234abcd]]
    """
    events: List[Dict[str, Any]] = []
    for m in re.finditer(r"\[\[REMEMBER:\s*([a-zA-Z]+)\s*\|\s*([^\]]+)\]\]", reply_text):
        layer = m.group(1).strip().lower()
        if layer not in ("episodic", "semantic", "prospective", "schema", "procedural"):
            layer = "episodic"
        mem = encode_memory(persona_id, m.group(2).strip(), layer=layer)
        events.append({"action": "remember", "memory": mem})

    for m in re.finditer(r"\[\[RECONSOLIDATE:\s*([a-zA-Z0-9_-]+)\s*\|\s*([^\]]+)\]\]", reply_text):
        updated = reconsolidate_memory(m.group(1).strip(), m.group(2).strip())
        if updated:
            events.append({"action": "reconsolidate", "memory": updated})

    for m in re.finditer(r"\[\[FORGET:\s*([a-zA-Z0-9_-]+)\]\]", reply_text):
        forget_memory(m.group(1).strip())
        events.append({"action": "forget", "id": m.group(1).strip()})

    return events


# ============================================================================
# Coherence 5-Layer Upgrades: Peer Cards, 3-Tier Scoping, Promotion & Telemetry
# ============================================================================

def init_coherence_layers() -> None:
    init_cognitive_memory()
    c = _conn()
    # Add scope & occurrences columns safely if missing
    cols = {r[1] for r in c.execute("PRAGMA table_info(cog_memories)").fetchall()}
    if "scope" not in cols:
        c.execute("ALTER TABLE cog_memories ADD COLUMN scope TEXT DEFAULT 'user'")
    if "occurrences" not in cols:
        c.execute("ALTER TABLE cog_memories ADD COLUMN occurrences INTEGER DEFAULT 1")

    c.executescript(
        """
        CREATE TABLE IF NOT EXISTS peer_cards (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            prefix TEXT NOT NULL,
            fact TEXT NOT NULL,
            source TEXT DEFAULT 'manual',
            created_at REAL NOT NULL,
            updated_at REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tool_metrics (
            id TEXT PRIMARY KEY,
            persona_id TEXT NOT NULL,
            tool_name TEXT NOT NULL,
            ok INTEGER NOT NULL,
            duration_ms REAL DEFAULT 0,
            created_at REAL NOT NULL
        );
        """
    )
    c.commit()
    c.close()


def list_peer_card(persona_id: str) -> List[Dict[str, Any]]:
    init_coherence_layers()
    c = _conn()
    rows = c.execute(
        "SELECT * FROM peer_cards WHERE persona_id = ? ORDER BY prefix ASC, updated_at DESC LIMIT 40",
        (persona_id,),
    ).fetchall()
    c.close()
    return [dict(r) for r in rows]


def add_peer_fact(persona_id: str, prefix: str, fact: str, source: str = "manual") -> Dict[str, Any]:
    init_coherence_layers()
    clean_prefix = (prefix or "FACT").strip().upper().rstrip(":")
    clean_fact = (fact or "").strip()
    now = time.time()
    c = _conn()
    existing = c.execute(
        "SELECT * FROM peer_cards WHERE persona_id = ? AND prefix = ? AND lower(fact) = lower(?)",
        (persona_id, clean_prefix, clean_fact),
    ).fetchone()
    if existing:
        c.close()
        return dict(existing)
    fid = f"peer-{uuid.uuid4().hex[:8]}"
    c.execute(
        """
        INSERT INTO peer_cards (id, persona_id, prefix, fact, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (fid, persona_id, clean_prefix, clean_fact, source, now, now),
    )
    c.commit()
    row = c.execute("SELECT * FROM peer_cards WHERE id = ?", (fid,)).fetchone()
    c.close()
    return dict(row)


def delete_peer_fact(fact_id: str) -> None:
    init_coherence_layers()
    c = _conn()
    c.execute("DELETE FROM peer_cards WHERE id = ?", (fact_id,))
    c.commit()
    c.close()


def record_tool_metric(persona_id: str, tool_name: str, ok: bool, duration_ms: float) -> None:
    init_coherence_layers()
    c = _conn()
    c.execute(
        "INSERT INTO tool_metrics (id, persona_id, tool_name, ok, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        (f"tm-{uuid.uuid4().hex[:8]}", persona_id, tool_name, 1 if ok else 0, round(duration_ms, 1), time.time()),
    )
    c.commit()
    c.close()


def get_performance_log(persona_id: str, days: int = 7) -> Dict[str, Any]:
    """
    Rolling 7-day structured performance log (Self-Improvement Loop):
    per-tool call count, success rate, average latency, plus dream/promotion stats.
    """
    init_coherence_layers()
    cutoff = time.time() - days * 86400
    c = _conn()
    rows = c.execute(
        """
        SELECT tool_name,
               COUNT(*) as calls,
               SUM(ok) as successes,
               AVG(duration_ms) as avg_ms
        FROM tool_metrics
        WHERE persona_id = ? AND created_at >= ?
        GROUP BY tool_name
        ORDER BY calls DESC
        """,
        (persona_id, cutoff),
    ).fetchall()
    dreams = c.execute(
        "SELECT summary, created_at FROM dream_logs WHERE persona_id = ? ORDER BY created_at DESC LIMIT 3",
        (persona_id,),
    ).fetchall()
    c.close()

    tools = []
    for r in rows:
        calls = int(r["calls"])
        succ = int(r["successes"] or 0)
        tools.append({
            "tool": r["tool_name"],
            "calls": calls,
            "success_rate": round((succ / calls) * 100, 1) if calls else 100.0,
            "avg_ms": round(float(r["avg_ms"] or 0), 1),
        })
    return {
        "window_days": days,
        "tools": tools,
        "recent_dreams": [dict(d) for d in dreams],
    }


def run_coherence_dream(persona_id: str) -> Dict[str, Any]:
    """
    Upgraded Dreaming Job combining Counterparts + Coherence Specialists:
    1. Decay & Forgetting + Duplicate Consolidation (Counterparts)
    2. 3x Occurrence Promotion: observations reinforced 3+ times promote to 'semantic' pattern
    3. Induction Specialist: promotes high-confidence stable preferences/profile facts into Peer Card
    """
    init_coherence_layers()
    base = run_dream_consolidation(persona_id)

    c = _conn()
    now = time.time()
    promoted_patterns = 0
    induced_peer_facts = 0

    active = [
        _row_to_dict(r)
        for r in c.execute(
            "SELECT * FROM cog_memories WHERE persona_id = ? AND status = 'active'",
            (persona_id,),
        ).fetchall()
    ]

    for m in active:
        occ = int(m.get("occurrences") or 1) + int(m.get("recall_count") or 0)
        # Promotion: 3+ reinforcements -> semantic pattern with confidence boost
        if m["layer"] == "episodic" and occ >= 3:
            c.execute(
                "UPDATE cog_memories SET layer = 'semantic', strength = ?, updated_at = ? WHERE id = ?",
                (min(1.0, float(m["strength"]) + 0.15), now, m["id"]),
            )
            promoted_patterns += 1

        # Induction Specialist: auto-populate Peer Card from strong semantic/pinned memories
        low = m["content"].lower()
        if (m["pinned"] or float(m["salience"]) >= 0.82) and m["layer"] in ("semantic", "schema"):
            prefix = None
            if any(k in low for k in ("my name is", "call me")):
                prefix = "NAME"
            elif any(k in low for k in ("prefer", "i love", "i like", "favorite")):
                prefix = "PREFERENCE"
            elif any(k in low for k in ("working on", "building", "project", "goal")):
                prefix = "PROJECT"
            elif any(k in low for k in ("always", "never", "do not", "don't")):
                prefix = "INSTRUCTION"
            if prefix:
                add_peer_fact(persona_id, prefix, m["content"], source="dream_induction")
                induced_peer_facts += 1

    c.commit()
    c.close()

    base["promoted_patterns"] = promoted_patterns
    base["induced_peer_facts"] = induced_peer_facts
    base["summary"] = (
        f"{base['summary']} Promoted {promoted_patterns} 3× patterns and induced {induced_peer_facts} Peer Card facts."
    )
    return base


# ============================================================================
# Local Vector Embeddings + Multi-Factor Relevance Model + Procedural Memory
# (LangChain + Medium Embeddings/Relevance + Working Memory Compression)
# ============================================================================

import hashlib


def compute_local_embedding(text: str, dims: int = 256) -> List[float]:
    """
    Zero-dependency 100% local 256-dim normalized semantic vector embedding
    combining word tokens, word bigrams, and character 3-grams via feature hashing.
    Enables fast, real cosine similarity in SQLite with zero external downloads.
    """
    vec = [0.0] * dims
    clean = re.sub(r"[^a-z0-9\s']", " ", (text or "").lower()).strip()
    if not clean:
        return vec
    words = [w for w in clean.split() if len(w) > 1 and w not in STOPWORDS]
    features: List[Tuple[str, float]] = []
    for w in words:
        features.append((f"w:{w}", 1.5))
        # Character 3-grams capture morphological similarity (e.g. hyena/hyenas, model/modeling)
        if len(w) >= 4:
            for i in range(len(w) - 2):
                features.append((f"c:{w[i:i+3]}", 0.55))
    for i in range(len(words) - 1):
        features.append((f"b:{words[i]}_{words[i+1]}", 1.2))

    for feat, weight in features:
        h = hashlib.md5(feat.encode("utf-8")).digest()
        idx = int.from_bytes(h[:2], "little") % dims
        sign = 1.0 if (h[2] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(x * x for x in vec))
    if norm > 1e-9:
        vec = [round(x / norm, 5) for x in vec]
    return vec


def cosine_similarity(v1: List[float], v2: List[float]) -> float:
    if not v1 or not v2 or len(v1) != len(v2):
        return 0.0
    dot = sum(a * b for a, b in zip(v1, v2))
    return max(0.0, min(1.0, dot))


def init_vector_and_procedural_layers() -> None:
    init_coherence_layers()
    c = _conn()
    cols = {r[1] for r in c.execute("PRAGMA table_info(cog_memories)").fetchall()}
    if "embedding" not in cols:
        c.execute("ALTER TABLE cog_memories ADD COLUMN embedding TEXT DEFAULT ''")
    # Backfill embeddings for any existing memories missing one
    rows = c.execute("SELECT id, content FROM cog_memories WHERE embedding IS NULL OR embedding = ''").fetchall()
    for r in rows:
        emb = compute_local_embedding(r["content"])
        c.execute("UPDATE cog_memories SET embedding = ? WHERE id = ?", (json.dumps(emb), r["id"]))
    c.commit()
    c.close()


def retrieve_with_relevance_model(persona_id: str, query: str, limit: int = 12) -> Dict[str, List[Dict[str, Any]]]:
    """
    Multi-Factor Relevance Model (Cosine Similarity + Recency Decay + Salience + Recall Frequency)
    plus separate Procedural Memory injection (LangChain CoALA triad: Episodic / Semantic / Procedural).
    """
    init_vector_and_procedural_layers()
    all_active = list_cognitive_memories(persona_id, include_faded=False)
    if not all_active:
        return {"memories": [], "procedural": []}

    q_vec = compute_local_embedding(query)
    now = time.time()

    procedural: List[Dict[str, Any]] = []
    scored: List[Tuple[float, Dict[str, Any]]] = []

    for m in all_active:
        if m.get("layer") == "procedural":
            procedural.append(m)
            continue

        emb_raw = m.get("embedding")
        if isinstance(emb_raw, str) and emb_raw:
            try:
                m_vec = json.loads(emb_raw)
            except Exception:
                m_vec = compute_local_embedding(m["content"])
        else:
            m_vec = compute_local_embedding(m["content"])

        cos_sim = cosine_similarity(q_vec, m_vec)
        lex_sim = _jaccard(query, m["content"])
        semantic_sim = max(cos_sim, lex_sim)

        recency = m["effective_strength"]
        salience = float(m.get("salience", 0.6))
        freq_boost = min(1.0, math.log1p(int(m.get("recall_count", 0))) / 3.0)
        prospective_boost = 0.45 if m.get("layer") == "prospective" else 0.0
        pin_boost = 0.30 if m.get("pinned") else 0.0

        relevance = (
            0.45 * semantic_sim
            + 0.25 * recency
            + 0.20 * salience
            + 0.10 * freq_boost
            + prospective_boost
            + pin_boost
        )
        m["relevance_score"] = round(relevance, 3)
        scored.append((relevance, m))

    scored.sort(key=lambda x: x[0], reverse=True)
    chosen = [m for _, m in scored[:limit]]

    # Retrieval-induced strengthening
    c = _conn()
    for m in chosen:
        new_str = min(1.0, float(m["strength"]) + 0.05)
        c.execute(
            "UPDATE cog_memories SET recall_count = recall_count + 1, strength = ?, last_recalled_at = ? WHERE id = ?",
            (new_str, now, m["id"]),
        )
    c.commit()
    c.close()

    return {"memories": chosen, "procedural": procedural[:10]}


def compress_working_memory(history: List[Dict[str, Any]], keep_recent: int = 12) -> Tuple[str, List[Dict[str, Any]]]:
    """
    Working Memory Compression: when a conversation grows beyond `keep_recent` messages,
    distills older turns into a compact rolling summary so local 4K-context models
    never lose track of earlier discussion.
    """
    if len(history) <= keep_recent:
        return "", history
    older = history[:-keep_recent]
    recent = history[-keep_recent:]
    snippets = []
    for h in older[-10:]:
        role = "User" if h["role"] == "user" else "Assistant"
        text = re.sub(r"\s+", " ", (h.get("content") or "")).strip()
        if text:
            snippets.append(f"- {role}: {text[:140]}")
    summary = "Earlier in this conversation (compressed working memory):\n" + "\n".join(snippets)
    return summary, recent
