(function (global) {
  "use strict";

  function isRecognitionSupported() {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  }

  const LANG_CODES = { "en-IN": "en-IN", "hi-IN": "hi-IN", "te-IN": "te-IN" };
  const INTERIM_SILENCE_MS = 600;

  // Starts one listening session. Handlers:
  //   onStart, onInterim(text), onResult(finalText), onError(code), onEnd
  function createRecognizer(lang, handlers) {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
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
        silenceTimer = setTimeout(() => {
          deliver();
          try { recognition.stop(); } catch (_) {}
        }, INTERIM_SILENCE_MS);
      }
    };

    recognition.onerror = (event) => {
      clearSilenceTimer();
      const code = (event && event.error) || "unknown";
      if (code === "aborted") return;
      errored = true;
      if (code === "no-speech" && (finalText || interimText).trim()) {
        errored = false;
        return;
      }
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

  // Natural realistic voice ONLY from the sidecar (/api/tts: edge-tts neural voices, then gTTS).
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
        player.onerror = null;
        player.onended = null;
        player.src = streamUrl;
        await player.play();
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
    speakNatural,
    primeAudio,
    stopPlayback
  };
})(typeof window !== "undefined" ? window : globalThis);
