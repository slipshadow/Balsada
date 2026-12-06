"""
Kokoro voices for Balsada: 100% local text-to-speech with sherpa-onnx (no cloud, no extra packages).

Kokoro voices are style vectors, so two or more can be blended into a new voice ("60% Siwis + 40% Heart").
Every voice in the pack, the 100 starter voices and anything made in the Voice Mixer, is stored as a recipe of
base-voice weights in data/kokoro_voices.json. The blended vectors are written to data/kokoro_voices.bin, which
the synthesizer loads.

Model: Kokoro multi-lang v1.0 from the sherpa-onnx releases. Set BALSADA_KOKORO_DIR to use another folder.
"""
import array
import io
import json
import os
import re
import tempfile
import threading
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
PACK_JSON = DATA_DIR / "kokoro_voices.json"
PACK_BIN = DATA_DIR / "kokoro_voices.bin"   # all pack voices, in banks of SLOTS (see bank_path)
MODEL_DIR = Path(os.environ.get("BALSADA_KOKORO_DIR") or os.environ.get("MUSE_KOKORO_DIR") or (Path.home() / "Models" / "Kokoro" / "kokoro-multi-lang-v1_0"))

# Speaker order inside the v1.0 voices.bin (the model's speaker_names metadata; em_santa was added last).
BASE_NAMES = [
    "af_alloy", "af_aoede", "af_bella", "af_heart", "af_jessica", "af_kore", "af_nicole", "af_nova", "af_river",
    "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric", "am_fenrir", "am_liam", "am_michael", "am_onyx",
    "am_puck", "am_santa", "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable", "bm_george",
    "bm_lewis", "ef_dora", "em_alex", "ff_siwis", "hf_alpha", "hf_beta", "hm_omega", "hm_psi", "if_sara",
    "im_nicola", "jf_alpha", "jf_gongitsune", "jf_nezumi", "jf_tebukuro", "jm_kumo", "pf_dora", "pm_alex",
    "pm_santa", "zf_xiaobei", "zf_xiaoni", "zf_xiaoxiao", "zf_xiaoyi", "zm_yunjian", "zm_yunxi", "zm_yunxia",
    "zm_yunyang", "em_santa",
]
ACCENTS = {"a": "American", "b": "British", "e": "Spanish", "f": "French", "h": "Hindi", "i": "Italian",
           "j": "Japanese", "p": "Brazilian Portuguese", "z": "Mandarin"}
CULTURES = {"a": "en-US", "b": "en-GB", "e": "es-ES", "f": "fr-FR", "h": "hi-IN", "i": "it-IT", "j": "ja-JP",
            "p": "pt-BR", "z": "zh-CN"}

# sherpa-onnx only accepts a voices file holding exactly as many voices as the model has speakers, so the pack is
# stored in banks of SLOTS voices (bank 0 = pack voices 0-53, bank 1 = 54-107, ...), unused slots left silent.
SLOTS = len(BASE_NAMES)
MAX_LOADED_BANKS = 2   # each loaded bank keeps its own copy of the model in memory

_lock = threading.RLock()
_tts: Dict[int, Any] = {}       # bank number -> sherpa_onnx.OfflineTts
_tts_stamp = None               # PACK_BIN mtime the loaded banks were built from
_bases: Optional[List[array.array]] = None


def available() -> bool:
    try:
        import sherpa_onnx  # noqa: F401
    except Exception:
        return False
    return (MODEL_DIR / "model.onnx").exists() and (MODEL_DIR / "voices.bin").exists()


def base_info(name: str) -> Dict[str, str]:
    """'ff_siwis' -> Siwis, French, female."""
    code = name[:1]
    return {"id": name, "label": name.split("_", 1)[1].capitalize(), "accent": ACCENTS.get(code, "Other"),
            "culture": CULTURES.get(code, "en-US"), "gender": "Female" if name[1:2] == "f" else "Male"}


def list_bases() -> List[Dict[str, str]]:
    return [base_info(n) for n in BASE_NAMES]


def _load_bases() -> List[array.array]:
    global _bases
    if _bases is None:
        raw = array.array("f")
        data = (MODEL_DIR / "voices.bin").read_bytes()
        raw.frombytes(data)
        per = len(raw) // len(BASE_NAMES)
        if per * len(BASE_NAMES) != len(raw):
            raise RuntimeError("voices.bin does not split into %d voices" % len(BASE_NAMES))
        _bases = [raw[i * per:(i + 1) * per] for i in range(len(BASE_NAMES))]
    return _bases


def normalise_mix(mix: Dict[str, float]) -> Dict[str, float]:
    """Keep known base voices with a positive weight, scaled so the weights add up to 1."""
    clean = {k: float(v) for k, v in (mix or {}).items() if k in BASE_NAMES and float(v) > 0}
    total = sum(clean.values())
    if total <= 0:
        raise ValueError("A voice needs at least one base voice with a weight above 0.")
    return {k: round(v / total, 4) for k, v in clean.items()}


def blend(mix: Dict[str, float]) -> array.array:
    bases = _load_bases()
    mix = normalise_mix(mix)
    out = array.array("f", bytes(4 * len(bases[0])))
    for name, w in mix.items():
        vec = bases[BASE_NAMES.index(name)]
        for i in range(len(out)):
            out[i] += w * vec[i]
    return out


# -------------------------------------------------------------- the pack (starter voices + your mixes)
def load_pack() -> List[Dict[str, Any]]:
    if PACK_JSON.exists():
        return json.loads(PACK_JSON.read_text(encoding="utf-8"))
    return []


def describe_mix(mix: Dict[str, float]) -> str:
    parts = sorted(mix.items(), key=lambda kv: -kv[1])
    return " + ".join("%d%% %s (%s)" % (round(w * 100), base_info(n)["label"], base_info(n)["accent"]) for n, w in parts)


def accent_of(mix: Dict[str, float]) -> str:
    """The accents in the mix, strongest first: 'French', 'Hindi-British'."""
    order = []
    for n, _ in sorted(mix.items(), key=lambda kv: -kv[1]):
        a = base_info(n)["accent"]
        if a not in order:
            order.append(a)
    return "-".join(order[:2])


def save_pack(pack: List[Dict[str, Any]]) -> None:
    """Write the recipes and the blended vectors (in pack order) that the synthesizer loads."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with _lock:
        vecs = [blend(v["mix"]) for v in pack]
        per = len(_load_bases()[0])
        while len(vecs) % SLOTS:
            vecs.append(array.array("f", bytes(4 * per)))
        buf = array.array("f")
        for v in vecs:
            buf.extend(v)
        tmp_bin = PACK_BIN.with_suffix(".bin.tmp")
        tmp_bin.write_bytes(buf.tobytes())
        tmp_json = PACK_JSON.with_suffix(".json.tmp")
        tmp_json.write_text(json.dumps(pack, indent=1), encoding="utf-8")
        _tts.clear()                     # release the old banks before replacing the file
        for old in DATA_DIR.glob("kokoro_voices.bank*.bin"):
            try:
                old.unlink()
            except OSError:
                pass
        os.replace(tmp_bin, PACK_BIN)
        os.replace(tmp_json, PACK_JSON)


def bank_path(bank: int) -> Path:
    """One bank of SLOTS voices cut out of PACK_BIN (written on first use)."""
    path = DATA_DIR / ("kokoro_voices.bank%d.bin" % bank)
    if not path.exists() or path.stat().st_mtime < PACK_BIN.stat().st_mtime:
        size = SLOTS * len(_load_bases()[0]) * 4
        with open(PACK_BIN, "rb") as f:
            f.seek(bank * size)
            path.write_bytes(f.read(size))
    return path


def add_voice(name: str, mix: Dict[str, float], accent: str = "", notes: str = "") -> Dict[str, Any]:
    name = re.sub(r"\s+", " ", (name or "").strip())[:60]
    if not name:
        raise ValueError("Give the voice a name.")
    mix = normalise_mix(mix)
    pack = load_pack()
    if any(v["name"].lower() == name.lower() for v in pack):
        raise ValueError("There is already a voice called %s." % name)
    entry = {"name": name, "mix": mix, "accent": accent or accent_of(mix), "recipe": describe_mix(mix),
             "notes": notes, "made_by": "mixer"}
    save_pack(pack + [entry])
    return entry


def delete_voice(name: str) -> bool:
    pack = load_pack()
    keep = [v for v in pack if v["name"] != name]
    if len(keep) == len(pack):
        return False
    save_pack(keep)
    return True


def list_pack_voices() -> List[Dict[str, Any]]:
    """In the same shape as the Windows voices (LocalVoice), plus the recipe."""
    out = []
    for v in load_pack():
        code = max(v["mix"].items(), key=lambda kv: kv[1])[0][:1]
        out.append({"name": "kokoro:" + v["name"], "culture": CULTURES.get(code, "en-US"), "gender": "Female",
                    "age": "Adult", "description": "%s accent. %s" % (v["accent"], v["recipe"]),
                    "engine": "kokoro", "accent": v["accent"], "mix": v["mix"], "made_by": v.get("made_by", "")})
    return out


# -------------------------------------------------------------- speaking
def _make_tts(voices_path: Path):
    import sherpa_onnx
    lexicons = ",".join(str(MODEL_DIR / f) for f in ("lexicon-us-en.txt", "lexicon-zh.txt") if (MODEL_DIR / f).exists())
    kokoro = sherpa_onnx.OfflineTtsKokoroModelConfig(
        model=str(MODEL_DIR / "model.onnx"), voices=str(voices_path), tokens=str(MODEL_DIR / "tokens.txt"),
        data_dir=str(MODEL_DIR / "espeak-ng-data"), dict_dir=str(MODEL_DIR / "dict") if (MODEL_DIR / "dict").exists() else "",
        lexicon=lexicons)
    cfg = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(kokoro=kokoro, num_threads=max(1, min(4, (os.cpu_count() or 4) // 2)),
                                                provider="cpu"),
        max_num_sentences=1)
    return sherpa_onnx.OfflineTts(cfg)


def _wav_bytes(samples, rate: int) -> bytes:
    pcm = array.array("h", (int(max(-1.0, min(1.0, s)) * 32767) for s in samples))
    bio = io.BytesIO()
    with wave.open(bio, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return bio.getvalue()


def synthesize(text: str, voice_name: str, speed: float = 1.0) -> bytes:
    """voice_name is a pack voice ('kokoro:Name' or 'Name'). Returns WAV bytes."""
    global _tts_stamp
    name = voice_name[len("kokoro:"):] if voice_name.startswith("kokoro:") else voice_name
    text = (text or "").strip()
    if not text:
        return b""
    with _lock:
        pack = load_pack()
        ids = [i for i, v in enumerate(pack) if v["name"] == name]
        if not ids:
            raise ValueError("No Kokoro voice called %s." % name)
        stamp = PACK_BIN.stat().st_mtime if PACK_BIN.exists() else None
        if _tts_stamp != stamp:
            _tts.clear()
            _tts_stamp = stamp
        bank, slot = divmod(ids[0], SLOTS)
        if bank not in _tts:
            while len(_tts) >= MAX_LOADED_BANKS:
                _tts.pop(next(iter(_tts)))
            _tts[bank] = _make_tts(bank_path(bank))
        audio = _tts[bank].generate(text, sid=slot, speed=max(0.5, min(2.0, speed)))
    return _wav_bytes(audio.samples, audio.sample_rate)


_preview = {"key": None, "tts": None}


def preview(text: str, mix: Dict[str, float], speed: float = 1.0) -> bytes:
    """Speak with a mix that isn't saved yet. A new mix loads its own synthesizer (several seconds); trying other
    lines or speeds with the same mix reuses it and is quick."""
    mix = normalise_mix(mix)
    key = tuple(sorted(mix.items()))
    with _lock:
        if _preview["key"] != key:
            _preview.update(key=None, tts=None)
            vec = blend(mix)
            with tempfile.NamedTemporaryFile(suffix=".bin", delete=False) as f:
                f.write(vec.tobytes())
                f.write(bytes(4 * len(vec) * (SLOTS - 1)))   # the model insists on a full set of voices
                path = Path(f.name)
            try:
                _preview.update(key=key, tts=_make_tts(path))
            finally:
                try:
                    path.unlink()
                except OSError:
                    pass
        audio = _preview["tts"].generate((text or "Hi, this is how I sound.").strip(), sid=0,
                                         speed=max(0.5, min(2.0, speed)))
    return _wav_bytes(audio.samples, audio.sample_rate)


def warm_up() -> None:
    """Load the first bank in the background at start-up so the first reply isn't slow."""
    try:
        pack = load_pack()
        if available() and pack:
            synthesize("Hi.", pack[0]["name"])
    except Exception as exc:
        print("Kokoro warm-up failed: %s" % exc)
