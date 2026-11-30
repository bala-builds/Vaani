(function (global) {
  "use strict";

  const LANG_CODES = { "en-IN": "en-IN", "hi-IN": "hi-IN", "te-IN": "te-IN" };
  const SILENCE_CUTOFF_MS = { "en-IN": 800, "hi-IN": 1200, "te-IN": 1200 };

  let scribeEnabled = false;

  function setScribeEnabled(enabled) {
    scribeEnabled = Boolean(enabled);
  }

  function isRecognitionSupported() {
    const hasNativeOrMock = Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
    const hasMedia = Boolean(global.navigator && global.navigator.mediaDevices && global.navigator.mediaDevices.getUserMedia);
    return hasNativeOrMock || (scribeEnabled && hasMedia);
  }

  function mapDetectedLang(code) {
    const c = (code || "").toLowerCase();
    const map = [
      ["hi", "hi-IN"],
      ["te", "te-IN"],
      ["ta", "ta-IN"],
      ["kn", "kn-IN"],
      ["ml", "ml-IN"],
      ["mr", "mr-IN"],
      ["bn", "bn-IN"],
      ["gu", "gu-IN"],
      ["pa", "pa-IN"],
      ["or", "or-IN"],
      ["od", "or-IN"],
      ["as", "as-IN"],
      ["ur", "ur-IN"],
      ["ne", "ne-IN"],
      ["en", "en-IN"],
    ];
    for (const [prefix, bcp] of map) {
      if (c.startsWith(prefix)) return bcp;
    }
    return "";
  }

  function floatTo16BitBase64(floatBuf, inputRate, targetRate) {
    let samples = floatBuf;
    if (inputRate !== targetRate && inputRate > targetRate) {
      const ratio = inputRate / targetRate;
      const outLen = Math.floor(floatBuf.length / ratio);
      samples = new Float32Array(outLen);
      for (let i = 0; i < outLen; i += 1) {
        samples[i] = floatBuf[Math.floor(i * ratio)];
      }
    }
    const bytes = new Uint8Array(samples.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < samples.length; i += 1) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
  }

  // ElevenLabs Scribe v3 realtime WebSocket recognizer with constrained Indian-language detection.
  function createScribeRecognizer(lang, handlers) {
    let ws = null;
    let stream = null;
    let audioCtx = null;
    let processor = null;
    let source = null;
    let interimText = "";
    let detectedLang = "";
    let delivered = false;
    let stopped = false;

    function cleanup() {
      if (processor) {
        try { processor.disconnect(); } catch (_) {}
        processor = null;
      }
      if (source) {
        try { source.disconnect(); } catch (_) {}
        source = null;
      }
      if (audioCtx) {
        try { audioCtx.close(); } catch (_) {}
        audioCtx = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
        stream = null;
      }
      if (ws && ws.readyState <= 1) {
        try { ws.close(); } catch (_) {}
      }
      ws = null;
    }

    function deliver(text) {
      if (delivered) return;
      const clean = (text || interimText || "").trim();
      if (clean) {
        delivered = true;
        handlers.onResult && handlers.onResult(clean, detectedLang);
      }
    }

    return {
      async start() {
        try {
          const tokRes = await fetch("/api/scribe-token");
          if (!tokRes.ok) throw new Error("scribe_token_unavailable");
          const { token } = await tokRes.json();
          if (!token) throw new Error("scribe_token_missing");

          stream = await global.navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          });

          const AudioCtx = global.AudioContext || global.webkitAudioContext;
          audioCtx = new AudioCtx({ sampleRate: 16000 });
          if (audioCtx.state === "suspended") {
            await audioCtx.resume();
          }
          const actualRate = audioCtx.sampleRate || 16000;

          const primaryCode = (lang || "en-IN").split("-")[0].toLowerCase();
          const params = new URLSearchParams({
            model_id: "scribe_v3_live",
            audio_format: "pcm_16000",
            commit_strategy: "vad",
            vad_silence_threshold_secs: "1.0",
            include_language_detection: "true",
            language_code: primaryCode,
            token
          });
          ["en", "hi", "te", "ta", "bn", "mr"].forEach((code) => {
            if (code !== primaryCode) params.append("secondary_languages", code);
          });
          ws = new WebSocket("wss://api.elevenlabs.io/v1/speech-to-text/realtime?" + params.toString());

          ws.onopen = () => {
            if (stopped) { cleanup(); return; }
            handlers.onStart && handlers.onStart();
            source = audioCtx.createMediaStreamSource(stream);
            processor = audioCtx.createScriptProcessor(4096, 1, 1);
            processor.onaudioprocess = (ev) => {
              if (!ws || ws.readyState !== 1 || stopped) return;
              const pcm = floatTo16BitBase64(ev.inputBuffer.getChannelData(0), actualRate, 16000);
              ws.send(JSON.stringify({
                message_type: "input_audio_chunk",
                audio_base_64: pcm,
                commit: false,
                sample_rate: 16000
              }));
            };
            source.connect(processor);
            processor.connect(audioCtx.destination);
          };

          ws.onmessage = (ev) => {
            try {
              const msg = JSON.parse(ev.data);
              const type = msg.message_type || msg.type || "";
              const isCommitted =
                type === "committed_transcript" ||
                type === "committed_transcript_with_timestamps" ||
                type === "final_transcript_with_timestamps";
              const langCode = msg.language_code || msg.detected_language;
              if (isCommitted && langCode) {
                const mapped = mapDetectedLang(langCode);
                if (mapped) detectedLang = mapped;
              }
              if (type === "partial_transcript" && msg.text) {
                interimText = msg.text.trim();
                handlers.onInterim && handlers.onInterim(interimText);
              } else if (isCommitted && (msg.text || interimText)) {
                deliver(msg.text);
                stopped = true;
                cleanup();
                handlers.onEnd && handlers.onEnd();
              } else if (type === "error" || type === "invalid_request") {
                if (!delivered && interimText) {
                  deliver(interimText);
                } else if (!delivered) {
                  handlers.onError && handlers.onError("network");
                }
                stopped = true;
                cleanup();
                handlers.onEnd && handlers.onEnd();
              }
            } catch (_) {}
          };

          ws.onerror = () => {
            if (!delivered && interimText) deliver(interimText);
            else if (!delivered && !stopped) handlers.onError && handlers.onError("network");
            stopped = true;
            cleanup();
            handlers.onEnd && handlers.onEnd();
          };

          ws.onclose = () => {
            if (!delivered && interimText) deliver(interimText);
            cleanup();
            if (!stopped) {
              stopped = true;
              handlers.onEnd && handlers.onEnd();
            }
          };
        } catch (err) {
          cleanup();
          const name = (err && err.name) || "";
          const code = name === "NotAllowedError" ? "not-allowed" : name === "NotFoundError" ? "audio-capture" : "network";
          handlers.onError && handlers.onError(code);
          handlers.onEnd && handlers.onEnd();
        }
      },
      stop() {
        if (stopped) return;
        stopped = true;
        if (ws && ws.readyState === 1) {
          try {
            ws.send(JSON.stringify({
              message_type: "input_audio_chunk",
              audio_base_64: "",
              commit: true,
              sample_rate: 16000
            }));
          } catch (_) {}
        }
        if (!delivered && interimText) deliver(interimText);
        cleanup();
        handlers.onEnd && handlers.onEnd();
      }
    };
  }

  // Starts one listening session (ElevenLabs Scribe v3 when configured, else browser SpeechRecognition).
  function createRecognizer(lang, handlers) {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    const isNativeSpeechRec = Boolean(SpeechRec && /\[native code\]/.test(String(SpeechRec)));
    const hasMedia = Boolean(global.navigator && global.navigator.mediaDevices && global.navigator.mediaDevices.getUserMedia);

    // Use Scribe when enabled & real mic is available (keep non-native test mocks working in e2e).
    if (scribeEnabled && hasMedia && (isNativeSpeechRec || !SpeechRec)) {
      return createScribeRecognizer(lang, handlers);
    }

    if (!SpeechRec) {
      return null;
    }

    const recognition = new SpeechRec();
    recognition.lang = LANG_CODES[lang] || lang || "en-IN";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    let finalText = "";
    let interimText = "";
    let delivered = false;
    let errored = false;
    let started = false;
    let silenceTimer = null;

    function clearSilenceTimer() {
      if (silenceTimer) {
        clearTimeout(silenceTimer);
        silenceTimer = null;
      }
    }

    function deliver() {
      clearSilenceTimer();
      if (delivered) return;
      const text = (finalText || interimText || "").trim();
      if (text) {
        delivered = true;
        handlers.onResult && handlers.onResult(text);
      }
    }

    recognition.onstart = () => {
      started = true;
      handlers.onStart && handlers.onStart();
    };

    recognition.onresult = (event) => {
      let fin = "";
      let interim = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const r = event.results[i];
        const piece = r[0] ? r[0].transcript : "";
        if (r.isFinal) fin += piece + " ";
        else interim += piece;
      }
      if (fin.trim()) finalText = fin.trim();
      interimText = (fin + interim).trim();
      handlers.onInterim && handlers.onInterim(interimText);

      if (finalText && !interim) {
        deliver();
        try { recognition.stop(); } catch (_) {}
        return;
      }

      clearSilenceTimer();
      if (interimText) {
        const cutoffMs = SILENCE_CUTOFF_MS[lang] || 800;
        silenceTimer = setTimeout(() => {
          deliver();
          try { recognition.stop(); } catch (_) {}
        }, cutoffMs);
      }
    };

    recognition.onerror = (event) => {
      clearSilenceTimer();
      const code = (event && event.error) || "unknown";
      if ((finalText || interimText).trim()) {
        errored = false;
        deliver();
        return;
      }
      if (code === "aborted") return;
      errored = true;
      handlers.onError && handlers.onError(code);
    };

    recognition.onend = () => {
      clearSilenceTimer();
      if (!errored) deliver();
      if (!errored && !delivered && started) {
        handlers.onError && handlers.onError("no-speech");
      }
      handlers.onEnd && handlers.onEnd();
    };

    return recognition;
  }

  // Shared <audio> element primed on user tap so async replies play reliably.
  const player = typeof Audio !== "undefined" ? new Audio() : null;
  let primed = false;
  let playToken = 0;
  const SILENT_WAV =
    "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

  function primeAudio() {
    if (!player || primed) return;
    primed = true;
    try {
      player.src = SILENT_WAV;
      const p = player.play();
      if (p && p.catch) p.catch(() => { primed = false; });
    } catch (_) {
      primed = false;
    }
  }

  function stopPlayback() {
    playToken += 1;
    if (player) {
      try { player.pause(); } catch (_) {}
    }
  }

  // Natural realistic voice ONLY from the sidecar (/api/tts).
  // Never falls back to the robotic browser speechSynthesis voice.
  async function speakNatural(text, lang) {
    if (!text || !player) return { spoken: false };
    stopPlayback();
    const token = playToken;

    if (text.length <= 1500) {
      try {
        const streamUrl =
          "/api/tts?lang=" +
          encodeURIComponent(lang || "en-IN") +
          "&text=" +
          encodeURIComponent(text);
        await new Promise((resolve, reject) => {
          const cleanup = () => {
            player.removeEventListener("playing", onPlaying);
            player.removeEventListener("error", onError);
          };
          const onPlaying = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error("stream_error")); };
          player.addEventListener("playing", onPlaying, { once: true });
          player.addEventListener("error", onError, { once: true });
          player.onended = null;
          player.src = streamUrl;
          const p = player.play();
          if (p && p.catch) p.catch((e) => { cleanup(); reject(e); });
        });
        if (token !== playToken) return { spoken: true, engine: "cancelled" };
        return { spoken: true, engine: "sidecar-tts-stream" };
      } catch (_) {
        if (token !== playToken) return { spoken: true, engine: "cancelled" };
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, lang }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const blob = await res.blob();
        if (token !== playToken) return { spoken: true, engine: "cancelled" };
        const url = URL.createObjectURL(blob);
        player.onerror = null;
        player.onended = () => URL.revokeObjectURL(url);
        player.src = url;
        await player.play();
        return { spoken: true, engine: res.headers.get("X-TTS-Engine") || "sidecar-tts" };
      }
    } catch (_) {
      // Sidecar TTS unavailable: stay text-only rather than using robotic browser voice
    }

    return { spoken: false };
  }

  global.VaaniSpeech = {
    isRecognitionSupported,
    createRecognizer,
    setScribeEnabled,
    speakNatural,
    primeAudio,
    stopPlayback
  };
})(typeof window !== "undefined" ? window : globalThis);
