(function (global) {
  "use strict";

  function isRecognitionSupported() {
    return Boolean(global.SpeechRecognition || global.webkitSpeechRecognition);
  }

  function createRecognizer(lang, handlers) {
    const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
    if (!SpeechRec) {
      return null;
    }

    const recognition = new SpeechRec();
    recognition.lang = lang || "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onstart = () => handlers.onStart && handlers.onStart();
    recognition.onend = () => handlers.onEnd && handlers.onEnd();
    recognition.onresult = (event) => {
      const transcript =
        event.results && event.results[0] && event.results[0][0]
          ? event.results[0][0].transcript
          : "";
      handlers.onResult && handlers.onResult(transcript);
    };
    recognition.onerror = (event) => {
      handlers.onError && handlers.onError(event.error || "unknown");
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

  let currentAudio = null;

  function stopPlayback() {
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio = null;
      } catch (_) {}
    }
    if ("speechSynthesis" in global) {
      try {
        global.speechSynthesis.cancel();
      } catch (_) {}
    }
  }

  async function speakNatural(text, lang) {
    if (!text) return { spoken: false };
    stopPlayback();

    // 1. Prefer Gemini 3.8 realistic voice via /api/tts
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, lang }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudio = audio;
        audio.onended = () => URL.revokeObjectURL(url);
        audio.onerror = () => URL.revokeObjectURL(url);
        await audio.play();
        return { spoken: true, engine: "gemini-tts" };
      }
    } catch (_) {
      // Fall back to browser speechSynthesis below
    }

    // 2. Fallback to browser speechSynthesis if a matching voice exists
    return speakText(text, lang);
  }

  global.VaaniSpeech = {
    isRecognitionSupported,
    createRecognizer,
    speakText,
    speakNatural,
    stopPlayback
  };
})(typeof window !== "undefined" ? window : globalThis);
