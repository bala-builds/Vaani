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

## Quick Start (Docker)

```bash
git clone <your-repo-url>
cd <repo-folder>
docker compose up --build
```

Open **http://localhost:8080** in **Google Chrome**. No secret keys are required.

## Run Tests

```bash
node tests/parser_smoke_test.js
```

## Honest Limits & Browser Notes

- **First-run model download:** On first startup, the `sidecar` container downloads Cactus Needle 3 weights into `cactus_cache`. The web UI remains usable immediately via the JavaScript fallback parser.
- **Speech recognition requires internet:** Chrome's `SpeechRecognition` sends audio to the browser's speech recognition provider. Vaani does not claim on-device speech privacy.
- **Browser & origin requirement:** Voice input requires Google Chrome served from `localhost` or `HTTPS`.
- **Offline behavior:** Previously saved IndexedDB records and the cached PWA shell work offline; voice recognition and uncached sidecar calls require connectivity.
- **Tasks are stored records only:** Overdue badges are visual indicators based on local time—there are no background push notifications or alarms.
