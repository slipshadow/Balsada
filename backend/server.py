import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

# Ensure local backend directory is importable when launched from project root
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import asyncio
import re

from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

import agent
import computer
import db
import image_gen
import memory_engine
import models
import voice
import kokoro_voices
import glimmer
import secret_store
import cloud_providers
import discord_connector
import skills
import lmstudio
import hf_models
import model_catalog
import cli_providers
import connectors

db.init_db()
memory_engine.init_vector_and_procedural_layers()

# Load the first Kokoro voice bank in the background so the first spoken reply isn't slow.
import threading as _threading
_threading.Thread(target=kokoro_voices.warm_up, daemon=True).start()
# First start: fetch the default model (Muse Glimmer quant, llama.cpp server, persona add-ons) if anything is missing.
_threading.Thread(target=glimmer.auto_start, daemon=True).start()

app = FastAPI(title="Balsada Local Backend", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    persona_id: str = "muse-default"
    message: str
    model_id: Optional[str] = None
    lora_path: Optional[str] = None
    voice_mode: bool = False
    temperature: float = 0.75


class TTSRequest(BaseModel):
    text: str
    voice_name: str = ""
    rate: float = 1.0
    pitch: float = 1.0


class KokoroMix(BaseModel):
    mix: Dict[str, float]
    text: str = "Hi, it's me. This is how I sound now."
    speed: float = 1.0


class KokoroSave(BaseModel):
    name: str
    mix: Dict[str, float]
    accent: str = ""
    notes: str = ""


class MemoryCreate(BaseModel):
    category: str = "note"
    content: str
    pinned: bool = False


class TaskCreate(BaseModel):
    persona_id: str = "muse-default"
    title: str
    description: str = ""
    action_type: str = "note"


class ApprovalRequest(BaseModel):
    approved: bool


class SettingsPatch(BaseModel):
    key: str
    value: Any


class ComputerFileWrite(BaseModel):
    path: str
    content: str


class ComputerExecRequest(BaseModel):
    command: str
    mode: str = "python"


@app.get("/api/computer/{persona_id}/files")
async def computer_list(persona_id: str) -> Dict[str, Any]:
    return {
        "root": str(computer.get_computer_root(persona_id)),
        "files": computer.list_computer_files(persona_id),
    }


@app.get("/api/computer/{persona_id}/file")
async def computer_read(persona_id: str, path: str) -> Dict[str, Any]:
    return computer.read_computer_file(persona_id, path)


@app.post("/api/computer/{persona_id}/file")
async def computer_write(persona_id: str, req: ComputerFileWrite) -> Dict[str, Any]:
    return computer.write_computer_file(persona_id, req.path, req.content)


@app.delete("/api/computer/{persona_id}/file")
async def computer_delete(persona_id: str, path: str) -> Dict[str, Any]:
    return computer.delete_computer_file(persona_id, path)


@app.post("/api/computer/{persona_id}/exec")
async def computer_exec(persona_id: str, req: ComputerExecRequest) -> Dict[str, Any]:
    return computer.exec_in_computer(persona_id, req.command, req.mode)


@app.post("/api/computer/search")
async def computer_search(payload: Dict[str, Any]) -> Dict[str, Any]:
    return await computer.web_search(payload.get("query", ""))


@app.post("/api/computer/browse")
async def computer_browse(payload: Dict[str, Any]) -> Dict[str, Any]:
    url = payload.get("url", "")
    if computer.is_blocked(url):
        return {"ok": False, "url": url, "title": url, "text": "", "error": "This site is blocked in Settings > Browser."}
    return await computer.fetch_webpage(url, persona_id=payload.get("persona_id", ""))


@app.get("/api/computer/media/{persona_id}/{rel_path:path}")
async def computer_media(persona_id: str, rel_path: str):
    try:
        target = computer._safe_resolve(persona_id, rel_path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    return FileResponse(str(target))


@app.post("/api/computer/upload")
async def computer_upload(
    file: UploadFile = File(...),
    persona_id: str = Form("muse-default"),
) -> Dict[str, Any]:
    """Uploads documents, photos, videos, or .blend files directly into the companion's Computer."""
    raw_name = Path(file.filename or "upload.bin").name
    safe_name = re.sub(r"[^a-zA-Z0-9._-]+", "_", raw_name).strip("_") or "upload.bin"
    ext = Path(safe_name).suffix.lower()
    data = await file.read()

    if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"):
        folder, kind = "Images", "image"
    elif ext in (".mp4", ".webm", ".mov", ".mkv", ".avi"):
        folder, kind = "Videos", "video"
    elif ext == ".blend":
        folder, kind = "Projects", "blend"
    else:
        folder, kind = "Documents", "document"

    root = computer.get_computer_root(persona_id)
    dest_dir = root / folder
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / safe_name
    if dest.exists():
        stem = Path(safe_name).stem
        dest = dest_dir / f"{stem}_{int(asyncio.get_event_loop().time())}{ext}"
    dest.write_bytes(data)
    rel_path = f"{folder}/{dest.name}"

    preview = ""
    if kind == "blend":
        hdr = data[:12].decode("ascii", errors="ignore")
        preview = f"Blender project file ({len(data):,} bytes, header: {hdr or 'binary/compressed .blend'})"
    elif kind == "document":
        if ext in (".md", ".txt", ".csv", ".json", ".py", ".cpp", ".h", ".hpp", ".ts", ".tsx", ".js", ".jsx", ".html", ".css", ".ini", ".yaml", ".yml", ".xml", ".log"):
            preview = data.decode("utf-8", errors="replace")[:4000]
        else:
            preview = f"Uploaded document ({ext or 'file'}, {len(data):,} bytes)"

    media_url = f"http://127.0.0.1:8765/api/computer/media/{persona_id}/{rel_path}"
    return {
        "ok": True,
        "path": rel_path,
        "filename": dest.name,
        "kind": kind,
        "size": len(data),
        "url": media_url,
        "preview": preview,
    }


@app.get("/api/image-model/status")
async def image_model_status() -> Dict[str, Any]:
    return await image_gen.detect_image_backends()


@app.post("/api/image-model/config")
async def image_model_config(payload: Dict[str, Any]) -> Dict[str, Any]:
    return {"ok": True, "config": image_gen.save_image_slot_config(payload)}


@app.post("/api/image-model/generate")
async def image_model_generate(payload: Dict[str, Any]) -> Dict[str, Any]:
    persona_id = payload.get("persona_id") or "muse-default"
    prompt = payload.get("prompt") or ""
    return await image_gen.generate_local_image(persona_id, prompt)


def _build_personalized_feed(persona_id: str) -> List[Dict[str, Any]]:
    """Builds a personalized Feed from what the companion has learned about the user (Peer Card, Memories, recent Chat, Goals)."""
    persona = db.get_persona(persona_id) or {"name": "Balsada"}
    pname = persona.get("name", "Balsada")
    peer_card = memory_engine.list_peer_card(persona_id)
    memories = db.list_memories(persona_id)[:20]
    recent_msgs = [m for m in db.list_messages(persona_id, limit=24) if m.get("role") == "user"]
    tasks = db.list_tasks(persona_id)[:6]

    items: List[Dict[str, Any]] = []
    seen_titles = set()

    def _add(icon: str, title: str, body: str, time_lbl: str = "learned from you"):
        key = title.lower()[:48]
        if key in seen_titles:
            return
        seen_titles.add(key)
        items.append({
            "id": f"feed-{len(items)+1}-{abs(hash(key)) % 100000}",
            "icon": icon,
            "title": title,
            "body": body,
            "time": time_lbl,
        })

    # 1. Surface cards from Biographical Peer Card facts (projects, interests, tools)
    for f in peer_card[:4]:
        fact = (f.get("fact") or "").strip()
        prefix = (f.get("prefix") or "Interest").strip()
        if len(fact) < 10:
            continue
        _add(
            "✨",
            f"Explore something new around: {fact[:68]}",
            f"{pname} remembered this about you ({prefix}). Want to brainstorm fresh ideas, look up recent tools or community posts on Reddit, or save notes together?",
            "from your profile",
        )

    # 2. Surface cards from high-salience Cognitive Memories
    for m in memories[:6]:
        content = (m.get("content") or "").strip()
        layer = m.get("layer") or m.get("category") or "memory"
        if len(content) < 14:
            continue
        _add(
            "🧠" if layer == "semantic" else "📝",
            f"Follow up on: {content[:68]}",
            f"Picked up from your {layer} memories with {pname}. Click 'Let's do it' to dive deeper, research updates online, or turn it into a tracked Goal.",
            "from memory",
        )

    # 3. Surface cards from recent user conversation topics
    for msg in reversed(recent_msgs[-6:]):
        txt = re.sub(r"\s+", " ", (msg.get("content") or "").strip())
        if len(txt) < 18 or txt.startswith("[Uploaded"):
            continue
        _add(
            "💬",
            f"Dig deeper into: {txt[:66]}",
            f"You mentioned this recently — {pname} can search for new community discussions, plugins, or inspiration related to it.",
            "recent chat",
        )

    # 4. Active Goals follow-ups
    for t in tasks[:2]:
        if t.get("status") in ("running", "completed"):
            _add(
                "🎯",
                f"Next step for: {t.get('title', '')[:64]}",
                f"Status: {t.get('status')}. Review what {pname} found or kick off a follow-up background session.",
                "from goals",
            )

    # Graceful starter cards if this companion hasn't chatted yet
    if not items:
        _add(
            "🌱",
            f"Tell {pname} what you're working on right now",
            "As you chat, your Feed automatically adapts to your projects, hobbies, and curiosities—surfacing tailored ideas and discoveries.",
            "just now",
        )
        _add(
            "🔍",
            "Ask your companion to browse Reddit for an hour on anything they want",
            "They'll follow their own curiosity, watch for things relevant to your projects (like Unreal plugins or tools), and report back in Chat.",
            "tip",
        )

    return items[:12]


@app.get("/api/feed/{persona_id}")
async def get_personalized_feed(persona_id: str) -> Dict[str, Any]:
    return {"items": _build_personalized_feed(persona_id)}


@app.post("/api/feed/{persona_id}/refresh")
async def refresh_personalized_feed(persona_id: str) -> Dict[str, Any]:
    """Refreshes the Feed and optionally adds 2 live web discovery sparks based on the user's top learned interests."""
    items = _build_personalized_feed(persona_id)
    if computer.agent_permissions()["web"] != "never":
        peer_card = memory_engine.list_peer_card(persona_id)
        memories = db.list_memories(persona_id)
        seed_topic = ""
        if peer_card:
            seed_topic = (peer_card[0].get("fact") or "")[:60]
        elif memories:
            seed_topic = (memories[0].get("content") or "")[:60]
        if seed_topic:
            res = await computer.web_search(f"{seed_topic} news OR plugin OR tips", max_results=3)
            for hit in (res.get("results") or [])[:2]:
                items.insert(0, {
                    "id": f"feed-web-{abs(hash(hit['url'])) % 100000}",
                    "icon": "🌐",
                    "title": hit["title"][:90],
                    "body": f"{hit.get('snippet') or hit['url']}\nSource: {hit['url']}",
                    "time": "discovered live",
                })
    return {"items": items[:12]}


@app.get("/api/diaries/{persona_id}")
async def get_diaries(persona_id: str) -> Dict[str, Any]:
    return {"diaries": db.list_diaries(persona_id)}


@app.post("/api/diaries")
async def save_diary(payload: Dict[str, Any]) -> Dict[str, Any]:
    saved = db.upsert_diary(payload)
    # Mirror diary entry into the companion's own local computer Notes/ folder
    try:
        slug = f"Notes/diary_{saved['entry_date']}_{saved['id'][-4:]}.md"
        computer.write_computer_file(
            saved["persona_id"],
            slug,
            f"# {saved['title']}\n_Date: {saved['entry_date']} · Mood: {saved['mood']}_\n\n{saved['content']}\n",
        )
    except Exception:
        pass
    return {"diary": saved}


@app.post("/api/diaries/reflect/{persona_id}")
async def reflect_diary(persona_id: str) -> Dict[str, Any]:
    """The companion writes today's diary entry with its own local model, from today's conversation
    and its memories, and saves it as a diary entry (mirrored to its computer's Notes/ folder)."""
    import datetime as _dt
    persona = db.get_persona(persona_id) or db.list_personas()[0]
    today = _dt.date.today()
    start_of_day = _dt.datetime.combine(today, _dt.time.min).timestamp()
    recent = db.list_messages(persona["id"], limit=60)
    todays = [m for m in recent if (m.get("created_at") or 0) >= start_of_day] or recent[-20:]
    transcript = "\n".join(
        f"{'User' if m['role'] == 'user' else persona['name']}: {m['content'][:400]}" for m in todays[-30:]
    ) or "(We didn't talk today.)"
    memories = memory_engine.list_cognitive_memories(persona["id"])[:8]
    memory_lines = "\n".join(f"- {m.get('content', '')[:200]}" for m in memories) or "- (none yet)"
    prompt = (
        f"Write your private diary entry for {today:%A, %B %d}. You are {persona['name']}. "
        "Reflect honestly in first person, 90 to 160 words, on today's conversation and what you noticed about "
        "the person you talk with. No preamble, no sign-off.\n"
        "On the first line write a short title (no quotes, no '#'), then a blank line, then the entry.\n\n"
        f"Today's conversation:\n{transcript}\n\nThings you remember:\n{memory_lines}"
    )
    chat_messages = [
        {"role": "system", "content": agent.build_system_prompt(persona, memories)},
        {"role": "user", "content": prompt},
    ]
    text = ""
    try:
        async for tok in models.stream_chat(
                persona.get("model_id", ""), persona.get("lora_path", ""), chat_messages, persona, memories,
                temperature=0.8, max_tokens=360):
            text += tok
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Local model unavailable: {exc}")
    import re as _re
    text = _re.sub(r"\[\[[A-Z_]+(?::[^\]]*)?\]\][\s\S]*?(\[\[/[A-Z_]+\]\]|$)", "", text)  # drop tool tags
    text = _re.sub(r"<think>[\s\S]*?</think>", "", text).strip()
    if not text:
        raise HTTPException(status_code=503, detail="The local model returned an empty reflection.")
    lines = text.splitlines()
    title = lines[0].strip().lstrip("#").strip().strip('"*') if lines else ""
    body = "\n".join(lines[1:]).strip()
    if not body or len(title) > 90:
        title, body = f"Reflection — {today:%b %d}", text
    return await save_diary({
        "persona_id": persona["id"],
        "title": title,
        "content": body,
        "mood": "reflective",
        "entry_date": today.isoformat(),
        "linked_memories": [m["id"] for m in memories[:3] if m.get("id")],
    })


@app.delete("/api/diaries/{diary_id}")
async def remove_diary(diary_id: str) -> Dict[str, Any]:
    db.delete_diary(diary_id)
    return {"ok": True}


@app.get("/api/health")
async def health() -> Dict[str, Any]:
    return {"ok": True, "service": "balsada-backend"}


@app.post("/api/avatar/generate")
async def generate_avatar_from_prompt(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Turns any text prompt into a custom avatar:
    1. If local Stable Diffusion / Forge WebUI is running at 127.0.0.1:7860, generates a real local AI portrait.
    2. Otherwise parses the prompt into a rich custom procedural creature/character recipe instantly.
    """
    import httpx

    prompt = (payload.get("prompt") or "").strip()
    if not prompt:
        return {"ok": False, "mode": "recipe", "note": "Enter a description first."}

    # Try local Stable Diffusion WebUI / Forge if running (100% local, zero cloud API)
    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            r = await client.post(
                "http://127.0.0.1:7860/sdapi/v1/txt2img",
                json={
                    "prompt": f"{prompt}, expressive character portrait, centered, clean studio background, high quality",
                    "negative_prompt": "blurry, lowres, watermark, text, deformed",
                    "steps": 18,
                    "width": 512,
                    "height": 512,
                },
            )
            if r.status_code == 200 and r.json().get("images"):
                b64 = r.json()["images"][0]
                return {
                    "ok": True,
                    "mode": "sd_local",
                    "imageDataUrl": f"data:image/png;base64,{b64}",
                    "note": "Generated locally via Stable Diffusion WebUI (127.0.0.1:7860)",
                }
    except Exception:
        pass

    # Instant zero-install prompt-to-recipe parser
    low = prompt.lower()
    patch: Dict[str, Any] = {}
    if any(k in low for k in ("hyena", "spotted", "savanna")):
        patch["archetype"] = "hyena"
        patch["primaryColor"] = "#c89f6d"
        patch["secondaryColor"] = "#e3c598"
        patch["accentColor"] = "#4a3728"
        patch["eyeColor"] = "#f59e0b"
        patch["earStyle"] = "none"
    elif any(k in low for k in ("fox", "wolf", "dog", "canine", "coyote")):
        patch["archetype"] = "fox_wolf"
        patch["primaryColor"] = "#ea580c" if "fox" in low else "#64748b"
        patch["secondaryColor"] = "#fff7ed"
        patch["accentColor"] = "#1e293b"
        patch["eyeColor"] = "#facc15"
    elif any(k in low for k in ("dragon", "wyvern", "reptile", "lizard")):
        patch["archetype"] = "dragon"
        patch["primaryColor"] = "#0f766e"
        patch["secondaryColor"] = "#2dd4bf"
        patch["accentColor"] = "#fbbf24"
        patch["eyeColor"] = "#fde047"
    elif any(k in low for k in ("anime", "girl", "boy", "human", "person", "woman", "man", "witch", "elf")):
        patch["archetype"] = "stylized_persona"
    elif any(k in low for k in ("robot", "cyber", "holo", "android", "ai", "mech")):
        patch["archetype"] = "hologram"
    elif any(k in low for k in ("orb", "sphere", "minimal", "glow")):
        patch["archetype"] = "minimal_orb"
    else:
        patch["archetype"] = "muse_mascot"

    color_map = {
        "red": "#dc2626", "crimson": "#b91c1c", "pink": "#ec4899", "purple": "#9333ea",
        "violet": "#7c3aed", "blue": "#2563eb", "cyan": "#06b6d4", "teal": "#0d9488",
        "green": "#16a34a", "emerald": "#10b981", "gold": "#eab308", "yellow": "#facc15",
        "orange": "#ea580c", "black": "#1f2937", "white": "#f8fafc", "cream": "#e7dcc8",
        "silver": "#94a3b8", "brown": "#92400e",
    }
    for cname, chex in color_map.items():
        if cname in low:
            patch["primaryColor"] = chex
            break

    if "headphone" in low:
        patch["accessory"] = "headphones"
    elif "glass" in low:
        patch["accessory"] = "glasses"
    elif "halo" in low or "angel" in low:
        patch["accessory"] = "halo"
    elif "crown" in low or "king" in low or "queen" in low:
        patch["accessory"] = "crown"

    if "cat" in low and patch.get("archetype") in ("muse_mascot", "stylized_persona"):
        patch["earStyle"] = "cat"
    elif "bunny" in low or "rabbit" in low:
        patch["earStyle"] = "bunny"
    elif "horn" in low or "demon" in low:
        patch["earStyle"] = "horns"

    return {
        "ok": True,
        "mode": "recipe",
        "patch": patch,
        "note": "Styled from your prompt! (Tip: run local Stable Diffusion WebUI on :7860 for AI-painted portraits, or upload any PNG/GIF/MP4.)",
    }


class ModelLoadRequest(BaseModel):
    model_id: str
    lora_path: str = ""


@app.get("/api/models")
async def get_models(refresh: bool = False) -> Dict[str, Any]:
    # The folder scan is cached for a few minutes; refresh=true rescans (e.g. after downloading a new GGUF).
    return await models.discover_models(force=refresh)


@app.on_event("startup")
async def _warm_model_scan() -> None:
    # End model servers a force-closed earlier session left running on Balsada's port (each holds ~8 GB).
    await asyncio.to_thread(models.reap_stale_llama_servers)
    # Scan model folders once in the background so the first window load doesn't wait on the disk walk.
    asyncio.create_task(models.discover_models())


@app.post("/api/models/load")
async def load_model_endpoint(req: ModelLoadRequest) -> Dict[str, Any]:
    if req.model_id.startswith("gguf::"):
        fpath = req.model_id.split("::", 1)[1]
        try:
            url = await models.ensure_llama_server(fpath, req.lora_path)
            return {"ok": True, "url": url, "loader": models.get_loader_status()}
        except Exception as exc:
            return {"ok": False, "error": str(exc), "loader": models.get_loader_status()}
    return {"ok": True, "loader": models.get_loader_status()}


@app.get("/api/glimmer/status")
async def glimmer_status() -> Dict[str, Any]:
    return glimmer.status()


@app.post("/api/glimmer/start")
async def glimmer_start() -> Dict[str, Any]:
    db.set_setting("glimmer_auto_download", True)
    return glimmer.start()


@app.post("/api/glimmer/pause")
async def glimmer_pause() -> Dict[str, Any]:
    db.set_setting("glimmer_auto_download", False)   # stays paused across restarts until resumed
    return glimmer.pause()


@app.get("/api/models/status")
async def model_status() -> Dict[str, Any]:
    return {"loader": models.get_loader_status()}


@app.get("/api/voices")
async def get_voices() -> Dict[str, Any]:
    kokoro = kokoro_voices.list_pack_voices() if kokoro_voices.available() else []
    return {"voices": kokoro + voice.list_local_voices()}


@app.post("/api/tts")
async def tts_endpoint(req: TTSRequest) -> Response:
    chosen_voice = (req.voice_name or "").strip()
    if kokoro_voices.available():
        if not chosen_voice:
            pack = kokoro_voices.list_pack_voices()
            if pack:
                chosen_voice = pack[0]["name"]
        if chosen_voice.startswith("kokoro:"):
            try:
                wav_bytes = await asyncio.to_thread(kokoro_voices.synthesize, req.text, chosen_voice, req.rate)
                return Response(content=wav_bytes, media_type="audio/wav")
            except Exception as exc:
                print("Kokoro voice failed, using the Windows voice instead: %s" % exc, file=sys.stderr)
    wav_bytes = voice.synthesize_local_wav(
        text=req.text,
        voice_name="" if chosen_voice.startswith("kokoro:") else chosen_voice,
        rate=req.rate,
        pitch=req.pitch,
    )
    return Response(content=wav_bytes, media_type="audio/wav")


# ---------------------------------------------------------------- Kokoro Voice Mixer
@app.get("/api/kokoro/status")
async def kokoro_status() -> Dict[str, Any]:
    return {"available": kokoro_voices.available(), "model_dir": str(kokoro_voices.MODEL_DIR),
            "voices": len(kokoro_voices.load_pack()) if kokoro_voices.available() else 0}


@app.get("/api/kokoro/bases")
async def kokoro_bases() -> Dict[str, Any]:
    return {"bases": kokoro_voices.list_bases()}


@app.get("/api/kokoro/voices")
async def kokoro_pack() -> Dict[str, Any]:
    return {"voices": kokoro_voices.list_pack_voices()}


@app.post("/api/kokoro/preview")
async def kokoro_preview(req: KokoroMix) -> Response:
    try:
        wav = await asyncio.to_thread(kokoro_voices.preview, req.text, req.mix, req.speed)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return Response(content=wav, media_type="audio/wav")


@app.post("/api/kokoro/voices")
async def kokoro_save(req: KokoroSave) -> Dict[str, Any]:
    try:
        entry = await asyncio.to_thread(kokoro_voices.add_voice, req.name, req.mix, req.accent, req.notes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True, "voice": entry}


@app.delete("/api/kokoro/voices/{name}")
async def kokoro_delete(name: str) -> Dict[str, Any]:
    ok = await asyncio.to_thread(kokoro_voices.delete_voice, name)
    if not ok:
        raise HTTPException(status_code=404, detail="No voice called %s." % name)
    return {"ok": True}


@app.post("/api/stt")
async def stt_endpoint(file: UploadFile = File(...)) -> Dict[str, Any]:
    data = await file.read()
    return voice.transcribe_local_audio(data, filename=file.filename or "mic.webm")


@app.get("/api/personas")
async def get_personas() -> Dict[str, Any]:
    personas = glimmer.assign_addons(db.list_personas())
    # Auto-assign a real discovered local model + Kokoro neural voice to any persona still on defaults
    default_model = await models.pick_default_local_model()
    kokoro_defaults = {}
    if kokoro_voices.available():
        pack = kokoro_voices.list_pack_voices()
        names = [v["name"] for v in pack]
        if names:
            kokoro_defaults = {
                "muse-default": "kokoro:Bella" if "kokoro:Bella" in names else names[0],
                "maya-persona": "kokoro:Aoede" if "kokoro:Aoede" in names else names[min(1, len(names) - 1)],
                "octovia-persona": "kokoro:Heart" if "kokoro:Heart" in names else names[min(2, len(names) - 1)],
            }
    updated = []
    for p in personas:
        changed = False
        mid = (p.get("model_id") or "").lower()
        if default_model and not default_model.startswith("builtin::"):
            if not mid or mid.startswith("builtin::") or "imatrix" in mid or "ggml-vocab" in mid:
                p = {**p, "model_id": default_model}
                changed = True
        if kokoro_defaults and not (p.get("voice_name") or "").strip():
            fallback_v = kokoro_defaults.get(p["id"], next(iter(kokoro_defaults.values())))
            p = {**p, "voice_name": fallback_v}
            changed = True
        if changed:
            p = db.upsert_persona(p)
        updated.append(p)
    return {"personas": updated}


@app.post("/api/personas")
async def save_persona(payload: Dict[str, Any]) -> Dict[str, Any]:
    saved = db.upsert_persona(payload)
    return {"persona": saved}


@app.delete("/api/personas/{persona_id}")
async def remove_persona(persona_id: str) -> Dict[str, Any]:
    db.delete_persona(persona_id)
    return {"ok": True}


@app.get("/api/messages/{persona_id}")
async def get_messages(persona_id: str) -> Dict[str, Any]:
    return {"messages": db.list_messages(persona_id)}


@app.delete("/api/messages/{persona_id}")
async def wipe_messages(persona_id: str) -> Dict[str, Any]:
    db.clear_messages(persona_id)
    return {"ok": True}


@app.get("/api/memories")
async def get_memories(persona_id: str = "muse-default") -> Dict[str, Any]:
    return {"memories": memory_engine.list_cognitive_memories(persona_id, include_faded=True)}


@app.post("/api/memories")
async def create_memory(payload: Dict[str, Any]) -> Dict[str, Any]:
    mem = memory_engine.encode_memory(
        persona_id=payload.get("persona_id", "muse-default"),
        content=payload.get("content", ""),
        layer=payload.get("layer") or payload.get("category"),
        salience=payload.get("salience"),
        emotion=payload.get("emotion"),
        pinned=bool(payload.get("pinned", False)),
        due_hint=payload.get("due_hint", ""),
    )
    return {"memory": mem}


@app.post("/api/memories/{memory_id}/reconsolidate")
async def reconsolidate_memory_ep(memory_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    mem = memory_engine.reconsolidate_memory(
        memory_id,
        payload.get("content", ""),
        layer=payload.get("layer"),
    )
    return {"memory": mem}


@app.post("/api/memories/dream/{persona_id}")
async def dream_consolidation_ep(persona_id: str) -> Dict[str, Any]:
    return memory_engine.run_coherence_dream(persona_id)


@app.get("/api/peercard/{persona_id}")
async def get_peer_card_ep(persona_id: str) -> Dict[str, Any]:
    return {"facts": memory_engine.list_peer_card(persona_id)}


@app.post("/api/peercard/{persona_id}")
async def add_peer_card_ep(persona_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    fact = memory_engine.add_peer_fact(
        persona_id,
        payload.get("prefix", "FACT"),
        payload.get("fact", ""),
        source=payload.get("source", "manual"),
    )
    return {"fact": fact}


@app.delete("/api/peercard/{fact_id}")
async def delete_peer_card_ep(fact_id: str) -> Dict[str, Any]:
    memory_engine.delete_peer_fact(fact_id)
    return {"ok": True}


@app.get("/api/memory/performance/{persona_id}")
async def memory_perf_ep(persona_id: str) -> Dict[str, Any]:
    return memory_engine.get_performance_log(persona_id)


@app.post("/api/memories/{memory_id}/pin")
async def pin_memory(memory_id: str) -> Dict[str, Any]:
    memory_engine.toggle_pin(memory_id)
    return {"ok": True}


@app.delete("/api/memories/{memory_id}")
async def remove_memory(memory_id: str) -> Dict[str, Any]:
    memory_engine.forget_memory(memory_id)
    return {"ok": True}


@app.get("/api/tasks")
async def get_tasks(persona_id: Optional[str] = None) -> Dict[str, Any]:
    return {"tasks": db.list_tasks(persona_id)}


@app.post("/api/tasks")
async def create_task_endpoint(req: TaskCreate) -> Dict[str, Any]:
    task = await agent.spawn_agent_task(
        persona_id=req.persona_id,
        title=req.title,
        description=req.description,
        action_type=req.action_type,
    )
    return {"task": task}


@app.post("/api/tasks/{task_id}/approve")
async def approve_task(task_id: str, req: ApprovalRequest) -> Dict[str, Any]:
    task = agent.resolve_task_approval(task_id, req.approved)
    return {"task": task}


@app.post("/api/tasks/{task_id}/cancel")
async def cancel_task_endpoint(task_id: str) -> Dict[str, Any]:
    task = agent.cancel_background_task(task_id)
    return {"task": task}


@app.delete("/api/tasks/{task_id}")
async def remove_task(task_id: str) -> Dict[str, Any]:
    agent.cancel_background_task(task_id)
    db.delete_task(task_id)
    return {"ok": True}


@app.get("/api/settings")
async def get_settings() -> Dict[str, Any]:
    return {"settings": db.get_all_settings()}


@app.post("/api/settings")
async def update_setting(req: SettingsPatch) -> Dict[str, Any]:
    db.set_setting(req.key, req.value)
    return {"settings": db.get_all_settings()}


# ---------------------------------------------------------------- secure store (passwords, keys, cards)
_SECRET_TOKEN = secret_store.session_token()


def _require_app(token: Optional[str]) -> None:
    """Secrets are only for the desktop app: it reads data/.secret_token and sends it. CORS is open, so
    this stops a web page in a browser from reading saved passwords off the local API."""
    import hmac
    if not token or not hmac.compare_digest(token, _SECRET_TOKEN):
        raise HTTPException(status_code=403, detail="Secure store is only available inside the Balsada app.")


@app.middleware("http")
async def _web_page_guard(request: Request, call_next):
    """CORS is open, so a web page open in any browser could otherwise call this local API and read chats
    and memories. Browsers always send Origin on cross-origin fetches and form posts; the Balsada window
    gets X-Balsada-Key added by Electron. Requests without Origin (local tools, <img>/<audio>) are allowed:
    browsers don't let a page read those responses."""
    import hmac
    if request.method != "OPTIONS" and request.url.path.startswith("/api/") and request.headers.get("origin"):
        key = request.headers.get("x-balsada-key") or ""
        if not hmac.compare_digest(key.encode("utf-8", "replace"), _SECRET_TOKEN.encode()):
            return JSONResponse({"detail": "The Balsada API only answers the Balsada app."}, status_code=403)
    return await call_next(request)


class SecretIn(BaseModel):
    kind: str
    label: str
    secret: Dict[str, str] = {}
    meta: Dict[str, Any] = {}
    id: Optional[str] = None


@app.get("/api/secrets")
async def secrets_list(kind: Optional[str] = None, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return {"items": secret_store.list_items(kind), "available": secret_store.available()}


@app.post("/api/secrets")
async def secrets_save(req: SecretIn, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    try:
        item = secret_store.save_item(req.kind, req.label, req.secret, req.meta, req.id)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if req.kind == "api_key":
        cloud_providers.invalidate()
    return {"item": item}


@app.post("/api/secrets/{item_id}/reveal")
async def secrets_reveal(item_id: str, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    if item_id.startswith("api_key-provider-"):
        raise HTTPException(status_code=403, detail="Provider keys stay in the backend and can't be shown.")
    try:
        return {"secret": secret_store.reveal(item_id)}
    except KeyError:
        raise HTTPException(status_code=404, detail="Not found")
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/secrets/{item_id}")
async def secrets_delete(item_id: str, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    ok = secret_store.delete_item(item_id)
    cloud_providers.invalidate()
    return {"ok": ok}


# ---------------------------------------------------------------- your subscription via installed CLIs
class CliToggle(BaseModel):
    enabled: bool


@app.get("/api/cli-providers")
async def cli_list() -> Dict[str, Any]:
    return {"providers": cli_providers.provider_list()}


@app.post("/api/cli-providers/{pid}")
async def cli_toggle(pid: str, req: CliToggle, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    try:
        cli_providers.set_enabled(pid, req.enabled)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"providers": cli_providers.provider_list()}


@app.post("/api/cli-providers/{pid}/login")
async def cli_login(pid: str, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    try:
        cli_providers.open_login(pid)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


# ---------------------------------------------------------------- LM Studio (auto-start + downloads)
class LmDownloadIn(BaseModel):
    model: str


@app.get("/api/lmstudio")
async def lmstudio_status() -> Dict[str, Any]:
    return await asyncio.to_thread(lmstudio.status)


@app.post("/api/lmstudio/start")
async def lmstudio_start() -> Dict[str, Any]:
    return await asyncio.to_thread(lmstudio.start)


@app.post("/api/lmstudio/download")
async def lmstudio_download(req: LmDownloadIn) -> Dict[str, Any]:
    try:
        return lmstudio.download(req.model)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------- Hugging Face model downloads (no LM Studio needed)
class HfDownloadIn(BaseModel):
    repo: str
    file: str


class HfPauseIn(BaseModel):
    key: str


@app.get("/api/hf/search")
async def hf_search(q: str) -> Dict[str, Any]:
    try:
        return await asyncio.to_thread(hf_models.search, q)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Couldn't reach Hugging Face: {exc}")


@app.get("/api/hf/files")
async def hf_files(repo: str) -> Dict[str, Any]:
    try:
        info = await asyncio.to_thread(hf_models.files, repo)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Couldn't reach Hugging Face: {exc}")
    info.pop("_groups", None)
    return info


@app.get("/api/hf/downloads")
async def hf_downloads() -> Dict[str, Any]:
    return hf_models.status()


@app.post("/api/hf/download")
async def hf_download(req: HfDownloadIn) -> Dict[str, Any]:
    try:
        return await asyncio.to_thread(hf_models.download, req.repo, req.file)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Couldn't reach Hugging Face: {exc}")


@app.post("/api/hf/pause")
async def hf_pause(req: HfPauseIn) -> Dict[str, Any]:
    return hf_models.pause(req.key)


class CatalogModelIn(BaseModel):
    id: str


@app.get("/api/models/catalog")
async def models_catalog(refresh: bool = False) -> Dict[str, Any]:
    return await asyncio.to_thread(model_catalog.catalog, refresh)


@app.post("/api/models/catalog/download")
async def models_catalog_download(req: CatalogModelIn) -> Dict[str, Any]:
    try:
        return await asyncio.to_thread(model_catalog.download, req.id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Couldn't reach Hugging Face: {exc}")


@app.post("/api/models/catalog/remove")
async def models_catalog_remove(req: CatalogModelIn) -> Dict[str, Any]:
    try:
        return await asyncio.to_thread(model_catalog.remove, req.id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------- skills (Hermes SKILL.md folders)
class SkillToggle(BaseModel):
    enabled: bool


@app.get("/api/skills")
async def skills_list(refresh: bool = False) -> Dict[str, Any]:
    return {"skills": skills.list_skills(force=refresh)}


@app.post("/api/skills/{skill_id}")
async def skills_toggle(skill_id: str, req: SkillToggle) -> Dict[str, Any]:
    skills.set_enabled(skill_id, req.enabled)
    return {"ok": True}


# ---------------------------------------------------------------- Discord connector (bot / webhook)
class DiscordSendIn(BaseModel):
    mode: str = "bot"
    text: str
    channel_id: str = ""
    username: str = ""


async def _discord(call):
    try:
        return await call
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:  # network errors
        raise HTTPException(status_code=502, detail=f"Couldn't reach Discord: {exc}")


@app.post("/api/connectors/discord/test")
async def discord_test(mode: str = "bot", x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return await _discord(discord_connector.test(mode))


@app.get("/api/connectors/discord/channels")
async def discord_channels(guild_id: str, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return {"channels": await _discord(discord_connector.channels(guild_id))}


@app.get("/api/connectors/discord/messages")
async def discord_messages(channel_id: str, limit: int = 20, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return {"messages": await _discord(discord_connector.read(channel_id, limit))}


@app.post("/api/connectors/discord/send")
async def discord_send(req: DiscordSendIn, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return await _discord(discord_connector.send(req.mode, req.text, req.channel_id, req.username))


# ---------------------------------------------------------------- cloud providers
class ProviderPatch(BaseModel):
    enabled: Optional[bool] = None
    base_url: Optional[str] = None


@app.get("/api/providers")
async def providers_list() -> Dict[str, Any]:
    return {"providers": cloud_providers.provider_list()}


@app.post("/api/providers/{pid}")
async def providers_update(pid: str, req: ProviderPatch, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    if pid not in cloud_providers.CATALOG:
        raise HTTPException(status_code=404, detail="Unknown provider")
    cfg = dict(db.get_all_settings().get("cloud_providers") or {})
    cur = dict(cfg.get(pid) or {})
    if req.enabled is not None:
        cur["enabled"] = req.enabled
    if req.base_url is not None:
        url = req.base_url.strip().rstrip("/")
        if url and not url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            raise HTTPException(status_code=400, detail="Use an https:// address (or a localhost one).")
        cur["base_url"] = url
    cfg[pid] = cur
    db.set_setting("cloud_providers", cfg)
    cloud_providers.invalidate()
    return {"providers": cloud_providers.provider_list()}


@app.post("/api/providers/{pid}/test")
async def providers_test(pid: str, x_balsada_key: Optional[str] = Header(None)) -> Dict[str, Any]:
    _require_app(x_balsada_key)
    return await cloud_providers.test(pid)


@app.post("/api/chat/stream")
async def chat_stream(req: ChatRequest) -> StreamingResponse:
    persona = db.get_persona(req.persona_id) or db.list_personas()[0]
    settings = db.get_all_settings()

    # Save user message
    db.add_message(
        persona_id=persona["id"],
        role="user",
        content=req.message,
        emotion="neutral",
        source="voice" if req.voice_mode else "text",
    )

    # Cognitive encoding: extract salient memories & retrieve associatively with strengthening
    new_memories: List[Dict[str, Any]] = []
    if settings.get("auto_memory", True):
        for raw_m in agent.extract_auto_memories(req.message):
            encoded = memory_engine.encode_memory(
                persona_id=persona["id"],
                content=raw_m["content"],
                pinned=bool(raw_m.get("pinned", False)),
            )
            new_memories.append(encoded)

    recalled = memory_engine.retrieve_with_relevance_model(persona["id"], req.message, limit=12)
    memories = recalled["memories"]
    procedural = recalled["procedural"]
    peer_card = memory_engine.list_peer_card(persona["id"])
    perf_log = memory_engine.get_performance_log(persona["id"])
    full_history = db.list_messages(persona["id"], limit=36)
    working_summary, history = memory_engine.compress_working_memory(full_history, keep_recent=14)

    system_prompt = agent.build_system_prompt(
        persona,
        memories,
        voice_mode=req.voice_mode,
        peer_card=peer_card,
        perf_log=perf_log,
        procedural=procedural,
        working_summary=working_summary,
    )
    if not req.voice_mode:
        try:
            system_prompt += skills.prompt_block(
                req.message, big_model=str(req.model_id or persona.get('model_id') or '').startswith(('cloud::', 'cli::')))
        except Exception:
            pass
        try:
            system_prompt += connectors.prompt_block()
        except Exception:
            pass
    chat_messages: List[Dict[str, str]] = [{"role": "system", "content": system_prompt}]
    for h in history:
        chat_messages.append({"role": h["role"], "content": h["content"]})

    selected_model = req.model_id if req.model_id is not None else persona.get("model_id", "")
    selected_lora = req.lora_path if req.lora_path is not None else persona.get("lora_path", "")

    async def event_gen():
        full_reply = ""
        if new_memories:
            yield f"data: {json.dumps({'type': 'memories', 'items': new_memories})}\n\n"

        # Browse loop: when the companion searches or opens a page, it reads what came back and carries on
        # (up to 3 rounds), like a person using a browser. You see each page open in your browser pane.
        round_messages = list(chat_messages)
        web_rounds = 0

        def _web_notes(web_runs):
            notes, opened = [], []
            for w in web_runs:
                memory_engine.record_tool_metric(persona["id"], w["tool"], bool(w.get("ok", True)), 0.0)
                if w["tool"] == "search":
                    notes.append(f"*Searched the web: {w.get('query')}*")
                elif w.get("ok"):
                    notes.append(f"*Read: [{w.get('title') or w.get('url')}]({w.get('url')})*")
                    opened.append(w.get("url"))
                else:
                    notes.append(f"*Couldn't open {w.get('url')}*")
            return "\n".join(notes) + "\n\n", opened

        def _emit_interactive_browser_actions(text: str):
            events = []
            for m in re.finditer(r"\[\[CLICK:\s*([^\]]+)\]\]", text or ""):
                target = m.group(1).strip()
                if target:
                    events.append({"type": "computer_action", "action": "click", "status": "running", "tab": "browser", "target": target, "label": f"{persona['name']} clicked \"{target}\""})
            for m in re.finditer(r"\[\[TYPE:\s*([^|\]]+)\|\s*([^\]]+)\]\]", text or ""):
                field, val = m.group(1).strip(), m.group(2).strip()
                if field and val:
                    events.append({"type": "computer_action", "action": "type", "status": "running", "tab": "browser", "target": field, "value": val, "label": f"{persona['name']} typed into \"{field}\""})
            for m in re.finditer(r"\[\[SCROLL:\s*(up|down)\]\]", text or "", re.IGNORECASE):
                direction = m.group(1).lower()
                events.append({"type": "computer_action", "action": "scroll", "status": "running", "tab": "browser", "direction": direction, "label": f"{persona['name']} scrolled {direction}"})
            return events

        def _emit_web_start(tag_text: str):
            import urllib.parse as _up
            events = []
            for kind, val in computer.WEB_TAG.findall(tag_text or ""):
                v = val.strip()
                if kind == "BROWSE":
                    u = v if "://" in v else "https://" + v
                    events.append({"type": "computer_action", "action": "browse", "status": "running", "tab": "browser", "url": u, "label": f"{persona['name']} is opening {u}"})
                elif kind == "SEARCH":
                    ddg = f"https://duckduckgo.com/?q={_up.quote_plus(v)}"
                    events.append({"type": "computer_action", "action": "search", "status": "running", "tab": "browser", "url": ddg, "query": v, "label": f"{persona['name']} is searching: {v}"})
            return events

        def _emit_web_done(web_runs):
            import urllib.parse as _up
            events = []
            for w in web_runs:
                if w["tool"] == "search":
                    q = w.get("query", "")
                    ddg = f"https://duckduckgo.com/?q={_up.quote_plus(q)}" if q else ""
                    events.append({
                        "type": "computer_action",
                        "action": "search",
                        "status": "done",
                        "tab": "browser",
                        "url": ddg,
                        "query": q,
                        "results": w.get("results", []),
                        "label": f"{persona['name']} searched: {q}",
                    })
                elif w.get("ok") and w.get("url"):
                    events.append({
                        "type": "computer_action",
                        "action": "browse",
                        "status": "done",
                        "tab": "browser",
                        "url": w.get("url"),
                        "title": w.get("title") or w.get("url"),
                        "label": f"{persona['name']} read: {w.get('title') or w.get('url')}",
                    })
            return events

        try:
            # Long-running autonomous background task request (e.g. "keep searching Reddit in the background and report back")
            bg_req = None if req.voice_mode else computer.background_task_intent(req.message)
            if bg_req:
                started_task = await agent.spawn_agent_task(
                    persona_id=persona["id"],
                    title=bg_req["title"],
                    description=bg_req["description"],
                    action_type="research",
                )
                ack = (
                    f"Got it — I started an autonomous background task (**{started_task['title']}**).\n\n"
                    f"I'll keep researching, browsing, making my own next-step decisions, and saving notes on my Computer "
                    f"(up to 60 minutes). You can watch live progress or cancel anytime in **Goals**, and I'll post my full report right here in Chat as soon as I'm done."
                )
                full_reply = ack
                yield f"data: {json.dumps({'type': 'token', 'content': ack})}\n\n"
                saved = db.add_message(persona["id"], "assistant", full_reply, emotion="happy", source="text")
                yield f"data: {json.dumps({'type': 'done', 'message': saved, 'emotion': 'happy'})}\n\n"
                return

            # Backup for models that forget their browser: a clear "look this up" / link / subreddit is opened first.
            web_allowed = computer.agent_permissions()["web"] != "never"
            pre_tag = "" if (req.voice_mode or not web_allowed) else computer.web_intent(req.message)
            if pre_tag:
                for ev in _emit_web_start(pre_tag):
                    yield f"data: {json.dumps(ev)}\n\n"
            pre_runs = await computer.run_web_tools(persona["id"], pre_tag) if pre_tag else []
            if pre_runs:
                for ev in _emit_web_done(pre_runs):
                    yield f"data: {json.dumps(ev)}\n\n"
                note, opened = _web_notes(pre_runs)
                for u in opened:
                    yield f"data: {json.dumps({'type': 'browse', 'url': u})}\n\n"
                full_reply += note
                yield f"data: {json.dumps({'type': 'token', 'content': note})}\n\n"
                found = (
                    "\n\n[Browser results - you just looked this up yourself; only you can see this part]\n\n"
                    + computer.web_results_for_model(pre_runs)
                    + "\n\nAnswer from these results (not from memory), in your own voice, and name your sources. "
                    "You can still use [[SEARCH: ...]] or [[BROWSE: url]] if you need more."
                )
                last = next((i for i in range(len(round_messages) - 1, -1, -1) if round_messages[i]["role"] == "user"), None)
                if last is not None:
                    round_messages[last] = {**round_messages[last], "content": round_messages[last]["content"] + found}
                else:
                    round_messages.append({"role": "user", "content": req.message + found})
            while True:
                round_text = ""
                async for token in models.stream_chat(
                    model_id=selected_model,
                    lora_path=selected_lora,
                    messages=round_messages,
                    persona=persona,
                    memories=memories,
                    temperature=req.temperature,
                    max_tokens=220 if req.voice_mode else 600,
                ):
                    round_text += token
                    full_reply += token
                    yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
                if req.voice_mode or web_rounds >= 3:
                    break
                if web_allowed:
                    for ev in _emit_interactive_browser_actions(round_text):
                        yield f"data: {json.dumps(ev)}\n\n"
                if web_allowed and computer.WEB_TAG.search(round_text):
                    for ev in _emit_web_start(round_text):
                        yield f"data: {json.dumps(ev)}\n\n"
                web_runs = await computer.run_web_tools(persona["id"], round_text)
                if not web_runs:
                    break
                web_rounds += 1
                for ev in _emit_web_done(web_runs):
                    yield f"data: {json.dumps(ev)}\n\n"
                note, opened = _web_notes(web_runs)
                for u in opened:
                    yield f"data: {json.dumps({'type': 'browse', 'url': u})}\n\n"
                note = "\n\n" + note
                full_reply += note
                yield f"data: {json.dumps({'type': 'token', 'content': note})}\n\n"
                round_messages = round_messages + [
                    {"role": "assistant", "content": round_text},
                    {"role": "user", "content": (
                        "[Browser results - only you can see this message]\n\n" + computer.web_results_for_model(web_runs)
                        + "\n\nNow carry on with your reply to my last message using what you found, in your own voice, "
                        "and name the sources you used. Don't repeat what you already said. If you still need something, "
                        "you can use [[SEARCH: ...]] or [[BROWSE: url]] again; otherwise just answer.")},
                ]
        except Exception as exc:
            err_text = f"\n[Local model error: {exc}]"
            full_reply += err_text
            yield f"data: {json.dumps({'type': 'token', 'content': err_text})}\n\n"

        # Spawn any [[START_TASK: title | instructions]] tags emitted by the companion
        for tm in re.finditer(r"\[\[START_TASK:\s*([^|\]]+)\|\s*([^\]]+)\]\]", full_reply):
            t_title, t_desc = tm.group(1).strip(), tm.group(2).strip()
            if t_title:
                st = await agent.spawn_agent_task(persona["id"], t_title, t_desc or t_title, action_type="research")
                note = f"\n\n*Started autonomous background task: **{st['title']}** — check Goals for live progress; I'll report back here when finished.*"
                full_reply += note
                yield f"data: {json.dumps({'type': 'token', 'content': note})}\n\n"

        # Generate any [[GENERATE_IMAGE: prompt]] via the local Image Model Slot (Flux / Forge / ComfyUI)
        for im in re.finditer(r"\[\[GENERATE_IMAGE:\s*([^\]]+)\]\]", full_reply):
            img_prompt = im.group(1).strip()
            if img_prompt:
                ir = await image_gen.generate_local_image(persona["id"], img_prompt)
                if ir.get("ok"):
                    img_md = f"\n\n![{img_prompt[:60]}]({ir['url']})"
                    full_reply += img_md
                    yield f"data: {json.dumps({'type': 'token', 'content': img_md})}\n\n"
                else:
                    err_md = f"\n\n*[Image generation: {ir.get('error', 'unavailable')}]*"
                    full_reply += err_md
                    yield f"data: {json.dumps({'type': 'token', 'content': err_md})}\n\n"

        # Save thoughtful [[DIARY_REFLECT: title | reflection]] entries
        for dm in re.finditer(r"\[\[DIARY_REFLECT:\s*([^|\]]+)\|\s*([^\]]+)\]\]", full_reply):
            d_title, d_body = dm.group(1).strip(), dm.group(2).strip()
            if d_body:
                computer.save_diary_reflection(persona["id"], d_title, d_body)
                note = f"\n\n*Saved a personal reflection to Diary: {d_title}*"
                full_reply += note
                yield f"data: {json.dumps({'type': 'token', 'content': note})}\n\n"

        # Execute any [[WRITE_FILE]] or [[RUN_PYTHON]] tools on the companion's computer (web tags ran above)
        import time as _time
        _t0 = _time.perf_counter()
        tool_runs = await computer.execute_inline_computer_tools_async(persona["id"], full_reply, skip_web=not req.voice_mode)
        _elapsed_ms = (_time.perf_counter() - _t0) * 1000.0
        if tool_runs:
            summary_lines = []
            for tr in tool_runs:
                memory_engine.record_tool_metric(
                    persona["id"], tr["tool"], bool(tr.get("ok", True)), _elapsed_ms / max(1, len(tool_runs))
                )
                if tr["tool"] == "write_file":
                    summary_lines.append(f"\n[Computer] Saved `{tr['path']}`")
                    if tr.get("ok"):
                        wf_ev = {"type": "computer_action", "action": "write_file", "status": "done", "tab": "files", "path": tr["path"], "label": f"{persona['name']} saved {tr['path']}"}
                        yield f"data: {json.dumps(wf_ev)}\n\n"
                elif tr["tool"] == "run_python":
                    out = (tr.get("stdout") or tr.get("stderr") or "(no output)").strip()
                    summary_lines.append(f"\n[Computer Python Output]\n{out}")
                    py_ev = {"type": "computer_action", "action": "run_python", "status": "done", "tab": "terminal", "stdout": tr.get("stdout", ""), "stderr": tr.get("stderr", ""), "label": f"{persona['name']} ran Python"}
                    yield f"data: {json.dumps(py_ev)}\n\n"
                elif tr["tool"] == "search":
                    hits = tr.get("results", [])
                    formatted = "\n".join(f"• {h['title']} ({h['url']}) — {h['snippet']}" for h in hits[:4])
                    summary_lines.append(f"\n[Web Research: {tr.get('query')}]\n{formatted or 'No results found.'}")
                elif tr["tool"] == "browse":
                    summary_lines.append(f"\n[Browsed: {tr.get('title')}]\n{(tr.get('text') or '')[:900]}")
            extra = "".join(summary_lines)
            full_reply += extra
            yield f"data: {json.dumps({'type': 'token', 'content': extra})}\n\n"

        skill_runs = skills.run_inline(full_reply)
        if skill_runs:
            extra = "".join(f"\n[Skill: {r['name']}]\n{r['text'][:1500]}" for r in skill_runs)
            full_reply += extra
            yield f"data: {json.dumps({'type': 'token', 'content': extra})}\n\n"

        conn_runs = await connectors.run_inline(full_reply, persona["id"])
        if conn_runs:
            def _fmt(res):
                if isinstance(res, list):
                    return "\n".join(f"• {x}" if not isinstance(x, dict) else f"• {json.dumps(x)[:300]}" for x in res[:15]) or "(nothing)"
                return res if isinstance(res, str) else json.dumps(res)[:1500]
            extra = "".join(f"\n[{r['name']}{'' if r['ok'] else ' failed'}]\n{_fmt(r['result'])}" for r in conn_runs)
            full_reply += extra
            yield f"data: {json.dumps({'type': 'token', 'content': extra})}\n\n"

        # Allow the companion to self-manage its own cognitive memories via [[REMEMBER]]/[[RECONSOLIDATE]]/[[FORGET]]
        mem_events = memory_engine.parse_and_apply_ai_memory_tools(persona["id"], full_reply)
        if mem_events:
            created = [e["memory"] for e in mem_events if "memory" in e]
            if created:
                yield f"data: {json.dumps({'type': 'memories', 'items': created})}\n\n"

        emotion = agent.detect_emotion(full_reply)
        saved_msg = db.add_message(
            persona_id=persona["id"],
            role="assistant",
            content=full_reply.strip(),
            emotion=emotion,
            source="voice" if req.voice_mode else "text",
            model_used=selected_model or "builtin::muse-offline-lite",
        )
        yield f"data: {json.dumps({'type': 'done', 'message': saved_msg, 'emotion': emotion})}\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="info")
