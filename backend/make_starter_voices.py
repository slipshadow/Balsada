"""
Builds Balsada's 100 starter Kokoro voices: the 29 female Kokoro v1.0 voices plus 71 blends across accents.

Every voice speaks a test line, and the local Parakeet speech recognizer writes down what it heard. A voice that
can't be understood (too many words wrong) is skipped and the next blend is tried, so the pack holds no broken
voices. Samples and a report go to data/kokoro_voice_check/.

    python backend/make_starter_voices.py            # build (keeps any voices you made in the mixer)
    python backend/make_starter_voices.py --samples  # also keep a WAV of every voice to listen to
"""
import argparse
import json
import random
import re
import sys
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kokoro_voices as kv  # noqa: E402

PARAKEET = Path.home() / ".paseo" / "models" / "local-speech" / "sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8"
TEST_LINE = "Good morning! I found a quiet place by the window, and the coffee is still warm."
MAX_WER = 0.30          # more than 30% of the words misheard = too hard to understand
TARGET = 100

# 71 names for the blends, from many places to match the accents.
NAMES = [
    "Amara", "Bianca", "Camille", "Dalia", "Elodie", "Farah", "Giulia", "Hana", "Ines", "Juliette", "Kavya", "Lucia",
    "Maren", "Noor", "Odette", "Priya", "Quinn", "Rosa", "Saoirse", "Talia", "Uma", "Valentina", "Wren", "Ximena",
    "Yara", "Zara", "Adele", "Beatriz", "Celeste", "Delphine", "Esme", "Flora", "Gemma", "Helena", "Ivy", "Jasmine",
    "Keiko", "Leila", "Meera", "Nadia", "Olivia", "Paloma", "Rania", "Sakura", "Tessa", "Ursula", "Vivienne",
    "Willa", "Xiu", "Yuki", "Zoe", "Ana", "Brigitte", "Chiara", "Daphne", "Elena", "Fiona", "Greta", "Harper",
    "Isla", "Jade", "Kira", "Luna", "Mei", "Nina", "Ophelia", "Pia", "Renata", "Sofia", "Tamsin", "Vera",
]


def female_bases():
    return [n for n in kv.BASE_NAMES if n[1] == "f"]


def candidates(rng):
    """Blends in a varied order: two-way and three-way, mostly across accents so new accents appear."""
    fem = female_bases()
    by_accent = {}
    for n in fem:
        by_accent.setdefault(n[0], []).append(n)
    out = []
    seen = set()
    for _ in range(4000):
        kind = rng.random()
        a = rng.choice(fem)
        others = [n for n in fem if n[0] != a[0]] if rng.random() < 0.8 else [n for n in fem if n != a]
        b = rng.choice(others)
        if kind < 0.45:
            w = rng.choice([0.5, 0.6, 0.7])
            mix = {a: w, b: round(1 - w, 2)}
        elif kind < 0.8:
            mix = {a: 0.75, b: 0.25}
        else:
            c = rng.choice([n for n in fem if n not in (a, b)])
            mix = {a: 0.5, b: 0.3, c: 0.2}
        key = tuple(sorted(mix.items()))
        if key in seen:
            continue
        seen.add(key)
        out.append(mix)
    return out


def make_recognizer():
    import sherpa_onnx
    return sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=str(PARAKEET / "encoder.int8.onnx"), decoder=str(PARAKEET / "decoder.int8.onnx"),
        joiner=str(PARAKEET / "joiner.int8.onnx"), tokens=str(PARAKEET / "tokens.txt"),
        model_type="nemo_transducer", num_threads=4)


def words(t):
    return re.findall(r"[a-z']+", t.lower())


def wer(ref, hyp):
    r, h = words(ref), words(hyp)
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1]))
            prev, d[j] = d[j], cur
    return d[len(h)] / max(1, len(r))


def resample_16k(samples, rate):
    if rate == 16000:
        return list(samples)
    step = rate / 16000.0
    return [samples[int(i * step)] for i in range(int(len(samples) / step))]


def check(tts, rec, sid):
    audio = tts.generate(TEST_LINE, sid=sid, speed=1.0)
    s = rec.create_stream()
    s.accept_waveform(16000, resample_16k(audio.samples, audio.sample_rate))
    rec.decode_stream(s)
    heard = s.result.text
    peak = max((abs(x) for x in audio.samples), default=0.0)
    return wer(TEST_LINE, heard), heard, audio, peak


def write_wav(path, audio):
    path.write_bytes(kv._wav_bytes(audio.samples, audio.sample_rate))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", action="store_true", help="keep a WAV of every voice")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()
    if not kv.available():
        sys.exit("Kokoro v1.0 not found in %s" % kv.MODEL_DIR)
    out = kv.DATA_DIR / "kokoro_voice_check"
    out.mkdir(parents=True, exist_ok=True)
    rec = make_recognizer()
    rng = random.Random(a.seed)

    mine = [v for v in kv.load_pack() if v.get("made_by") == "mixer"]   # keep voices made in the mixer
    pool = [{n: 1.0} for n in female_bases()] + candidates(rng)
    accepted, report, names = [], [], list(NAMES)
    batch = kv.SLOTS          # the model only loads full banks of voices
    i = 0
    while len(accepted) < TARGET and i < len(pool):
        chunk = pool[i:i + batch]
        i += batch
        # Write this batch as a temporary pack and check each voice.
        tmp = out / "batch.bin"
        import array
        buf = array.array("f")
        for m in chunk:
            buf.extend(kv.blend(m))
        buf.extend(array.array("f", bytes(4 * len(kv._load_bases()[0]) * (batch - len(chunk)))))
        tmp.write_bytes(buf.tobytes())
        tts = kv._make_tts(tmp)
        for sid, mix in enumerate(chunk):
            if len(accepted) >= TARGET:
                break
            err, heard, audio, peak = check(tts, rec, sid)
            single = len(mix) == 1
            name = kv.base_info(next(iter(mix)))["label"] if single else None
            ok = err <= MAX_WER and 0.05 < peak
            report.append({"mix": kv.describe_mix(kv.normalise_mix(mix)), "wer": round(err, 2), "heard": heard,
                           "kept": ok})
            print("%s %-60s wer %.2f  %s" % ("KEEP" if ok else "skip", kv.describe_mix(kv.normalise_mix(mix))[:60],
                                              err, heard[:60]), flush=True)
            if not ok:
                continue
            if not single:
                name = names.pop(0) if names else "Blend %d" % (len(accepted) + 1)
            m = kv.normalise_mix(mix)
            if any(e["name"] == name for e in accepted):      # two Doras, two Alphas: add the accent
                name = "%s (%s)" % (name, kv.accent_of(m))
            entry = {"name": name, "mix": m, "accent": kv.accent_of(m), "recipe": kv.describe_mix(m),
                     "notes": "starter voice; test line understood with %d%% words wrong" % round(err * 100),
                     "made_by": "starter"}
            accepted.append(entry)
            if a.samples:
                write_wav(out / ("%03d_%s.wav" % (len(accepted), re.sub(r"\W+", "_", name))), audio)
        del tts
        tmp.unlink()
    kv.save_pack(accepted + [v for v in mine if v["name"] not in {e["name"] for e in accepted}])
    (out / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    accents = {}
    for e in accepted:
        accents[e["accent"]] = accents.get(e["accent"], 0) + 1
    print("\n%d starter voices (+%d of yours). Checked %d, skipped %d." % (
        len(accepted), len(mine), len(report), sum(1 for r in report if not r["kept"])))
    for k, v in sorted(accents.items(), key=lambda kv_: -kv_[1]):
        print("  %3d  %s" % (v, k))


if __name__ == "__main__":
    main()
