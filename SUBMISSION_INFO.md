# Vaani — Hackathon Submission Info

- **Project Name:** Vaani
- **Tagline:** Your voice. Your language. Your memory.
- **Category:** Voice-First Personal Productivity / Multilingual Local-First AI
- **Supported Languages:** English (`en-IN`), Hindi (`hi-IN`), Telugu (`te-IN`)
- **Tech Stack:**
  - Frontend: Plain HTML5, CSS3, Vanilla JavaScript, IndexedDB, Web Speech API (`SpeechRecognition` & `speechSynthesis`), PWA (`manifest.webmanifest`, `service-worker.js`)
  - Backend Sidecar: Python, FastAPI, Cactus Needle 3 (`cactus-compute`)
  - Deployment: Docker, Docker Compose, Nginx
- **Secret Keys Required:** None
- **Local Run Command:** `docker compose up --build` → `http://localhost:8080`
- **Automated Tests:** `node tests/parser_smoke_test.js` (21 parser tests + storage/validation tests)
