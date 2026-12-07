# Privacy and terms

Last updated: December 6, 2026

## The short version

Balsada runs on your own computer. By default your chats, memories, diaries and voice never leave it.
Nothing goes online unless you turn on a feature that needs the internet, and each of those is listed below.

There are no Balsada accounts, no Balsada servers, no analytics, no ads and no tracking. The authors of
Balsada never receive your data, because Balsada has nowhere to send it.

## What stays on your computer

- **Chats, memories, diaries, companions and settings** are saved in a local SQLite database in the `data/`
  folder. You can read, edit and delete memories in the Memory panel.
- **Voice calls**: speech recognition and the voices (Kokoro) run on your computer.
- **The built-in model** (Muse Glimmer) and any local models you download run on your computer through
  llama.cpp, or through apps you already have such as Ollama or LM Studio.
- **Passwords, API keys and connector tokens** are encrypted with your operating system's per-user key
  (DPAPI on Windows). Balsada refuses to save them if it can't encrypt them.
- **Tool statistics**: Balsada counts how often its own tools succeed so the Memory panel can show them.
  These counts stay in the local database and are never sent anywhere.

## When Balsada goes online

Only for the things below, and only when you use them.

| Feature | What is sent | Where |
| --- | --- | --- |
| First start | Downloads of the default model and the llama.cpp engine. No personal data. | Hugging Face, GitHub |
| Downloading models | Your search words and the files you choose. No personal data. | Hugging Face |
| Cloud models (optional) | The chat you are having with that companion, sent with your own API key. | The provider you pick, for example OpenAI, Anthropic, Google, OpenRouter, Mistral, Groq or DeepSeek |
| Your Claude, ChatGPT or Gemini plan (optional) | The chat you are having with that companion, through that company's own command-line app. | Anthropic, OpenAI or Google |
| Web browsing and research (optional) | The searches and pages your companion opens. | DuckDuckGo and the sites it visits |
| Connectors (optional) | Only what the connector needs to do the job you asked for. | The service you connect: Gmail, Google, Notion, Slack, Spotify, GitHub, Reddit, Telegram or Discord |

Cloud models and connectors are off until you add a key or sign in. The Settings page warns you that a cloud
model sends that chat to the provider. Once data reaches one of these services, that service's own privacy
policy applies, not this one.

## Your data is yours

Everything Balsada saves is in files on your computer that you control. Delete the `data/` folder and it is
gone for good. Nobody can recover it for you, so back it up if it matters to you.

## Not a professional

Balsada is a companion for conversation, journaling, ideas and company. It is not a therapist, doctor,
lawyer or financial advisor, and it can be wrong. Don't rely on it for medical, legal, financial or crisis
advice. If you are in crisis, contact local emergency services or a crisis line in your country.

## Terms

Balsada is free and open source under the Apache License 2.0 (see `LICENSE`). It comes as is, without
warranty of any kind. Models, voices and services you use with it keep their own licenses and terms (see
`NOTICE`).

## Questions

Open an issue on the Balsada GitHub repository.
