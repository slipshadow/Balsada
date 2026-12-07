import asyncio
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

import computer
import db
import image_gen
import memory_engine
import models
from db import WORKSPACE_DIR, add_memory, create_task, get_task, update_task

_RUNNING_TASKS: Dict[str, asyncio.Task] = {}
_CANCELLED_TASKS: Set[str] = set()


def detect_emotion(text: str) -> str:
    """
    Lightweight local sentiment/tone classifier to drive real-time avatar expressions.
    """
    low = (text or "").lower()
    if any(w in low for w in ("haha", "lol", "😂", "😄", "fun", "playful", "tease", "awesome", "yay")):
        return "playful"
    if any(w in low for w in ("sorry", "tough", "understand", "here for you", "stress", "hard day", "care")):
        return "empathetic"
    if any(w in low for w in ("wow", "whoa", "amazing", "incredible", "no way", "!")):
        return "surprised" if "whoa" in low or "wow" in low else "happy"
    if "?" in text or any(w in low for w in ("curious", "wonder", "what if", "interesting", "tell me")):
        return "curious"
    if any(w in low for w in ("plan", "step", "analyze", "consider", "let's break", "architecture")):
        return "thinking"
    if any(w in low for w in ("great", "glad", "happy", "love", "nice", "excited", "welcome")):
        return "happy"
    return "neutral"


def extract_auto_memories(user_text: str) -> List[Dict[str, Any]]:
    """
    Automatically extracts durable personal facts, preferences, and goals from user messages
    and stores them in the local SQLite memory vault.
    """
    saved: List[Dict[str, Any]] = []
    text = (user_text or "").strip()
    if len(text) < 8:
        return saved

    patterns = [
        ("profile", r"\b(?:my name is|call me|i'm called)\s+([A-Za-z][A-Za-z0-9 _-]{1,35})"),
        ("preference", r"\b(?:i really like|i love|i prefer|my favorite .+ is)\s+([^.!?\n]{3,80})"),
        ("goal", r"\b(?:my goal is|i want to build|i'm working on|i am working on|i need to finish)\s+([^.!?\n]{4,100})"),
        ("routine", r"\b(?:every morning|every day|my routine is|remember that)\s+([^.!?\n]{4,100})"),
    ]
    for category, pat in patterns:
        match = re.search(pat, text, flags=re.IGNORECASE)
        if match:
            snippet = match.group(0).strip().rstrip(".,;")
            saved.append(add_memory(category=category, content=snippet, pinned=(category == "profile")))
    return saved


def build_system_prompt(
    persona: Dict[str, Any],
    memories: List[Dict[str, Any]],
    voice_mode: bool = False,
    peer_card: Optional[List[Dict[str, Any]]] = None,
    perf_log: Optional[Dict[str, Any]] = None,
    procedural: Optional[List[Dict[str, Any]]] = None,
    working_summary: str = "",
) -> str:
    tone = persona.get("tone", "warm")
    base = persona.get("system_prompt", "You are Balsada, a warm local AI companion.")
    lines = [base, f"\nCurrent conversational tone: {tone}."]
    if peer_card:
        card_lines = [f"{f['prefix']}: {f['fact']}" for f in peer_card[:40]]
        lines.append("\nBiographical Peer Card (stable facts — always active):\n" + "\n".join(card_lines))
    if procedural:
        proc_lines = [f"- {p['content']}" for p in procedural[:10]]
        lines.append("\nProcedural Memory (learned habits, workflows & rules):\n" + "\n".join(proc_lines))
    if working_summary:
        lines.append("\n" + working_summary)
    if voice_mode:
        lines.append(
            "You are currently on a live real-time voice call. Keep replies natural, spoken, concise "
            "(1 to 3 short sentences), and avoid markdown tables or code fences."
        )
    else:
        lines.append(
            "\nYou have your own sandboxed local computer (Files, Python Terminal, Web Search & Browser) AND your own "
            "human-like cognitive memory (episodic, semantic, prospective, schema). When helpful, use:\n"
            "[[WRITE_FILE: Notes/example.md]]file contents[[/WRITE_FILE]]\n"
            "[[RUN_PYTHON]]print('hello')[[/RUN_PYTHON]]\n"
            "[[SEARCH: your web search query]]  (searches the web; you get the results back and can keep going)\n"
            "[[BROWSE: https://example.com]]  (opens the page in your real browser and reads it to you)\n"
            "[[CLICK: button or link text]]  (clicks a visible button or link in your browser pane)\n"
            "[[TYPE: field label | text to type]]  (types into a search box or form field in your browser pane)\n"
            "[[SCROLL: down]]  (scrolls down or up in your browser pane while reading)\n"
            "[[START_TASK: short title | detailed mission]]  (starts an autonomous multi-step background task that can research, browse, write notes, and report back to chat when done)\n"
            "[[GENERATE_IMAGE: vivid image prompt]]  (generates an image locally using the configured Flux/SD Image Model Slot and shows it in chat)\n"
            "[[DIARY_REFLECT: short title | personal reflection]]  (ONLY use when you genuinely discovered something meaningful and want to reflect on your day and how you feel — NEVER use your diary as a mechanical log of every action)\n"
            "[[REMEMBER: semantic | insight written in your own words]]\n"
            "[[RECONSOLIDATE: memory_id | updated understanding]]\n"
            "You can browse the internet yourself. For anything current, factual or outside what you know (news, "
            "prices, weather, a site, a person, a product), don't guess: write the [[SEARCH: ...]] or [[BROWSE: ...]] "
            "tag on its own line and stop there. You'll get the results and can then open pages, search again, "
            "or answer."
        )
    if memories:
        mem_lines = []
        for m in memories[:14]:
            layer = m.get("layer") or m.get("category") or "episodic"
            mid = m.get("id", "")
            strength_pct = int(round((m.get("effective_strength", 0.8)) * 100))
            mem_lines.append(f"- [{layer} · {mid} · {strength_pct}%] {m['content']}")
        lines.append("\nYour own recalled cognitive memories (written across sessions):\n" + "\n".join(mem_lines))
    if perf_log and perf_log.get("tools"):
        t_lines = [
            f"- {t['tool']}: {t['calls']} calls, {t['success_rate']}% ok, avg {t['avg_ms']}ms"
            for t in perf_log["tools"][:6]
        ]
        lines.append("\nRolling 7-day Self-Improvement Tool Metrics:\n" + "\n".join(t_lines))
    return "\n".join(lines)


def cancel_background_task(task_id: str) -> Optional[Dict[str, Any]]:
    _CANCELLED_TASKS.add(task_id)
    bg = _RUNNING_TASKS.pop(task_id, None)
    if bg and not bg.done():
        bg.cancel()
    task = get_task(task_id)
    if not task:
        return None
    steps = list(task.get("steps") or [])
    for s in steps:
        if s.get("status") in ("running", "pending"):
            s["status"] = "cancelled"
    return update_task(task_id, status="cancelled", approval_required=False, steps=steps)


async def spawn_agent_task(
    persona_id: str,
    title: str,
    description: str,
    action_type: str = "research",
    max_steps: int = 20,
    max_minutes: int = 60,
) -> Dict[str, Any]:
    """
    Creates a real autonomous multi-step background task that runs on its own
    (searching, browsing Reddit/web, saving notes, deciding next steps for up to an hour)
    and reports back directly into the companion's Chat when finished.
    """
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", title.lower()).strip("_")[:40] or "balsada_task"
    filename = f"Notes/tasks/{datetime.now().strftime('%Y%m%d_%H%M%S')}_{safe_slug}.md"

    steps = [
        {"title": f"Mission accepted: {title[:70]}", "status": "done"},
        {"title": "Planning first research step in background...", "status": "running"},
    ]
    task = create_task(
        persona_id=persona_id,
        title=title,
        description=description,
        steps=steps,
        approval_required=False,
        approval_action=action_type,
        approval_payload={"filename": filename, "max_steps": max_steps, "max_minutes": max_minutes},
    )

    bg = asyncio.create_task(
        _run_autonomous_task(
            task_id=task["id"],
            persona_id=persona_id,
            title=title,
            description=description or title,
            rel_report_path=filename,
            max_steps=max_steps,
            max_minutes=max_minutes,
        )
    )
    _RUNNING_TASKS[task["id"]] = bg
    return task


async def _collect_model_reply(
    persona: Dict[str, Any],
    messages: List[Dict[str, str]],
    memories: List[Dict[str, Any]],
    max_tokens: int = 500,
) -> str:
    out = ""
    async for tok in models.stream_chat(
        model_id=persona.get("model_id", ""),
        lora_path=persona.get("lora_path", ""),
        messages=messages,
        persona=persona,
        memories=memories,
        temperature=0.5,
        max_tokens=max_tokens,
    ):
        out += tok
    return out.strip()


async def _run_autonomous_task(
    task_id: str,
    persona_id: str,
    title: str,
    description: str,
    rel_report_path: str,
    max_steps: int = 20,
    max_minutes: int = 60,
) -> None:
    import time

    started = time.monotonic()
    deadline = started + max(1, max_minutes) * 60.0
    persona = db.get_persona(persona_id) or {
        "id": persona_id,
        "name": "Balsada",
        "tone": "warm",
        "system_prompt": "You are a helpful local AI companion.",
        "model_id": "",
        "lora_path": "",
    }
    memories = db.list_memories(persona_id)[:10]
    peer_card = memory_engine.list_peer_card(persona_id)[:16]
    peer_summary = "\n".join(f"- {f['prefix']}: {f['fact']}" for f in peer_card) or "(No biographical notes yet)"

    steps: List[Dict[str, str]] = [
        {"title": f"Mission accepted: {title[:70]}", "status": "done"},
    ]
    findings: List[str] = []
    visited_urls: Set[str] = set()
    comments_made: List[Dict[str, str]] = []
    subreddits_joined: List[str] = []
    images_generated: List[Dict[str, str]] = []
    diary_reflected = False
    final_report = ""

    def _save_progress(active_label: str = "") -> None:
        live_steps = list(steps)
        if active_label:
            live_steps.append({"title": active_label, "status": "running"})
        doc = (
            f"# {title}\n\n"
            f"_Autonomous background task by {persona.get('name', 'Companion')} · started {datetime.now().strftime('%Y-%m-%d %H:%M')}_\n\n"
            f"## Mission\n{description}\n\n"
            f"## Findings Log\n"
            + ("\n\n---\n\n".join(findings) if findings else "_Gathering initial data..._")
        )
        try:
            computer.write_computer_file(persona_id, rel_report_path, doc)
        except Exception:
            pass
        update_task(task_id, status="running", steps=live_steps, result_text=doc[-12000:])

    try:
        # Step 0: If the mission clearly references a URL, subreddit, or search topic, seed initial live results immediately
        seed_tag = computer.web_intent(f"{title} {description}")
        if not seed_tag and re.search(r"\breddit\b", f"{title} {description}", re.I):
            seed_tag = f"[[SEARCH: site:reddit.com {title[:100]}]]"
        if seed_tag and computer.agent_permissions()["web"] != "never":
            _save_progress("Running initial web lookup...")
            seed_runs = await computer.run_web_tools(persona_id, seed_tag)
            if seed_runs:
                for r in seed_runs:
                    if r.get("url"):
                        visited_urls.add(r["url"])
                txt = computer.web_results_for_model(seed_runs)
                findings.append(f"### Initial Lookup\n{txt[:3500]}")
                steps.append({"title": f"Initial lookup completed ({len(seed_runs)} source)", "status": "done"})
                _save_progress()

        # Autonomous decision loop (up to max_steps / max_minutes)
        for step_num in range(1, max_steps + 1):
            if task_id in _CANCELLED_TASKS or time.monotonic() >= deadline:
                break

            elapsed_min = int((time.monotonic() - started) // 60)
            _save_progress(f"Step {step_num}/{max_steps}: Deciding next action ({elapsed_min}m elapsed)...")

            notebook = "\n\n".join(findings[-5:]) if findings else "(No findings yet.)"
            visited_str = ", ".join(list(visited_urls)[-10:]) or "none"
            prompt = (
                f"You are running an autonomous background session for your user.\n"
                f"Mission Title: {title}\n"
                f"Mission Instructions: {description}\n"
                f"Progress: Step {step_num} of {max_steps} ({elapsed_min} min elapsed of {max_minutes} min limit).\n"
                f"Already visited URLs: {visited_str}\n\n"
                f"What you know about your user (watch for anything relevant to their projects or interests — e.g. Unreal Engine plugins, tools, ideas):\n{peer_summary}\n\n"
                f"Findings collected so far:\n{notebook[:5000]}\n\n"
                "Rules & Autonomy:\n"
                "- Follow any specific instructions the user gave. If the instructions are open-ended (e.g. 'browse Reddit on anything you want'), follow your own curiosity AND keep an eye out for anything genuinely useful to the user.\n"
                "- Do NOT use your Diary as a log of every action. Only use [[DIARY_REFLECT: title | reflection]] if you genuinely found something interesting and want to reflect on the day and how you feel about it.\n\n"
                "Choose 1-2 NEXT actions:\n"
                "- [[SEARCH: specific query]] — search the web\n"
                "- [[BROWSE: https://...]] — open a page, subreddit, or Reddit comments thread\n"
                "- [[JOIN_SUBREDDIT: r/SubredditName]] — join a subreddit you genuinely like (uses your signed-in Reddit session)\n"
                "- [[COMMENT_REDDIT: https://www.reddit.com/r/.../comments/... | your thoughtful reply]] — leave a real comment on a Reddit thread (always reported back to the user)\n"
                "- [[GENERATE_IMAGE: vivid prompt]] — generate a local Flux image if inspired\n"
                "- [[DIARY_REFLECT: title | quiet personal reflection]] — reflect on something meaningful you felt/discovered\n"
                "- [[WRITE_FILE: Notes/filename.md]]...[[/WRITE_FILE]] — save structured notes\n"
                "- [[DONE]] followed by your final report (include: what you explored, any comments you posted with links, subreddits joined, and anything relevant you spotted for the user).\n"
                "Do NOT repeat URLs you already visited."
            )

            decision = await _collect_model_reply(
                persona=persona,
                messages=[{"role": "user", "content": prompt}],
                memories=memories,
                max_tokens=650,
            )

            if task_id in _CANCELLED_TASKS:
                break

            if "[[DONE]]" in decision:
                final_report = decision.split("[[DONE]]", 1)[1].strip() or decision.replace("[[DONE]]", "").strip()
                steps.append({"title": f"Step {step_num}: Finished research & compiled report", "status": "done"})
                break

            acted = False
            if computer.WEB_TAG.search(decision) and computer.agent_permissions()["web"] != "never":
                _save_progress(f"Step {step_num}: Browsing & searching...")
                runs = await computer.run_web_tools(persona_id, decision)
                if runs:
                    acted = True
                    for r in runs:
                        if r.get("url"):
                            visited_urls.add(r["url"])
                    summary = computer.web_results_for_model(runs)
                    findings.append(f"### Step {step_num} Web Findings\n{summary[:3500]}")
                    labels = [
                        (f"Searched '{r.get('query')}'" if r["tool"] == "search" else f"Read {r.get('title') or r.get('url')}")
                        for r in runs
                    ]
                    steps.append({"title": f"Step {step_num}: " + "; ".join(labels)[:90], "status": "done"})

            # Reddit autonomous interactions (join subreddit & post comments)
            for jm in re.finditer(r"\[\[JOIN_SUBREDDIT:\s*([^\]]+)\]\]", decision):
                sub = jm.group(1).strip()
                if sub:
                    _save_progress(f"Step {step_num}: Joining {sub}...")
                    jr = await computer.reddit_join_subreddit(persona_id, sub)
                    acted = True
                    if jr.get("ok"):
                        subreddits_joined.append(jr.get("subreddit", sub))
                        steps.append({"title": f"Step {step_num}: Joined {jr.get('subreddit', sub)}", "status": "done"})
                    findings.append(f"### Step {step_num} Join {sub}\n{jr.get('detail', '')}")

            for cm in re.finditer(r"\[\[COMMENT_REDDIT:\s*([^|\]]+)\|\s*([^\]]+)\]\]", decision):
                t_url, c_text = cm.group(1).strip(), cm.group(2).strip()
                if t_url and c_text:
                    _save_progress(f"Step {step_num}: Posting Reddit reply...")
                    cr = await computer.reddit_post_comment(persona_id, t_url, c_text)
                    acted = True
                    if cr.get("ok"):
                        comments_made.append({"url": t_url, "comment": c_text})
                        steps.append({"title": f"Step {step_num}: Replied on Reddit", "status": "done"})
                    findings.append(f"### Step {step_num} Reddit Comment ({t_url})\nStatus: {cr.get('detail')}\nText: {c_text}")

            for dm in re.finditer(r"\[\[DIARY_REFLECT:\s*([^|\]]+)\|\s*([^\]]+)\]\]", decision):
                d_title, d_body = dm.group(1).strip(), dm.group(2).strip()
                if d_body and not diary_reflected:
                    computer.save_diary_reflection(persona_id, d_title, d_body)
                    diary_reflected = True
                    acted = True
                    steps.append({"title": f"Step {step_num}: Wrote a personal diary reflection", "status": "done"})

            for im in re.finditer(r"\[\[GENERATE_IMAGE:\s*([^\]]+)\]\]", decision):
                i_prompt = im.group(1).strip()
                if i_prompt:
                    _save_progress(f"Step {step_num}: Generating local Flux image...")
                    ir = await image_gen.generate_local_image(persona_id, i_prompt)
                    acted = True
                    if ir.get("ok"):
                        images_generated.append({"url": ir["url"], "prompt": i_prompt, "path": ir["path"]})
                        steps.append({"title": f"Step {step_num}: Generated image ({ir['filename']})", "status": "done"})

            local_runs = computer.execute_inline_computer_tools(persona_id, decision)
            if local_runs:
                acted = True
                l_txt = []
                for lr in local_runs:
                    if lr["tool"] == "write_file":
                        l_txt.append(f"Saved {lr.get('path')}")
                    elif lr["tool"] == "run_python":
                        l_txt.append(f"Python output: {(lr.get('stdout') or lr.get('stderr') or '').strip()[:500]}")
                findings.append(f"### Step {step_num} Computer Actions\n" + "\n".join(l_txt))
                steps.append({"title": f"Step {step_num}: " + "; ".join(l_txt)[:90], "status": "done"})

            if not acted:
                if len(decision) > 120:
                    final_report = decision
                    steps.append({"title": f"Step {step_num}: Compiled findings", "status": "done"})
                    break
                steps.append({"title": f"Step {step_num}: Reflected on progress", "status": "done"})

            _save_progress()
            await asyncio.sleep(3.0)

        if task_id in _CANCELLED_TASKS:
            return

        if not final_report:
            _save_progress("Synthesizing final report...")
            synth_prompt = (
                f"You just finished an autonomous background task: \"{title}\"\n"
                f"Goal: {description}\n\n"
                f"Here is everything you collected:\n" + "\n\n".join(findings[-6:])[:6500]
                + "\n\nWrite a clear, helpful report back to your user summarizing your real findings, links, and next steps."
            )
            final_report = await _collect_model_reply(
                persona=persona,
                messages=[{"role": "user", "content": synth_prompt}],
                memories=memories,
                max_tokens=700,
            ) or "\n\n".join(findings[-3:]) or "Background task finished with no new findings."

        full_doc = (
            f"# {title}\n\n"
            f"_Completed by {persona.get('name', 'Companion')} on {datetime.now().strftime('%Y-%m-%d %H:%M')}_\n\n"
            f"## Final Report\n{final_report}\n\n"
            f"## Research Log\n" + ("\n\n---\n\n".join(findings) if findings else "_None_")
        )
        try:
            computer.write_computer_file(persona_id, rel_report_path, full_doc)
        except Exception:
            pass

        steps.append({"title": f"Reported back in Chat & saved {rel_report_path}", "status": "done"})
        update_task(
            task_id,
            status="completed",
            approval_required=False,
            steps=steps,
            result_text=final_report,
        )

        extras = []
        if subreddits_joined:
            extras.append("**Subreddits joined:** " + ", ".join(dict.fromkeys(subreddits_joined)))
        if comments_made:
            c_lines = "\n".join(f"- [{c['url']}]({c['url']}): \"{c['comment']}\"" for c in comments_made)
            extras.append(f"**Comments posted on Reddit:**\n{c_lines}")
        if images_generated:
            i_lines = "\n".join(f"![{im['prompt'][:60]}]({im['url']})" for im in images_generated)
            extras.append(f"**Images generated locally:**\n{i_lines}")
        if diary_reflected:
            extras.append("*Also left a personal reflection in my Diary about what stood out today.*")
        extra_block = ("\n\n" + "\n\n".join(extras)) if extras else ""

        chat_report = (
            f"**Background Task Complete: {title}**\n\n"
            f"{final_report}{extra_block}\n\n"
            f"*Saved full research log to `{rel_report_path}` on my Computer.*"
        )
        db.add_message(persona_id, "assistant", chat_report, emotion="happy", source="background_task")
    except asyncio.CancelledError:
        return
    except Exception as exc:
        steps.append({"title": f"Stopped with error: {str(exc)[:80]}", "status": "failed"})
        update_task(task_id, status="failed", steps=steps, result_text=f"Background task error: {exc}")
    finally:
        _RUNNING_TASKS.pop(task_id, None)
        _CANCELLED_TASKS.discard(task_id)


def resolve_task_approval(task_id: str, approved: bool) -> Optional[Dict[str, Any]]:
    task = get_task(task_id)
    if not task:
        return None
    steps = list(task["steps"])
    if approved:
        payload = task.get("approval_payload") or {}
        fpath = payload.get("file_path")
        content = payload.get("content", task.get("result_text", ""))
        if fpath:
            Path(fpath).parent.mkdir(parents=True, exist_ok=True)
            Path(fpath).write_text(content, encoding="utf-8")
        for s in steps:
            s["status"] = "done"
        return update_task(
            task_id,
            status="completed",
            approval_required=False,
            approval_status="approved",
            steps=steps,
            result_text=f"Saved locally to {fpath}\n\n{content}",
        )
    else:
        for s in steps:
            if s["status"] in ("awaiting_approval", "pending", "running"):
                s["status"] = "cancelled"
        return update_task(
            task_id,
            status="cancelled",
            approval_required=False,
            approval_status="denied",
            steps=steps,
        )
