(function (global) {
  "use strict";

  const APP_TARGETS = {
    youtube: { name: "YouTube", url: "https://www.youtube.com" },
    whatsapp: { name: "WhatsApp", url: "https://wa.me/" },
    maps: { name: "Google Maps", url: "https://maps.google.com" },
    "google maps": { name: "Google Maps", url: "https://maps.google.com" },
    google: { name: "Google", url: "https://www.google.com" },
    gmail: { name: "Gmail", url: "https://mail.google.com" },
    calendar: { name: "Google Calendar", url: "https://calendar.google.com" },
    spotify: { name: "Spotify", url: "https://open.spotify.com" },
    translate: { name: "Google Translate", url: "https://translate.google.com" },
    instagram: { name: "Instagram", url: "https://www.instagram.com" },
    github: { name: "GitHub", url: "https://github.com" }
  };

  function matchOpenCommand(targetRaw) {
    const t = (targetRaw || "").toLowerCase().trim();
    if (!t) return null;
    if (/^(?:notes?|नोट्स?|నోట్స్)$/.test(t)) return { action: "open_view", view: "notes" };
    if (/^(?:lists?|लिस्ट|జాబితాలు)$/.test(t)) return { action: "open_view", view: "lists" };
    if (/^(?:tasks?|टास्क|कार्य|పనులు)$/.test(t)) return { action: "open_view", view: "tasks" };
    if (/^(?:memory|search|मेमोरी|జ్ఞాపకం)$/.test(t)) return { action: "open_view", view: "memory" };
    if (/^(?:settings?|सेटिंग्स|సెట్టింగ్స్)$/.test(t)) return { action: "open_view", view: "settings" };
    if (/^(?:data|privacy|backup|डेटा|డేటా)$/.test(t)) return { action: "open_view", view: "data" };
    if (/^(?:dark\s*mode|dark\s*theme|डार्क\s*मोड|డార్క్\s*మోడ్)$/.test(t)) return { action: "set_theme", theme: "dark" };
    if (/^(?:light\s*mode|light\s*theme|लाइट\s*मोड|లైట్\s*మోడ్)$/.test(t)) return { action: "set_theme", theme: "light" };
    if (APP_TARGETS[t]) {
      return { action: "open_app", appName: APP_TARGETS[t].name, url: APP_TARGETS[t].url };
    }
    return { action: "open_app", appName: targetRaw.trim(), url: "" };
  }

  const LIST_ALIASES = {
    grocery: [
      "grocery", "groceries", "kirana", "ration",
      "किराना", "किराने", "राशन", "सब्जी",
      "కిరాణా", "సరుకులు", "కిరాణా సరుకులు"
    ],
    shopping: ["shopping", "शॉपिंग", "खरीदारी", "షాపింగ్"],
    college: ["college", "school", "कॉलेज", "కాలేజ్", "కళాశాల"],
    travel: ["travel", "trip", "packing", "यात्रा", "సఫర్", "ప్రయాణం"],
    todo: ["todo", "to-do", "टू-डू"]
  };

  function canonicalizeListName(rawName, lang) {
    const cleaned = (rawName || "")
      .replace(/^(my|the|a|मेरी|मेरा|मेरे|నా|ఒక)\s+/i, "")
      .replace(/\s*(list|लिस्ट|सूची|జాబితా|లిస్ట్|లిస్టు)$/i, "")
      .trim()
      .toLowerCase();

    for (const [key, aliases] of Object.entries(LIST_ALIASES)) {
      if (aliases.some((alias) => cleaned === alias.toLowerCase() || cleaned.includes(alias.toLowerCase()))) {
        const display =
          key === "grocery" && global.VaaniI18n
            ? global.VaaniI18n.t(lang || "en-IN", "groceryCanonicalName")
            : key.charAt(0).toUpperCase() + key.slice(1);
        return { listKey: key, listDisplay: display };
      }
    }

    const fallback = cleaned || "general";
    return {
      listKey: fallback,
      listDisplay: fallback.charAt(0).toUpperCase() + fallback.slice(1)
    };
  }

  function normalizeItems(rawText) {
    if (!rawText) return [];
    return rawText
      .replace(/\s+(?:and|or|&|और|तथा|व|మరియు|ఇంకా)\s+/gi, ",")
      .split(/[,،]+/)
      .map((s) => s.trim())
      .map((s) => s.replace(/^(some|a|an|the)\s+/i, "").trim())
      .filter(Boolean);
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function formatDateISO(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function resolveRelativeDate(token, baseDate) {
    const now = baseDate ? new Date(baseDate) : new Date();
    const low = (token || "").toLowerCase().trim();
    if (low === "today" || low === "tonight" || low === "आज" || low === "ఈరోజు") {
      return formatDateISO(now);
    }
    if (low === "tomorrow" || low === "कल" || low === "రేపు") {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      return formatDateISO(d);
    }
    if (low === "परसों" || low === "ఎల్లుండి") {
      const d = new Date(now);
      d.setDate(d.getDate() + 2);
      return formatDateISO(d);
    }
    const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const idx = weekdays.indexOf(low.replace(/^on\s+/, "").replace(/^next\s+/, ""));
    if (idx !== -1) {
      const d = new Date(now);
      const diff = (idx - d.getDay() + 7) % 7 || 7;
      d.setDate(d.getDate() + diff);
      return formatDateISO(d);
    }
    return "";
  }

  function normalizeTime24(hourStr, minStr, meridiem) {
    let h = parseInt(hourStr, 10);
    const m = minStr ? parseInt(minStr, 10) : 0;
    if (Number.isNaN(h)) return "";
    const mer = (meridiem || "").toLowerCase();
    if (mer === "pm" || mer === "शाम" || mer === "రాత్రి" || mer === "సాయంత్రం") {
      if (h < 12) h += 12;
    } else if (mer === "am" || mer === "सुबह" || mer === "ఉదయం") {
      if (h === 12) h = 0;
    }
    return `${pad2(h)}:${pad2(m)}`;
  }

  function extractEnglishTaskDetails(text, baseDate) {
    let working = text.trim();
    let dueDate = "";
    let dueTime = "";

    // Extract time like "at 6 pm" or "at 10:30 am"
    const timeMatch = working.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (timeMatch) {
      dueTime = normalizeTime24(timeMatch[1], timeMatch[2], timeMatch[3]);
      working = (working.slice(0, timeMatch.index) + " " + working.slice(timeMatch.index + timeMatch[0].length)).trim();
    }

    // Extract relative date or weekday
    const dateMatch = working.match(/\b(today|tomorrow|tonight|(?:on\s+|next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i);
    if (dateMatch) {
      dueDate = resolveRelativeDate(dateMatch[1], baseDate);
      working = (working.slice(0, dateMatch.index) + " " + working.slice(dateMatch.index + dateMatch[0].length)).trim();
    }

    working = working.replace(/^(?:to\s+)/i, "").replace(/[\s,]+$/, "").replace(/^[\s,]+/, "").trim();
    return { title: working, dueDate, dueTime };
  }

  function parseEnglish(text, baseDate) {
    const clean = text.replace(/[.!]+$/, "").trim();
    const lower = clean.toLowerCase();

    // 0. Greeting & Open app/view/theme
    if (/^(?:hi|hello|hey|namaste|good\s+(?:morning|afternoon|evening)|hi\s+vaani|hello\s+vaani)$/i.test(lower)) {
      return { action: "greet" };
    }
    let openMatch = clean.match(/^(?:open|launch|go\s+to|switch\s+to)\s+(?:my\s+)?(.+)$/i);
    if (openMatch) {
      const target = matchOpenCommand(openMatch[1]);
      if (target) return target;
    }

    // 1. Query memory
    let m = clean.match(/^(?:what(?:'s| is)\s+(?:on|in)\s+(?:my\s+)?(.+?)\s+list|show\s+(?:my\s+)?(.+?)\s+list|read\s+(?:my\s+)?(.+?)\s+list)\??$/i);
    if (m) {
      const listRaw = m[1] || m[2] || m[3];
      const { listKey, listDisplay } = canonicalizeListName(listRaw, "en-IN");
      return { action: "query", scope: "lists", listKey, listDisplay, queryText: "" };
    }

    if (/^(?:what\s+are\s+my\s+tasks|show\s+(?:my\s+)?tasks|my\s+tasks|what\s+do\s+i\s+have\s+to\s+do)\??$/i.test(lower)) {
      return { action: "query", scope: "tasks", listKey: "", listDisplay: "", queryText: "" };
    }

    if (/^(?:what\s+are\s+my\s+notes|show\s+(?:my\s+)?notes|my\s+notes|read\s+(?:my\s+)?notes)\??$/i.test(lower)) {
      return { action: "query", scope: "notes", listKey: "", listDisplay: "", queryText: "" };
    }

    m = clean.match(/^(?:what\s+is\s+my\s+(.+)|do\s+i\s+have\s+(?:anything|any\s+note|any\s+task|anything\s+saved)\s+(?:about|for|on)\s+(.+)|what\s+do\s+i\s+have\s+(?:about|for|on)\s+(.+)|find\s+(.+))\??$/i);
    if (m) {
      const q = (m[1] || m[2] || m[3] || m[4] || "").replace(/\?$/, "").trim();
      if (q) {
        return { action: "query", scope: "all", listKey: "", listDisplay: "", queryText: q };
      }
    }

    // 2. Add to list: "Add milk to my grocery list" or "Add bread, eggs and rice to grocery"
    m = clean.match(/^(?:add|put|save)\s+(.+?)\s+(?:to|in|into|on)\s+(?:my\s+)?(.+?)(?:\s+list)?$/i);
    if (m) {
      const items = normalizeItems(m[1]);
      const targetRaw = m[2].trim();
      const isKnownList = /list$/i.test(clean) || Object.values(LIST_ALIASES).some((arr) => arr.includes(targetRaw.toLowerCase()));
      if (items.length > 0 && isKnownList) {
        const { listKey, listDisplay } = canonicalizeListName(targetRaw, "en-IN");
        return { action: "add_list_item", listKey, listDisplay, items };
      }
    }

    // 3. Add task: "Remind me to call Ramesh tomorrow at 6 pm" / "Tomorrow at 10 AM, visit the bank" / "Submit my assignment on Monday"
    m = clean.match(/^(?:remind\s+me\s+to|add\s+(?:a\s+)?task(?:\s+to)?|create\s+(?:a\s+)?task(?:\s+to)?|task:|todo:)\s+(.+)$/i);
    if (m) {
      const { title, dueDate, dueTime } = extractEnglishTaskDetails(m[1], baseDate);
      if (title) {
        return { action: "add_task", description: title, dueDate, dueTime };
      }
    }

    if (/^(?:tomorrow|today|next\s+\w+|on\s+\w+)\b/i.test(clean) || /\b(?:submit|call|visit|pay|attend|finish)\b/i.test(lower)) {
      const { title, dueDate, dueTime } = extractEnglishTaskDetails(clean, baseDate);
      if (title && (dueDate || dueTime)) {
        return { action: "add_task", description: title, dueDate, dueTime };
      }
    }

    // 4. Add note
    m = clean.match(/^(?:note:|save\s+(?:a\s+)?note(?:\s+that)?|remember(?:\s+that)?|take\s+a\s+note(?:\s+that)?|save\s+this\s+address:?)\s*(.+)$/i);
    if (m && m[1].trim()) {
      return { action: "add_note", content: m[1].trim() };
    }
    if (/^my\s+.+\s+is\s+(?:on|at|in)\s+.+$/i.test(lower)) {
      return { action: "add_note", content: clean };
    }

    // 5. General assistant question or creative request ("write...", "create...", "calculate...", "...")
    if (/\?$/.test(text) || /^(?:what|who|where|when|why|how|which|can\s+you|could\s+you|tell\s+me|explain|define|write|create|draft|generate|make|help\s+me|calculate|summarize|translate)\b/i.test(lower)) {
      return { action: "ask_assistant", question: text };
    }

    // 6. Ambiguous vs Unsupported
    if (/^(?:do\s+something|something|help|college|grocery|notes?|tasks?|lists?)\b/i.test(lower) || /\bdo\s+something\s+with\b/i.test(lower)) {
      return { action: "reject", reason: "ambiguous" };
    }

    return { action: "reject", reason: "unsupported" };
  }

  function parseHindi(text, baseDate) {
    const clean = text.replace(/[।.]+$/, "").trim();

    if (/^(?:नमस्ते|नमस्कार|हाय|हेलो|हेल्लो|प्रणाम)(?:\s+वाणी)?$/.test(clean)) {
      return { action: "greet" };
    }
    let hiOpen = clean.match(/^(.+?)\s+(?:खोलो|खोलें|चालू\s+करो)$/);
    if (hiOpen) {
      const target = matchOpenCommand(hiOpen[1]);
      if (target) return target;
    }

    // 1. Query list
    let m = clean.match(/^(?:मेरी\s+|मेरे\s+)?(.+?)\s+(?:की\s+|के\s+)?(?:लिस्ट|सूची)\s*(?:में\s+क्या\s+है|दिखाओ|बताओ|पढ़ो)\s*[?]?$/);
    if (m) {
      const { listKey, listDisplay } = canonicalizeListName(m[1], "hi-IN");
      return { action: "query", scope: "lists", listKey, listDisplay, queryText: "" };
    }

    if (/^(?:मेरे\s+)?(?:टास्क|कार्य|काम)\s*(?:क्या\s+हैं|दिखाओ|बताओ)\s*[?]?$/.test(clean)) {
      return { action: "query", scope: "tasks", listKey: "", listDisplay: "", queryText: "" };
    }

    if (/^(?:मेरे\s+)?नोट्स?\s*(?:क्या\s+हैं|दिखाओ|बताओ)\s*[?]?$/.test(clean)) {
      return { action: "query", scope: "notes", listKey: "", listDisplay: "", queryText: "" };
    }

    m = clean.match(/^(.+?)\s+के\s+बारे\s+में\s+(?:क्या\s+है|कुछ\s+सेव\s+है)\s*[?]?$/);
    if (m && m[1].trim()) {
      return { action: "query", scope: "all", listKey: "", listDisplay: "", queryText: m[1].trim() };
    }

    // 2. Add to list: "किराने की लिस्ट में दूध जोड़ो"
    m = clean.match(/^(?:मेरी\s+|मेरे\s+)?(.+?)\s+(?:की\s+|के\s+)?(?:लिस्ट|सूची)\s+में\s+(.+?)\s+(?:जोड़ो|जोड़ें|डालो|डालें|लिखो|सेव\s+करो)$/);
    if (m) {
      const { listKey, listDisplay } = canonicalizeListName(m[1], "hi-IN");
      const items = normalizeItems(m[2]);
      if (items.length > 0) {
        return { action: "add_list_item", listKey, listDisplay, items };
      }
    }

    // 3. Add task
    m = clean.match(/^(?:टास्क|कार्य)\s*(?:जोड़ो|जोड़ें|लिखो)[:\s]+(.+)$/);
    if (m && m[1].trim()) {
      return { action: "add_task", description: m[1].trim(), dueDate: "", dueTime: "" };
    }
    m = clean.match(/^(?:मुझे\s+)?(.+?)\s+(?:की\s+)?याद\s+(?:दिलाओ|दिलाएं)$/);
    if (m && m[1].trim()) {
      const timeMatch = m[1].match(/^(कल|आज|परसों)\s*(?:(सुबह|शाम|दोपहर|रात)\s*)?(?:(\d{1,2})\s*बजे\s*)?(.+)$/);
      if (timeMatch) {
        const dueDate = resolveRelativeDate(timeMatch[1], baseDate);
        const dueTime = timeMatch[3] ? normalizeTime24(timeMatch[3], "0", timeMatch[2] || "") : "";
        return { action: "add_task", description: timeMatch[4].trim(), dueDate, dueTime };
      }
      return { action: "add_task", description: m[1].trim(), dueDate: "", dueTime: "" };
    }

    // 4. Add note
    m = clean.match(/^(?:नोट\s*(?:लिखो|लिखें|सेव\s+करो|सेव\s+करें|बनाओ)|याद\s+रखना\s*(?:कि)?)\s*[:\s]*(.+)$/);
    if (m && m[1].trim()) {
      return { action: "add_note", content: m[1].trim() };
    }

    // 5. General assistant question in Hindi
    if (/[?]$/.test(text) || /(?:क्या|कौन|कब|कहाँ|क्यों|कैसे|कितना|कितने|बताओ|बताइए|समझाओ)/.test(text)) {
      return { action: "ask_assistant", question: text };
    }

    return { action: "reject", reason: "unsupported" };
  }

  function parseTelugu(text, baseDate) {
    const clean = text.replace(/[।.]+$/, "").trim();

    if (/^(?:నమస్కారం|నమస్తే|హాయ్|హలో)(?:\s+వాణి)?$/.test(clean)) {
      return { action: "greet" };
    }
    let teOpen = clean.match(/^(.+?)\s+(?:తెరువు|తెరవండి|ఓపెన్\s+చేయి)$/);
    if (teOpen) {
      const target = matchOpenCommand(teOpen[1]);
      if (target) return target;
    }

    // 1. Query list: "నా కిరాణా జాబితాలో ఏముంది"
    let m = clean.match(/^(?:నా\s+)?(.+?)\s+(?:జాబితాలో|లిస్టులో|లిస్ట్‌లో)\s+(?:ఏముంది|ఏమి\s+ఉంది|చూపించు|చెప్పు)\s*[?]?$/);
    if (m) {
      const { listKey, listDisplay } = canonicalizeListName(m[1], "te-IN");
      return { action: "query", scope: "lists", listKey, listDisplay, queryText: "" };
    }

    if (/^(?:నా\s+)?(?:పనులు|టాస్క్‌లు|టాస్కులు)\s*(?:ఏమిటి|ఏమున్నాయి|చూపించు|చెప్పు)\s*[?]?$/.test(clean)) {
      return { action: "query", scope: "tasks", listKey: "", listDisplay: "", queryText: "" };
    }

    if (/^(?:నా\s+)?(?:నోట్స్|నోట్లు)\s*(?:ఏమిటి|ఏమున్నాయి|చూపించు|చెప్పు)\s*[?]?$/.test(clean)) {
      return { action: "query", scope: "notes", listKey: "", listDisplay: "", queryText: "" };
    }

    m = clean.match(/^(.+?)\s+గురించి\s+(?:ఏమైనా\s+ఉందా|ఏముంది|చెప్పు)\s*[?]?$/);
    if (m && m[1].trim()) {
      return { action: "query", scope: "all", listKey: "", listDisplay: "", queryText: m[1].trim() };
    }

    // 2. Add to list
    m = clean.match(/^(?:నా\s+)?(.+?)\s+(?:జాబితాలో|లిస్టులో|లిస్ట్‌లో)\s+(.+?)\s+(?:చేర్చు|జోడించు|కలుపు|పెట్టు|వేయి|సేవ్\s+చేయి)$/);
    if (m) {
      const { listKey, listDisplay } = canonicalizeListName(m[1], "te-IN");
      const items = normalizeItems(m[2]);
      if (items.length > 0) {
        return { action: "add_list_item", listKey, listDisplay, items };
      }
    }

    // 3. Add task
    m = clean.match(/^(?:టాస్క్|పని)\s*(?:జోడించు|చేర్చు|రాసుకో)[:\s]+(.+)$/);
    if (m && m[1].trim()) {
      return { action: "add_task", description: m[1].trim(), dueDate: "", dueTime: "" };
    }
    m = clean.match(/^(.+?)\s*(?:అని|మని)\s+గుర్తు\s+(?:చేయి|చేయండి)$/);
    if (m && m[1].trim()) {
      const timeMatch = m[1].match(/^(రేపు|ఈరోజు|ఎల్లుండి)\s*(?:(ఉదయం|మధ్యాహ్నం|సాయంత్రం|రాత్రి)\s*)?(?:(\d{1,2})\s*గంటలకు\s*)?(.+)$/);
      if (timeMatch) {
        const dueDate = resolveRelativeDate(timeMatch[1], baseDate);
        const dueTime = timeMatch[3] ? normalizeTime24(timeMatch[3], "0", timeMatch[2] || "") : "";
        return { action: "add_task", description: timeMatch[4].trim(), dueDate, dueTime };
      }
      return { action: "add_task", description: m[1].trim(), dueDate: "", dueTime: "" };
    }

    // 4. Add note
    m = clean.match(/^(?:నోట్\s*(?:రాసుకో|రాయి|సేవ్\s+చేయి|పెట్టు)|(.+?)\s*(?:అని|దని)\s+గుర్తుంచుకో)[:\s]*(.*)$/);
    if (m) {
      const content = (m[2] || m[1] || "").trim();
      if (content) {
        return { action: "add_note", content };
      }
    }

    // 5. General assistant question in Telugu (supports sandhi contractions like పేరేంటి)
    if (/[?]$/.test(text) || /(?:[ఏే]మిటి|[ఏే]ంటి|[ఏే]ముంది|[ఎె]వరు|[ఎె]ప్పుడు|[ఎె]క్కడ|[ఎె]ందుకు|[ఎె]లా|[ఎె]ంత|చెప్పు|చెప్పండి|వివరించు|తెలుసా|ఉందా)/.test(text)) {
      return { action: "ask_assistant", question: text };
    }

    return { action: "reject", reason: "unsupported" };
  }

  function parseWithRules(transcript, lang, baseDate) {
    const text = (transcript || "").trim();
    if (!text) {
      return { action: "reject", reason: "empty" };
    }
    if (lang === "hi-IN") return parseHindi(text, baseDate);
    if (lang === "te-IN") return parseTelugu(text, baseDate);
    return parseEnglish(text, baseDate);
  }

  global.VaaniParser = {
    parseWithRules,
    normalizeItems,
    canonicalizeListName,
    resolveRelativeDate,
    normalizeTime24
  };
})(typeof window !== "undefined" ? window : globalThis);
