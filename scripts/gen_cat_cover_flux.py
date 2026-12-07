"""
Batch-generates all 48 Balsada cat-cover themes as true 1408x224 full-width shallow banners
locally on the RTX 4050 GPU using Flux.2 Klein 4B (stable-diffusion.cpp Vulkan).

Outputs: %BALSADA_ART_DIR%\\Balsada-banner-screen-mockups\\cat-cover\\{num:02d}-{tid}.png
"""
import os
import sys
import time
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import gen_covers

SD_CLI = ROOT / "tools" / "sd-cpp-vk" / "sd-cli.exe"
# Design-tool folders, only needed to rebuild the theme art. Override with environment variables.
ART_DIR = Path(os.environ.get("BALSADA_ART_DIR") or Path.home() / "Downloads" / "Codex")
FLUX_DIR = Path(os.environ.get("BALSADA_FLUX_DIR") or Path.home() / "AppData" / "Local" / "hermes" / "models")
FLUX_MODEL = FLUX_DIR / 'flux-2-klein-4b-Q6_K.gguf'
VAE_MODEL = ROOT / "tools" / "sd-cpp-vk" / "flux2-vae.safetensors"
LLM_MODEL = FLUX_DIR / 'Qwen3VL-4B-Instruct-Q4_K_M.gguf'
COVERS_DIR = ROOT / "src" / "theme-art" / "covers"
OUT_DIR = ART_DIR / 'Balsada-banner-screen-mockups' / 'cat-cover'

W, H = 1408, 224
STEPS = 8


def build_prompt(name: str) -> str:
    return (
        f"Reframe this exact editorial illustration into a sleek ultra-wide horizontal header banner. "
        f"Preserve the exact same flat-vector illustration style, color palette, mood, and cat character(s) "
        f"from the reference without duplicating any cat. Extend the illustrated background, geometric shapes, "
        f"and warm textures smoothly all the way to the far left and far right edges. "
        f'Include crisp bold title typography reading "{name}" matching the reference font style. '
        f"Completely remove any small UI toolbar buttons like Chats, Notes, or Computer from the top edge. "
        f"Seamless edge to edge, clean graphic illustration, no vertical seams, no borders."
    )


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Clean up temporary test outputs if present
    for junk in ("41-seam-banner.png", "41-seam-outpaint.png", "41-seam-outpaint2.png", "41-seam-v3.png"):
        jp = OUT_DIR / junk
        if jp.exists():
            jp.unlink()

    env = os.environ.copy()
    env["GGML_VK_VISIBLE_DEVICES"] = "1"

    items = sorted(gen_covers.SPEC.items())
    total = len(items)
    t_start = time.time()

    for idx, (num, (tid, name, *_)) in enumerate(items, 1):
        out_path = OUT_DIR / f"{num:02d}-{tid}.png"
        if out_path.exists() and out_path.stat().st_size > 20_000:
            print(f"[{idx:02d}/{total}] SKIP (exists): {out_path.name}", flush=True)
            continue

        ref_path = COVERS_DIR / f"{tid}.webp"
        if not ref_path.exists():
            print(f"[{idx:02d}/{total}] MISSING REF: {ref_path}", flush=True)
            continue

        t0 = time.time()
        cmd = [
            str(SD_CLI),
            "--diffusion-model", str(FLUX_MODEL),
            "--vae", str(VAE_MODEL),
            "--llm", str(LLM_MODEL),
            "-r", str(ref_path),
            "-p", build_prompt(name),
            "--cfg-scale", "1.0",
            "--steps", str(STEPS),
            "-W", str(W),
            "-H", str(H),
            "--seed", str(4200 + num),
            "--offload-to-cpu",
            "--flash-attn", "off,diffusion=on",
            "-o", str(out_path),
        ]
        res = subprocess.run(cmd, env=env, capture_output=True, text=True)
        dt = time.time() - t0
        if res.returncode != 0 or not out_path.exists():
            print(f"[{idx:02d}/{total}] FAILED {out_path.name} ({dt:.1f}s): {res.stderr[-300:]}", flush=True)
        else:
            kb = out_path.stat().st_size / 1024
            elapsed = (time.time() - t_start) / 60
            print(f"[{idx:02d}/{total}] OK {out_path.name} ({kb:.0f} KB, {dt:.1f}s, total {elapsed:.1f}m)", flush=True)

    done = len(list(OUT_DIR.glob("*.png")))
    print(f"FINISHED: {done}/{total} cat-cover wide shallow banners generated in {(time.time() - t_start)/60:.1f} min.", flush=True)


if __name__ == "__main__":
    main()
