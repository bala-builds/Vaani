(function (global) {
  "use strict";

  function isRecognitionSupported() {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  }

  const LANG_CODES = { "en-IN": "en-IN", "hi-IN": "hi-IN", "te-IN": "te-IN" };

  // Starts one listening session. Handlers:
  //   onStart, onInterim(text), onResult(finalText), onError(code), onEnd
  // Chrome (especially on Android) sometimes ends a session without marking the
  // last phrase final. We keep the best interim text and deliver it on end, so
  // a spoken sentence is never silently dropped.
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

    function deliver() {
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
        // Complete phrase: stop now so the UI reacts immediately.
        try { recognition.stop(); } catch (_) {}
      }
    };
    recognition.onerror = (event) => {
      const code = (event && event.error) || "unknown";
      if (code === "aborted") return; // user pressed stop
      errored = true;
      // A partial phrase heard before the error is still worth using.
      if (code === "no-speech" || code === "network") {
        if ((finalText || interimText).trim() && code !== "network") {
          errored = false;
          return;
        }
      }
      handlers.onError && handlers.onError(code);
    };
    recognition.onend = () => {
      if (!errored) deliver();
      if (!errored && !delivered && started) {
        handlers.onError && handlers.onError("no-speech");
      }
      handlers.onEnd && handlers.onEnd();
    };

    return recognition;
  }

  function findMatchingVoice(lang) {
    if (!("speechSynthesis" in global)) return null;
    const voices = global.speechSynthesis.getVoices() || [];
    if (voices.length === 0) return null;

    const exact = voices.find((v) => v.lang && v.lang.toLowerCase() === lang.toLowerCase());
    if (exact) return exact;

    const prefix = lang.split("-")[0].toLowerCase();
    return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(prefix)) || null;
  }

  function speakText(text, lang) {
    if (!("speechSynthesis" in global) || !text) {
      return { spoken: false };
    }
    const voice = findMatchingVoice(lang);
    if (!voice) {
      // Honest fallback: no matching voice available, so text-only reply
      return { spoken: false };
    }

    try {
      global.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = 0.98;
      global.speechSynthesis.speak(utterance);
      return { spoken: true, voiceName: voice.name };
    } catch (_) {
      return { spoken: false };
    }
  }

  // One shared <audio> element. Mobile browsers only allow audio.play() on an
  // element that was first started from a tap, so primeAudio() runs on the
  // first mic/send tap; later replies (after network calls) can then play.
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
    if ("speechSynthesis" in global) {
      try { global.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  // Natural voice from the sidecar (/api/tts: gTTS, then edge-tts). Browser
  // speechSynthesis is used only if the sidecar is unreachable.
  async function speakNatural(text, lang) {
    if (!text) return { spoken: false };
    stopPlayback();
    const token = playToken;

    if (player) {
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
          player.onended = () => URL.revokeObjectURL(url);
          player.src = url;
          await player.play();
          return { spoken: true, engine: res.headers.get("X-TTS-Engine") || "sidecar-tts" };
        }
      } catch (_) {
        // fall through to the browser voice
      }
    }

    return speakText(text, lang);
  }

  global.VaaniSpeech = {
    isRecognitionSupported,
    createRecognizer,
    speakText,
    speakNatural,
    primeAudio,
    stopPlayback
  };
})(typeof window !== "undefined" ? window : globalThis);
