# Balsada

**A cozy AI companion that lives on your desktop and runs on your own computer.**

Balsada is a warm, imaginative chat and voice companion for local models. After the first download there are no accounts and no subscriptions, and by default your chats never leave your computer. Optional extras such as cloud models, web browsing and connectors only go online when you turn them on. See [PRIVACY.md](PRIVACY.md) for exactly what goes where. It's made for conversation, journaling, ideas and company. It isn't a coding assistant.

Free and open source. Built with Electron, React and FastAPI.

## What it does
- **No hidden corporate layers or silent overrides.** Everything lives locally in plain SQLite (`data/`). You own your personas, prompts, memories, diaries, and settings — no cloud relationship-scoring engines, no hidden grudge files, no surprise server-side personality resets.
- **109 cozy themes.** Switch between 109 hand-crafted desktop looks instantly, from warm editorial banners to side-panel illustrated layouts.
- **Talk out loud.** Press **Call** for a hands-free voice call. You can interrupt mid-sentence and it stops to listen. Speech recognition and voices run locally.
- **Companions with personality.** Balsada, Maya and Octovia come ready to chat, each with its own voice and style. Make unlimited companions with the **+** button.
- **Sandboxed Computer & real browser.** Let your companion browse the web, research topics, draft notes, and organize files in its own sandboxed desktop workspace — with clear permissions you control.
- **Local image generation slot.** Connect your own local Flux / Forge / ComfyUI setup so your companion can generate images locally with zero cloud APIs.
- **Avatars you can dress up.** A plushie, a stylized portrait, a hologram, a voice orb, or your own idle and talking pictures. Pick colours, ears, accessories and backdrops. Lips sync to speech at 60 FPS.
- **Fits your screen your way.** Voice-only, side-by-side, or full-screen call, plus a phone-sized **Compact** mode and **Always on top**.
- **It remembers.** Memories and diaries are stored in a local SQLite database in `data/`.
- **Small tasks, with your OK.** Ask it to draft a note or a plan. It shows you an approval card before it saves anything.
- **100 voices and a voice mixer.** Kokoro voices with many accents. Blend up to 5 voices into your own (see below).
- **Use the models you already have.** Balsada finds Ollama (`:11434`), LM Studio (`:1234`), llama.cpp server (`:8080`), KoboldCpp (`:5001`), other OpenAI-compatible local servers, `.gguf` files, and Hugging Face models with LoRA adapters.

## What you need
- **Windows 10 or 11**
- **[Node.js](https://nodejs.org) 20 or newer** and **[Python](https://www.python.org) 3.11 or newer** (tick "Add Python to PATH" when installing)
- **About 12 GB free disk space** for the default model
- **16 GB RAM recommended.** The default model needs about 10 GB of free RAM or video memory. A GPU with Vulkan support makes replies much faster, but it isn't required.

Smaller computers can use a smaller model from Ollama or LM Studio instead. Pick it in the model drawer.

## Start it
1. Download this repo (green **Code** button → **Download ZIP**, then unzip it) or `git clone` it.
2. Double-click **`Start-Balsada.bat`**.

The first start installs the app's packages, builds the window, and downloads the default model (8.1 GB). A progress bar at the top shows the download. You can **Pause** and **Resume** it at any time, and it continues where it stopped, even after a restart.

Prefer a terminal?
```powershell
npm install
python -m pip install -r backend\requirements.txt
npm start
```

## The default model
Balsada ships with its own IQ2_XXS quantization of **Muse Glimmer 30B**, Meta's open-weight model (Apache-2.0). It was quantized with an importance matrix so the weights the companions rely on stay sharp, and it is smaller than the public builds so it fits on more computers. It also includes Balsada's own persona add-ons (LoRAs) for Maya, Octovia and Madelynn.

On first start Balsada downloads:
- `Muse-Glimmer-30B-IQ2_XXS.gguf` (8.1 GB) from the Balsada model repo. If that repo isn't set, Unsloth's public `UD-IQ2_XXS` build (10.7 GB) is used instead.
- **llama.cpp server**, the official Windows Vulkan build (39 MB), only if `llama-server.exe` isn't installed already.
- The **persona add-ons**, if the model repo has them.

Every file is checked against its SHA-256 before use, and the download stops if your disk would drop below 2 GB free. Files go to `%USERPROFILE%\Models\Balsada`. Change this with the `BALSADA_MODELS_DIR` environment variable. A model or `llama-server.exe` already in that folder is reused.

**For people building their own copy:** set `GLIMMER_REPO` in `backend/glimmer.py`, or the `BALSADA_GLIMMER_REPO` environment variable, to a Hugging Face repo that holds `Muse-Glimmer-30B-IQ2_XXS.gguf`, `maya/maya-lora.gguf`, `octovia/octovia-lora.gguf` and `madelynn/madelynn-lora.gguf`. Add-ons the repo doesn't have are skipped.

## Privacy: what goes online
- **First start:** model and llama.cpp downloads from Hugging Face and GitHub.
- **Web search, only when you or your companion use it:** searches go to DuckDuckGo.
- **Nothing else.** Chats, memories, diaries, voices and settings stay in the `data/` folder on your computer. Delete that folder to start fresh.

## Optional upgrades (all local)
- **Better speech recognition:** `pip install faster-whisper`
- **Run `.gguf` files without Ollama or LM Studio:** `pip install llama-cpp-python`
- **Hugging Face models with LoRAs:** `pip install torch transformers peft accelerate`

## Kokoro voices and the voice mixer
- **100 female starter voices with accents:** the 29 female voices of Kokoro v1.0 (American, British, Spanish, French, Hindi, Italian, Japanese, Brazilian Portuguese, Mandarin) plus 71 blends across accents. They appear in **Personas & Local Voice**, grouped by accent, as `kokoro:<name>`.
- **Voice mixer:** in the persona drawer, click **Mix a new voice**. Pick up to 5 voices, set how much of each with the sliders (or press **Surprise me**), type a test line and press **Preview**. Then name it and **Save**. You can also start from any saved voice to remix it. Saved voices are recipes in `data/kokoro_voices.json`; the blended voice file is `data/kokoro_voices.bin`.
- **Model:** Kokoro multi-lang v1.0 from the sherpa-onnx releases, in `%USERPROFILE%\Models\Kokoro\kokoro-multi-lang-v1_0` (or set `BALSADA_KOKORO_DIR`). Needs the `sherpa-onnx` Python package (`pip install sherpa-onnx`). Without it Balsada uses Windows voices.
- **Rebuild the starter pack:** `python backend/make_starter_voices.py --samples`. The local Parakeet recognizer reads back each voice, and voices it can't understand are swapped for other blends. Voices you made in the mixer are kept.
- Kokoro voices follow the persona **Speed** slider. **Pitch** applies to Windows voices only.

## License and credits
Balsada's code is under the [Apache License 2.0](LICENSE). It uses:
- **Muse Glimmer 30B** by Meta, Apache-2.0. Balsada's quantization and persona add-ons are derived from it.
- **llama.cpp**, MIT
- **Kokoro** voices, Apache-2.0, run with **sherpa-onnx**, Apache-2.0

See [NOTICE](NOTICE) for details.

Balsada is an independent hobby project. It is not affiliated with, endorsed by or connected to Meta. "Muse" and "Muse Glimmer" are names used by Meta. They appear here only to say which model Balsada is built on.
