import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

_WHISPER_MODEL = None


def has_pkg(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def list_local_voices() -> List[Dict[str, Any]]:
    """
    Lists installed Windows SAPI5 / OneCore local voices with zero cloud APIs.
    """
    ps_script = r"""
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices() | ForEach-Object {
    $info = $_.VoiceInfo
    [PSCustomObject]@{
        name = $info.Name
        culture = $info.Culture.Name
        gender = $info.Gender.ToString()
        age = $info.Age.ToString()
        description = $info.Description
        engine = "windows_sapi"
    }
}
$voices | ConvertTo-Json -Compress
"""
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=8,
        )
        raw = proc.stdout.strip()
        if raw:
            parsed = json.loads(raw)
            return [parsed] if isinstance(parsed, dict) else parsed
    except Exception:
        pass

    # Secondary fallback: SAPI.SpVoice COM object
    com_script = r"""
$v = New-Object -ComObject SAPI.SpVoice
$list = @()
foreach ($tok in $v.GetVoices()) {
    $list += [PSCustomObject]@{
        name = $tok.GetDescription()
        culture = "en-US"
        gender = "Unknown"
        age = "Adult"
        description = $tok.GetDescription()
        engine = "sapi_com"
    }
}
$list | ConvertTo-Json -Compress
"""
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", com_script],
            capture_output=True,
            text=True,
            timeout=8,
        )
        raw = proc.stdout.strip()
        if raw:
            parsed = json.loads(raw)
            return [parsed] if isinstance(parsed, dict) else parsed
    except Exception:
        pass
    return []


def synthesize_local_wav(
    text: str,
    voice_name: str = "",
    rate: float = 1.0,
    pitch: float = 1.0,
) -> bytes:
    """
    Synthesizes speech to a local WAV byte buffer using Windows native SAPI5
    (100% offline, zero API, works out of the box on Windows 10/11).
    Rate is mapped from 0.5..2.0 -> SAPI -6..+6.
    """
    clean_text = (text or "").strip()
    if not clean_text:
        return b""

    # Map 0.5..2.0 -> -6..+6 integer rate for System.Speech
    sapi_rate = max(-8, min(8, int(round((rate - 1.0) * 8))))

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        wav_path = tf.name
    with tempfile.NamedTemporaryFile(suffix=".txt", delete=False, mode="w", encoding="utf-8") as txtf:
        txtf.write(clean_text)
        txt_path = txtf.name

    try:
        escaped_voice = voice_name.replace("'", "''")
        escaped_wav = wav_path.replace("'", "''")
        escaped_txt = txt_path.replace("'", "''")

        # Use SSML if pitch != 1.0 so pitch customization works naturally
        pitch_pct = int(round((pitch - 1.0) * 30))
        pitch_str = f"+{pitch_pct}%" if pitch_pct >= 0 else f"{pitch_pct}%"

        ps_script = f"""
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voiceName = '{escaped_voice}'
if ($voiceName -ne '') {{
    try {{ $synth.SelectVoice($voiceName) }} catch {{}}
}}
$synth.Rate = {sapi_rate}
$synth.SetOutputToWaveFile('{escaped_wav}')
$text = Get-Content -Raw -Encoding UTF8 '{escaped_txt}'
if ({pitch_pct} -ne 0) {{
    $escaped = [System.Security.SecurityElement]::Escape($text)
    $ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><prosody pitch='{pitch_str}'>$escaped</prosody></speak>"
    try {{
        $synth.SpeakSsml($ssml)
    }} catch {{
        $synth.Speak($text)
    }}
}} else {{
    $synth.Speak($text)
}}
$synth.Dispose()
"""
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if os.path.exists(wav_path) and os.path.getsize(wav_path) > 44:
            return Path(wav_path).read_bytes()
        return b""
    finally:
        for p in (wav_path, txt_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass


def _convert_to_16k_wav(input_path: str, output_path: str) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return False
    proc = subprocess.run(
        [ffmpeg, "-y", "-i", input_path, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", output_path],
        capture_output=True,
        timeout=15,
    )
    return proc.returncode == 0 and os.path.exists(output_path)


def transcribe_local_audio(audio_bytes: bytes, filename: str = "mic.webm") -> Dict[str, Any]:
    """
    100% local, zero-API speech-to-text:
    1. If `faster_whisper` is installed, uses Whisper locally (CUDA if available, else CPU).
    2. Otherwise falls back to Windows built-in offline `System.Speech.Recognition`.
    """
    if not audio_bytes:
        return {"text": "", "engine": "none"}

    suffix = Path(filename).suffix or ".webm"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as raw_f:
        raw_f.write(audio_bytes)
        raw_path = raw_f.name
    wav_path = raw_path + ".wav"

    try:
        # Convert to 16kHz mono PCM WAV if needed
        target_wav = raw_path
        if suffix.lower() != ".wav":
            if _convert_to_16k_wav(raw_path, wav_path):
                target_wav = wav_path
        else:
            if _convert_to_16k_wav(raw_path, wav_path):
                target_wav = wav_path

        # Engine 1: faster-whisper (fast local CPU int8 so 100% of GPU VRAM stays free for Muse Glimmer)
        if has_pkg("faster_whisper"):
            global _WHISPER_MODEL
            from faster_whisper import WhisperModel  # type: ignore

            if _WHISPER_MODEL is None:
                _WHISPER_MODEL = WhisperModel("tiny.en", device="cpu", compute_type="int8")

            segments, _ = _WHISPER_MODEL.transcribe(target_wav, beam_size=1, vad_filter=False)
            text = " ".join(seg.text.strip() for seg in segments).strip()
            return {"text": text, "engine": "faster_whisper"}

        # Engine 2: Windows built-in offline Speech Recognition (zero external installs!)
        escaped_wav = target_wav.replace("'", "''")
        ps_script = f"""
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
$rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$rec.SetInputToWaveFile('{escaped_wav}')
$parts = @()
while ($true) {{
    $res = $rec.Recognize()
    if ($null -eq $res) {{ break }}
    if ($res.Text) {{ $parts += $res.Text }}
}}
$rec.Dispose()
($parts -join ' ').Trim()
"""
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=20,
        )
        text = proc.stdout.strip()
        return {
            "text": text,
            "engine": "windows_speech",
            "hint": "" if text else "Tip: Install `faster-whisper` for ultra-accurate offline voice recognition.",
        }
    finally:
        for p in (raw_path, wav_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass
