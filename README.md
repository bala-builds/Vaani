# Vaani

**Your voice. Your language. Your memory.**

Vaani is a voice-first personal memory assistant for **English (`en-IN`)**, **Hindi (`hi-IN`)**, and **Telugu (`te-IN`)** speakers. Save notes, manage named lists, track tasks, and ask back naturally—with **mandatory user confirmation before anything is saved** and **local-first IndexedDB storage**.

## Core Flow

`SPEAK → UNDERSTAND → REVIEW → CONFIRM → REMEMBER → ASK BACK`

1. **Choose your language:** English, हिंदी, or తెలుగు (all UI labels, examples, errors, and replies update from one translation table).
2. **Speak or type:** Tap the microphone (Web Speech API) or click a smart command suggestion / type manually.
3. **Review before saving:** Vaani shows the understood action, target store, and normalized items with **Confirm and save**, **Edit**, and **Cancel**. Nothing is saved until you confirm.
4. **Undo if needed:** Reverse the most recent saved operation with one click.
5. **Ask back across languages:** Save `"किराने की लिस्ट में दूध जोड़ो"` in Hindi and ask `"నా కిరాణా జాబితాలో ఏముంది"` in Telugu.

## Features

- **Three Memory Stores (IndexedDB):** Notes, Named Lists (Grocery, Shopping, College, Travel), and Tasks (with optional due date, 24h due time, pending/completed tabs, overdue indicator, and sorting).
- **Two-Layer Intelligence:**
  - **Cactus Needle 3 (`sidecar/server.py`):** Local Python sidecar for English grammar-constrained tool calling (`add_note`, `add_list_item`, `add_task`, `query_memory`) with no API keys required.
  - **JavaScript Multilingual Rule Parser (`web/parser.js`):** Handles Hindi, Telugu, and English fallback with multi-item normalization (`"bread, eggs and rice"`) and explicit rejection for unsupported or ambiguous commands.
- **Unified Memory Search:** Search across notes, lists, and tasks with category filters.
- **Data & Privacy Control:** Export all records to versioned JSON (`schemaVersion: 1`), preview and validate backups before importing, delete individual records, or clear all data.
- **Installable PWA & Themes:** Offline-capable app shell (`manifest.webmanifest`, `service-worker.js`) with Light, Dark, and System themes.
- **Landing Page:** First visit shows `web/landing.html` with a product overview and interactive sandbox; the workspace opens from **Launch Workspace** / **Get Started**, and repeat visits go straight to the app.

## Quick Start (Docker)

```bash
git clone <your-repo-url>
cd <repo-folder>
docker compose up --build
```

Open **http://localhost:8080** in **Google Chrome**. No secret keys are required to start: voice input, confirm-before-save, memory, and natural-voice replies all work keyless.

### Environment variables

| Variable | Required? | Default | What it does |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Optional | — | Turns on the **ask-anything assistant** (general questions + live Google Search grounding) and grounded answers over your saved records. Create a free key at https://aistudio.google.com, then run `GEMINI_API_KEY=your_key docker compose up --build` or put it in a git-ignored `.env` file. Without it, saving/searching still works and the UI says a key is needed for general Q&A. |
| `GEMINI_MODELS` | Optional | `gemini-3.5-flash-lite,gemini-3.8-flash` | Comma-separated Gemini model IDs tried in order for general Q&A and grounded memory answers. |
| `GEMINI_SEARCH_MODELS` | Optional | `gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-2.5-flash` | Comma-separated Gemini model IDs tried in order on `v1beta` with Google Search grounding for live questions (weather, news, scores, prices). |
| `TTS_ENGINES` | Optional | `elevenlabs,edge,gtts` | Voice engine order. Uses ElevenLabs when `ELEVENLABS_API_KEY` is set, falling back automatically to Microsoft neural voices (`edge-tts`) and `gTTS`. |
| `ELEVENLABS_API_KEY` | Optional | — | Enables ElevenLabs TTS when `elevenlabs` is included in `TTS_ENGINES`. |
| `ELEVENLABS_VOICE_ID` | Optional | `EXAVITQu4vr4xnSDxMaL` | Pre-made ElevenLabs voice ID used when `elevenlabs` is active. |

### Voices and the assistant

- **Natural voice, no key:** replies are spoken through the sidecar's streaming `/api/tts` using **`edge-tts`** (Microsoft neural voices: `en-IN-NeerjaExpressiveNeural`, `hi-IN-SwaraNeural`, `te-IN-ShrutiNeural`) first, with **`gTTS`** as an automatic fallback. Both `edge-tts` and `gTTS` are unofficial free routes with no uptime guarantee. There is **no browser `speechSynthesis` fallback**—if TTS endpoints are unavailable, the text reply stays visible with a clear translated text-only notice.
- **Ask anything + live search:** questions that are not a note, list, task, greeting, or navigation command go to Gemini (`/api/chat`). Live queries (weather, news, prices, scores, today/latest) use Google Search grounding. Saving still always goes through the confirm card—the assistant never saves anything by itself.
- **Speech recognition:** Chrome's Web Speech API with `en-IN` (800ms silence cutoff), `hi-IN`, and `te-IN` (1200ms silence cutoff), preserving captured interim text. Typing is always available below the mic.

## Run Tests

```bash
node tests/parser_smoke_test.js          # parser + storage tests, no dependencies
# Browser end-to-end (mobile 390px + desktop), uses a stub for Gemini and a scripted mic:
python tests/stub_server.py &            # sidecar on :8000 (pip install -r sidecar/requirements.txt fastapi uvicorn)
PORT=8099 node tests/static_proxy.js &   # serves web/ and proxies /api
PORT=8099 node tests/browser_e2e.js      # needs: npm i puppeteer-core, Google Chrome
```

## Honest Limits & Browser Notes

- **First-run model download:** On first startup, the `sidecar` container downloads Cactus Needle 3 weights into `cactus_cache`. The web UI remains usable immediately via the JavaScript fallback parser.
- **Voices use unofficial free endpoints:** gTTS and edge-tts can be rate-limited or change without notice. Text answers always show.
- **Speech recognition requires internet:** Chrome's `SpeechRecognition` sends audio to the browser's speech recognition provider. Vaani does not claim on-device speech privacy.
- **Browser & origin requirement:** Voice input requires Google Chrome served from `localhost` or `HTTPS`.
- **Offline behavior:** Previously saved IndexedDB records and the cached PWA shell work offline; voice recognition and uncached sidecar calls require connectivity.
- **Tasks are stored records only:** Overdue badges are visual indicators based on local time—there are no background push notifications or alarms.
