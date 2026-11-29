(function () {
  "use strict";

  const { t } = window.VaaniI18n;
  const db = window.VaaniDB;
  const parser = window.VaaniParser;
  const speech = window.VaaniSpeech;

  const state = {
    lang: localStorage.getItem("vaani_lang") || "en-IN",
    theme: localStorage.getItem("vaani_theme") || "dark",
    activeView: "home",
    listening: false,
    recognition: null,
    sidecarReady: false,
    pendingTranscript: "",
    pendingAction: null,
    lastUndoToken: null,
    searchFilter: "all",
    taskTab: "pending",
    taskSort: "created",
    pendingImportData: null,
    captures: [],
    geminiReady: null,
    chatHistory: []
  };

  const $ = (id) => document.getElementById(id);

  function setVoiceState(key) {
    const pill = $("voice-state-pill");
    if (pill) pill.textContent = t(state.lang, key);
    const micBtn = $("mic-btn");
    if (micBtn) micBtn.classList.toggle("processing", key === "stateProcessing");
  }

  function applyTheme(theme) {
    state.theme = theme;
    localStorage.setItem("vaani_theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    document.querySelectorAll(".theme-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.theme === theme);
    });
  }

  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll(".view-panel").forEach((sec) => {
      sec.classList.toggle("hidden", sec.id !== `view-${viewName}`);
    });
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    const shell = $("app-shell");
    if (shell) shell.classList.remove("sidebar-mobile-open");
    if (viewName === "memory") renderSearchResults();
  }

  function updateEngineBadge() {
    const lang = state.lang;
    const badge = $("engine-badge");
    const textEl = $("engine-text");
    if (!badge || !textEl) return;

    let mode = "fallback";
    let label = t(lang, "engineFallback");

    if (!speech.isRecognitionSupported()) {
      label = lang === "en-IN" && state.sidecarReady ? t(lang, "engineNeedle") : t(lang, "engineVoiceUnavailable");
      mode = state.sidecarReady && lang === "en-IN" ? "needle" : "fallback";
    } else if (lang !== "en-IN") {
      label = t(lang, "engineRules");
      mode = "fallback";
    } else if (state.sidecarReady) {
      label = t(lang, "engineNeedle");
      mode = "needle";
    }

    badge.classList.remove("needle", "fallback");
    badge.classList.add(mode);
    textEl.textContent = label;
  }

  function applyTranslations() {
    const lang = state.lang;
    document.documentElement.lang = lang.split("-")[0];

    const textMap = {
      "app-title": "appTitle",
      "greeting-text": "greeting",
      "hero-heading": "heroHeading",
      "hero-sub": "heroSub",
      "qa-note": "quickAddNote",
      "qa-list": "quickCreateList",
      "qa-task": "quickAddTask",
      "qa-reminder": "quickSetReminder",
      "your-memory-title": "yourMemoryTitle",
      "today-title": "todayTitle",
      "notif-title": "todayTitle",
      "notif-empty": "notificationsEmpty",
      "bnav-home": "navHome",
      "bnav-memory": "navMemory",
      "bnav-tasks": "navTasks",
      "bnav-calendar": "navCalendar",
      "bnav-settings": "navSettings",
      "confirm-badge": "understoodBadge",
      "edit-label": "editLabel",
      "reparse-btn": "updateBtn",
      "edit-cancel-btn": "backBtn",
      "edit-btn": "editBtn",
      "cancel-btn": "cancelBtn",
      "reply-title": "replyLabel",
      "undo-btn": "undoBtn",
      "new-chat-btn": "newChatBtn",
      "sessions-title": "chatHistoryTitle",
      "sessions-empty": "chatHistoryEmpty",
      "welcome-tagline": "welcomeTagline",
      "welcome-feat-1": "welcomeFeat1",
      "welcome-feat-2": "welcomeFeat2",
      "welcome-feat-3": "welcomeFeat3",
      "welcome-feat-4": "welcomeFeat4",
      "welcome-start-label": "welcomeStartBtn",
      "tour-skip-btn": "tourSkipBtn",
      "notes-title": "notesTitle",
      "lists-title": "listsTitle",
      "tasks-title": "tasksTitle",
      "today-empty": "tasksEmpty",
      "memory-view-title": "navMemory",
      "filter-all": "filterAll",
      "filter-notes": "filterNotes",
      "filter-lists": "filterLists",
      "filter-tasks": "filterTasks",
      "search-empty": "searchEmpty",
      "notes-view-title": "notesTitle",
      "notes-full-empty": "notesEmpty",
      "lists-view-title": "listsTitle",
      "lists-full-empty": "listsEmpty",
      "recent-captures-title": "recentCapturesTitle",
      "tasks-view-title": "tasksTitle",
      "tasks-full-empty": "tasksEmpty",
      "calendar-view-title": "navCalendar",
      "sort-label": "sortLabel",
      "opt-sort-created": "sortCreated",
      "opt-sort-due": "sortDue",
      "tab-pending": "pendingTab",
      "tab-completed": "completedTab",
      "data-view-title": "dataTitle",
      "data-principle": "dataPrinciple",
      "export-btn": "exportBtn",
      "import-label": "importLabel",
      "import-preview-title": "importPreviewTitle",
      "import-confirm-btn": "importConfirmBtn",
      "import-cancel-btn": "importCancelBtn",
      "clear-all-btn": "clearAllBtn",
      "settings-view-title": "navSettings",
      "settings-lang-label": "langLabel",
      "settings-theme-label": "themeLabel",
      "theme-light": "themeLight",
      "theme-dark": "themeDark",
      "theme-system": "themeSystem"
    };

    Object.entries(textMap).forEach(([id, key]) => {
      const el = $(id);
      if (el) el.textContent = t(lang, key);
    });

    $("mic-label").textContent = state.listening ? t(lang, "micListening") : t(lang, "micIdle");
    $("text-input").placeholder = t(lang, "inputPlaceholder");
    $("search-input").placeholder = t(lang, "searchPlaceholder");
    $("lang-select").value = lang;

    $("today-date").textContent = new Date().toLocaleDateString(lang, {
      weekday: "short",
      day: "numeric",
      month: "short"
    });

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lang === lang);
    });

    setVoiceState(state.listening ? "stateListening" : "stateIdle");
    updateEngineBadge();
  }

  async function checkSidecarHealth() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const res = await fetch("/api/health", { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        state.sidecarReady = Boolean(data.needle_ready);
        state.geminiReady = Boolean(data.gemini_ready);
        if (speech.setScribeEnabled) {
          speech.setScribeEnabled(Boolean(data.stt_ready));
        }
      } else {
        state.sidecarReady = false;
        state.geminiReady = null;
      }
    } catch (_) {
      state.sidecarReady = false;
      state.geminiReady = null;
    }
    updateEngineBadge();
    updateAssistantHint();
  }

  // Plain, always-visible note about the ask-anything assistant (never hidden).
  function updateAssistantHint() {
    const el = $("assistant-hint");
    if (!el) return;
    let key = "";
    if (state.geminiReady === false) key = "assistantNoKey";
    else if (state.geminiReady === null) key = "assistantOffline";
    if (key) {
      el.textContent = t(state.lang, key);
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  }

  function showStatus(message, type) {
    const el = $("status-banner");
    el.textContent = message;
    el.className = "status-banner " + (type || "info");
    el.classList.remove("hidden");
  }

  function clearStatus() {
    $("status-banner").classList.add("hidden");
  }

  async function showReply(message, shouldSpeak, allowUndo, overrideLang) {
    $("reply-text").textContent = message;
    $("reply-box").classList.add("hidden");
    appendSessionTurn("assistant", message, overrideLang || state.lang);
    $("voice-mode-pill").classList.add("hidden");
    $("undo-btn").classList.toggle("hidden", !allowUndo);

    if (shouldSpeak) {
      const res = await speech.speakNatural(message, overrideLang || state.lang);
      if (!res.spoken) {
        showStatus(t(state.lang, "textOnlyVoice"), "info");
      }
    }
  }

  function normalizeServerParsed(p) {
    if (p.action === "add_note") {
      return { action: "add_note", content: p.content || p.text || "" };
    }
    if (p.action === "add_task") {
      const details = parser.parseWithRules(`Remind me to ${p.description || p.title || ""} ${p.due || ""}`, "en-IN");
      if (details.action === "add_task") return details;
      return { action: "add_task", description: p.description || p.title || "", dueDate: p.dueDate || "", dueTime: p.dueTime || p.due || "" };
    }
    if (p.action === "query_memory" || p.action === "query") {
      return {
        action: "query",
        scope: p.scope || p.target || "all",
        listKey: p.listKey || "",
        listDisplay: p.listDisplay || "",
        queryText: p.queryText || ""
      };
    }
    return p;
  }

  async function understandTranscript(transcript) {
    const lang = state.lang;
    const ruleParsed = parser.parseWithRules(transcript, lang);
    if (
      ruleParsed.action === "greet" ||
      ruleParsed.action === "open_view" ||
      ruleParsed.action === "set_theme" ||
      ruleParsed.action === "open_app"
    ) {
      return { parsed: ruleParsed, engineLabel: t(lang, "engineRules") };
    }

    if (lang === "en-IN") {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3000);
        const res = await fetch("/api/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ transcript, lang }),
          signal: controller.signal
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (data && data.engine === "needle" && data.parsed) {
            state.sidecarReady = true;
            updateEngineBadge();
            if (data.parsed.action === "reject" && ruleParsed.action !== "reject") {
              return { parsed: ruleParsed, engineLabel: t(lang, "engineRules") };
            }
            return { parsed: normalizeServerParsed(data.parsed), engineLabel: t(lang, "engineNeedle") };
          }
        }
      } catch (_) {
        state.sidecarReady = false;
        updateEngineBadge();
      }
    }

    const engineLabel = lang === "en-IN" ? t(lang, "engineFallback") : t(lang, "engineRules");
    return { parsed: ruleParsed, engineLabel };
  }

  function addConfirmRow(container, label, value) {
    const row = document.createElement("div");
    row.className = "confirm-field-row";
    const lbl = document.createElement("span");
    lbl.className = "confirm-field-label";
    lbl.textContent = label + ":";
    const val = document.createElement("span");
    val.textContent = value;
    row.append(lbl, val);
    container.appendChild(row);
  }

  function renderConfirmFields(parsed) {
    const lang = state.lang;
    const container = $("confirm-fields");
    container.innerHTML = "";

    if (parsed.action === "add_list_item") {
      addConfirmRow(container, t(lang, "actionLabel"), t(lang, "actionAddList"));
      addConfirmRow(container, t(lang, "listLabel"), parsed.listDisplay);
      addConfirmRow(container, t(lang, "itemsLabel"), parsed.items.join(", "));
      $("confirm-btn").textContent = t(lang, "confirmBtn");
    } else if (parsed.action === "add_task") {
      addConfirmRow(container, t(lang, "actionLabel"), t(lang, "actionAddTask"));
      addConfirmRow(container, t(lang, "taskLabel"), parsed.description);
      if (parsed.dueDate) addConfirmRow(container, t(lang, "dueDateLabel"), parsed.dueDate);
      if (parsed.dueTime) addConfirmRow(container, t(lang, "dueTimeLabel"), parsed.dueTime);
      $("confirm-btn").textContent = t(lang, "confirmBtn");
    } else if (parsed.action === "add_note") {
      addConfirmRow(container, t(lang, "actionLabel"), t(lang, "actionAddNote"));
      addConfirmRow(container, t(lang, "noteLabel"), parsed.content);
      $("confirm-btn").textContent = t(lang, "confirmBtn");
    } else if (parsed.action === "query") {
      addConfirmRow(container, t(lang, "actionLabel"), t(lang, "actionQuery"));
      addConfirmRow(container, t(lang, "queryScopeLabel"), parsed.listDisplay || parsed.queryText || parsed.scope);
      $("confirm-btn").textContent = t(lang, "confirmQueryBtn");
    }
  }

  function recordCapture(text, lang) {
    state.captures.unshift({ text, lang, at: new Date().toISOString() });
    if (state.captures.length > 20) state.captures.pop();
    renderCaptures();
  }

  function renderCaptures() {
    const ul = $("captures-list");
    if (!ul) return;
    ul.innerHTML = "";
    $("captures-empty").classList.toggle("hidden", state.captures.length > 0);
    state.captures.forEach((c) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      left.textContent = c.text;
      const meta = document.createElement("span");
      meta.className = "record-meta";
      meta.textContent = `${c.lang} · ${new Date(c.at).toLocaleTimeString()}`;
      left.appendChild(meta);
      li.appendChild(left);
      ul.appendChild(li);
    });
  }

  const UI_LANGS = new Set(["en-IN", "hi-IN", "te-IN"]);

  function detectScriptLang(text) {
    if (!text) return "";
    if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN"; // Tamil
    if (/[\u0C80-\u0CFF]/.test(text)) return "kn-IN"; // Kannada
    if (/[\u0D00-\u0D7F]/.test(text)) return "ml-IN"; // Malayalam
    if (/[\u0980-\u09FF]/.test(text)) return "bn-IN"; // Bengali / Assamese
    if (/[\u0A80-\u0AFF]/.test(text)) return "gu-IN"; // Gujarati
    if (/[\u0A00-\u0A7F]/.test(text)) return "pa-IN"; // Punjabi (Gurmukhi)
    if (/[\u0B00-\u0B7F]/.test(text)) return "or-IN"; // Odia
    if (/[\u0600-\u06FF]/.test(text)) return "ur-IN"; // Urdu
    if (/[\u0C00-\u0C7F]/.test(text)) return "te-IN"; // Telugu
    if (/[\u0900-\u097F]/.test(text)) return "hi-IN"; // Hindi / Devanagari
    return "";
  }

  // Ask-anything path. Nothing here ever saves data: saving only happens
  // through the confirm card.
  async function askAssistant(question, overrideLang) {
    const replyLang = overrideLang || state.lang;
    setVoiceState("stateProcessing");
    let failKey = "assistantUnavailable";
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35000);
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          lang: replyLang,
          history: state.chatHistory.filter((h) => !h.lang || h.lang === replyLang).slice(-6)
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data && data.answer) {
          state.chatHistory.push(
            { role: "user", text: question, lang: replyLang },
            { role: "assistant", text: data.answer, lang: replyLang }
          );
          state.chatHistory = state.chatHistory.slice(-12);
          recordRecentActivity(question);
          state.geminiReady = true;
          updateAssistantHint();
          setVoiceState("stateIdle");
          await showReply(data.answer, true, false, replyLang);
          return;
        }
      } else {
        let code = "";
        try {
          const err = await res.json();
          code = err && err.detail && err.detail.code;
        } catch (_) {}
        if (code === "no_key") {
          state.geminiReady = false;
          updateAssistantHint();
          failKey = "assistantNoKey";
        } else if (code === "bad_key") {
          failKey = "assistantBadKey";
        } else if (code === "quota") {
          failKey = "assistantBusy";
        }
      }
    } catch (_) {
      failKey = "assistantOffline";
    }
    setVoiceState("stateRejected");
    await showReply(t(state.lang, failKey), true, false);
  }

  async function handleTranscript(transcript, overrideLang) {
    const clean = (transcript || "").trim();
    if (!clean) return;

    clearStatus();
    $("reply-box").classList.add("hidden");
    const replyLang = overrideLang || detectScriptLang(clean) || state.lang;
    recordCapture(clean, replyLang);
    appendSessionTurn("user", clean, replyLang);
    setVoiceState("stateProcessing");

    if (!UI_LANGS.has(replyLang)) {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      await askAssistant(clean, replyLang);
      return;
    }

    const { parsed, engineLabel } = await understandTranscript(clean);
    state.pendingTranscript = clean;

    if (!parsed || (parsed.action === "reject" && parsed.reason !== "unsupported")) {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      setVoiceState("stateRejected");
      const msg = parsed && parsed.reason === "ambiguous" ? t(state.lang, "ambiguous") : t(state.lang, "unsupported");
      await showReply(msg, true, false);
      return;
    }

    if (parsed.action === "greet") {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      setVoiceState("stateIdle");
      await showReply(t(state.lang, "greetReply"), true, false);
      return;
    }

    if (parsed.action === "open_view") {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      switchView(parsed.view);
      setVoiceState("stateIdle");
      await showReply(t(state.lang, "openingApp", { app: parsed.view }), true, false);
      return;
    }

    if (parsed.action === "set_theme") {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      applyTheme(parsed.theme);
      setVoiceState("stateIdle");
      await showReply(t(state.lang, "switchedTheme", { theme: parsed.theme }), true, false);
      return;
    }

    if (parsed.action === "open_app") {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      setVoiceState("stateIdle");
      if (parsed.url) {
        window.open(parsed.url, "_blank", "noopener,noreferrer");
        await showReply(t(state.lang, "openingApp", { app: parsed.appName }), true, false);
        const link = document.createElement("a");
        link.href = parsed.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "btn btn-secondary btn-sm";
        link.style.display = "inline-block";
        link.style.marginTop = "8px";
        link.textContent = t(state.lang, "openAppLink", { app: parsed.appName });
        $("reply-text").appendChild(document.createElement("br"));
        $("reply-text").appendChild(link);
      } else {
        await showReply(t(state.lang, "appNotSupportedBrowser", { app: parsed.appName }), true, false);
      }
      return;
    }

    if (parsed.action === "ask_assistant" || (parsed.action === "reject" && parsed.reason === "unsupported")) {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      await askAssistant(clean);
      return;
    }

    if (parsed.action === "query") {
      state.pendingAction = null;
      $("confirm-card").classList.add("hidden");
      const reply = await runMemoryQuery(parsed, state.lang);
      setVoiceState("stateIdle");
      await showReply(reply, true, false);
      return;
    }

    state.pendingAction = parsed;
    $("confirm-engine").textContent = engineLabel;
    renderConfirmFields(parsed);
    $("edit-area").classList.add("hidden");
    $("confirm-actions").classList.remove("hidden");
    $("confirm-card").classList.remove("hidden");
    setVoiceState("stateReviewing");
    $("confirm-card").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function runMemoryQuery(action, lang) {
    const res = await db.queryMemory(action);
    if (!res.found) {
      return t(lang, "unknownAnswer");
    }
    if (res.type === "list") {
      const listName = res.list.listKey === "grocery" ? t(lang, "groceryCanonicalName") : res.list.listDisplay;
      return t(lang, "listAnswer", { list: listName, items: res.list.items.map((i) => i.text).join(", ") });
    }
    if (res.type === "tasks") {
      const formatted = res.items.map((x) => {
        const due = [x.dueDate, x.dueTime].filter(Boolean).join(" ");
        return due ? `${x.description} (${due})` : x.description;
      });
      return t(lang, "tasksAnswer", { items: formatted.join(", ") });
    }
    if (res.type === "notes") {
      return t(lang, "notesAnswer", { items: res.items.map((x) => x.content).join("; ") });
    }
    return t(lang, "generalAnswer", { items: res.items.join("; ") });
  }

  async function executeConfirmedAction() {
    const action = state.pendingAction;
    if (!action) return;
    const lang = state.lang;
    let reply = "";
    let undoable = false;

    if (action.action === "query") {
      reply = await runMemoryQuery(action, lang);
      setVoiceState("stateIdle");
    } else {
      setVoiceState("stateSaving");
      if (action.action === "add_note") {
        const saved = await db.addNote(action.content, lang);
        state.lastUndoToken = saved.undo;
        reply = t(lang, "savedNote", { text: action.content });
        undoable = true;
      } else if (action.action === "add_list_item") {
        const saved = await db.addListItems(action.listKey, action.listDisplay, action.items, lang);
        state.lastUndoToken = saved.undo;
        reply = t(lang, "savedList", { list: action.listDisplay, items: action.items.join(", ") });
        undoable = saved.undo.itemIds.length > 0;
      } else if (action.action === "add_task") {
        const saved = await db.addTask(action.description, action.dueDate, action.dueTime, lang);
        state.lastUndoToken = saved.undo;
        const dueStr = [action.dueDate, action.dueTime].filter(Boolean).join(" ");
        reply = dueStr
          ? t(lang, "savedTaskDue", { title: action.description, due: dueStr })
          : t(lang, "savedTask", { title: action.description });
        undoable = true;
      }
      setVoiceState("stateSaved");
      if (state.pendingTranscript) {
        recordRecentActivity(state.pendingTranscript);
      }
    }

    state.pendingAction = null;
    $("confirm-card").classList.add("hidden");
    await refreshAllViews();
    await showReply(reply, true, undoable);
  }

  function isTaskOverdue(task) {
    if (task.completed || !task.dueDate) return false;
    const dueStr = task.dueTime ? `${task.dueDate}T${task.dueTime}:00` : `${task.dueDate}T23:59:59`;
    const dueMs = Date.parse(dueStr);
    return !Number.isNaN(dueMs) && dueMs < Date.now();
  }

  async function refreshAllViews() {
    const memory = await db.getAllMemory();
    const lang = state.lang;

    $("notes-count").textContent = String(memory.notes.length);
    $("lists-count").textContent = String(memory.lists.length);
    $("tasks-count").textContent = String(memory.tasks.length);
    if ($("notes-full-count")) $("notes-full-count").textContent = String(memory.notes.length);
    if ($("lists-full-count")) $("lists-full-count").textContent = String(memory.lists.length);
    if ($("tasks-full-count")) $("tasks-full-count").textContent = String(memory.tasks.length);

    // Right drawer & sidebar badges: Today card + SVG progress ring
    const totalTasks = memory.tasks.length;
    const doneTasks = memory.tasks.filter((tk) => tk.completed).length;
    const ratioStr = `${doneTasks}/${totalTasks}`;
    if ($("today-progress-ring")) $("today-progress-ring").textContent = ratioStr;
    if ($("header-progress-pill")) $("header-progress-pill").textContent = ratioStr;
    if ($("sidebar-task-badge")) $("sidebar-task-badge").textContent = ratioStr;
    if ($("today-ring-arc")) {
      const pct = totalTasks > 0 ? doneTasks / totalTasks : 0;
      $("today-ring-arc").style.strokeDashoffset = String(113.1 * (1 - pct));
    }

    const todayListEl = $("today-list");
    todayListEl.innerHTML = "";
    $("today-empty").classList.toggle("hidden", totalTasks > 0);
    memory.tasks.slice(0, 5).forEach((task) => {
      const li = document.createElement("li");
      li.className = "today-item";
      const left = document.createElement("label");
      left.className = "today-item-left";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "today-check";
      cb.checked = task.completed;
      cb.addEventListener("change", async () => {
        await db.toggleTask(task.id);
        await refreshAllViews();
      });
      const txt = document.createElement("span");
      txt.className = "today-item-text" + (task.completed ? " done" : "");
      txt.textContent = task.description;
      left.append(cb, txt);

      const timeEl = document.createElement("span");
      timeEl.className = "today-item-time";
      timeEl.textContent = [task.dueDate, task.dueTime].filter(Boolean).join(" ");
      li.append(left, timeEl);
      todayListEl.appendChild(li);
    });

    // Notifications popover (pending / overdue tasks)
    const dueOrOverdue = memory.tasks.filter((tk) => !tk.completed && (tk.dueDate || tk.dueTime));
    $("notif-dot").classList.toggle("hidden", dueOrOverdue.length === 0);
    const notifList = $("notif-list");
    notifList.innerHTML = "";
    $("notif-empty").classList.toggle("hidden", dueOrOverdue.length > 0);
    dueOrOverdue.slice(0, 5).forEach((tk) => {
      const li = document.createElement("li");
      li.textContent = `${tk.description} (${[tk.dueDate, tk.dueTime].filter(Boolean).join(" ")})`;
      notifList.appendChild(li);
    });

    // Notes view
    const notesFull = $("notes-full-list");
    notesFull.innerHTML = "";
    $("notes-full-empty").classList.toggle("hidden", memory.notes.length > 0);
    memory.notes.forEach((n) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      left.textContent = n.content;
      const meta = document.createElement("span");
      meta.className = "record-meta";
      meta.textContent = `${t(lang, "savedOn")}: ${new Date(n.createdAt).toLocaleString()}`;
      left.appendChild(meta);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-ghost btn-sm";
      del.textContent = t(lang, "deleteBtn");
      del.addEventListener("click", async () => {
        await db.deleteNote(n.id);
        await refreshAllViews();
      });
      li.append(left, del);
      notesFull.appendChild(li);
    });

    // Lists view
    const listsContainer = $("lists-full-container");
    listsContainer.innerHTML = "";
    $("lists-full-empty").classList.toggle("hidden", memory.lists.length > 0);
    memory.lists.forEach((l) => {
      const group = document.createElement("div");
      group.className = "list-group";
      const listName = l.listKey === "grocery" ? t(lang, "groceryCanonicalName") : l.listDisplay;
      const header = document.createElement("div");
      header.className = "list-group-header";
      const title = document.createElement("div");
      title.className = "list-group-title";
      title.textContent = `${listName} (${l.items.length})`;
      header.appendChild(title);

      if (l.items.length > 0) {
        const shareBtn = document.createElement("button");
        shareBtn.type = "button";
        shareBtn.className = "btn btn-secondary btn-sm";
        shareBtn.textContent = t(lang, "shareWhatsApp");
        shareBtn.addEventListener("click", () => {
          const body = `${listName}:\n` + l.items.map((it) => `- ${it.text}`).join("\n");
          window.open("https://wa.me/?text=" + encodeURIComponent(body), "_blank", "noopener,noreferrer");
        });
        header.appendChild(shareBtn);
      }
      group.appendChild(header);

      const ul = document.createElement("ul");
      ul.className = "record-list";
      l.items.forEach((it) => {
        const li = document.createElement("li");
        const span = document.createElement("span");
        span.textContent = it.text;
        const del = document.createElement("button");
        del.type = "button";
        del.className = "btn btn-ghost btn-sm";
        del.textContent = t(lang, "deleteBtn");
        del.addEventListener("click", async () => {
          await db.deleteListItem(l.listKey, it.id);
          await refreshAllViews();
        });
        li.append(span, del);
        ul.appendChild(li);
      });
      group.appendChild(ul);
      listsContainer.appendChild(group);
    });

    // Tasks view
    const tasksFull = $("tasks-full-list");
    tasksFull.innerHTML = "";
    const filteredTasks = memory.tasks.filter((tk) => (state.taskTab === "completed" ? tk.completed : !tk.completed));
    if (state.taskSort === "due") {
      filteredTasks.sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
    }
    $("tasks-full-empty").classList.toggle("hidden", filteredTasks.length > 0);
    filteredTasks.forEach((tk) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      const titleEl = document.createElement("span");
      titleEl.textContent = tk.description;
      left.appendChild(titleEl);

      if (isTaskOverdue(tk)) {
        const overdue = document.createElement("span");
        overdue.className = "overdue-tag";
        overdue.textContent = t(lang, "overdueBadge");
        left.appendChild(overdue);
      }

      const dueStr = [tk.dueDate, tk.dueTime].filter(Boolean).join(" ");
      if (dueStr) {
        const meta = document.createElement("span");
        meta.className = "record-meta";
        meta.textContent = `${t(lang, "duePrefix")} ${dueStr}`;
        left.appendChild(meta);
      }

      const actions = document.createElement("div");
      actions.className = "record-actions";
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-secondary btn-sm";
      toggleBtn.textContent = tk.completed ? t(lang, "reopenTask") : t(lang, "markComplete");
      toggleBtn.addEventListener("click", async () => {
        await db.toggleTask(tk.id);
        await refreshAllViews();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-ghost btn-sm";
      delBtn.textContent = t(lang, "deleteBtn");
      delBtn.addEventListener("click", async () => {
        await db.deleteTask(tk.id);
        await refreshAllViews();
      });

      actions.append(toggleBtn, delBtn);
      li.append(left, actions);
      tasksFull.appendChild(li);
    });

    // Calendar view (dated tasks sorted chronologically)
    const calList = $("calendar-list");
    calList.innerHTML = "";
    const datedTasks = memory.tasks
      .filter((tk) => tk.dueDate || tk.dueTime)
      .sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
    $("calendar-empty").classList.toggle("hidden", datedTasks.length > 0);
    datedTasks.forEach((tk) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      left.textContent = tk.description;
      const meta = document.createElement("span");
      meta.className = "record-meta";
      meta.textContent = [tk.dueDate, tk.dueTime].filter(Boolean).join(" · ");
      left.appendChild(meta);

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn btn-secondary btn-sm";
      toggleBtn.textContent = tk.completed ? t(lang, "reopenTask") : t(lang, "markComplete");
      toggleBtn.addEventListener("click", async () => {
        await db.toggleTask(tk.id);
        await refreshAllViews();
      });
      li.append(left, toggleBtn);
      calList.appendChild(li);
    });

    if (state.activeView === "memory") {
      await renderSearchResults(memory);
    }
  }

  async function renderSearchResults(preloaded) {
    const memory = preloaded || (await db.getAllMemory());
    const q = $("search-input").value;
    const results = db.searchMemoryRecords(memory, q, state.searchFilter);
    const ul = $("search-results");
    ul.innerHTML = "";
    $("search-empty").classList.toggle("hidden", results.length > 0);

    results.forEach((r) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      left.textContent = r.content;
      const meta = document.createElement("span");
      meta.className = "record-meta";
      const catLabel = t(state.lang, `${r.category}Title`);
      const parts = [catLabel, new Date(r.date).toLocaleDateString()];
      if (r.due) parts.push(`${t(state.lang, "duePrefix")} ${r.due}`);
      meta.textContent = parts.join(" · ");
      left.appendChild(meta);
      li.appendChild(left);
      ul.appendChild(li);
    });
  }

  function handleMicClick() {
    if (!speech.isRecognitionSupported()) {
      setVoiceState("stateMicUnavailable");
      showStatus(t(state.lang, "errUnsupported"), "warn");
      return;
    }

    if (state.listening && state.recognition) {
      state.recognition.stop();
      return;
    }

    clearStatus();
    speech.stopPlayback();
    speech.primeAudio();
    const rec = speech.createRecognizer(state.lang, {
      onStart: () => {
        state.listening = true;
        $("mic-btn").classList.add("listening");
        $("mic-btn").setAttribute("aria-pressed", "true");
        $("mic-label").textContent = t(state.lang, "micListening");
        if ($("text-form")) $("text-form").classList.add("hidden");
        if ($("wispr-dictation-bar")) $("wispr-dictation-bar").classList.remove("hidden");
        if ($("interim-text")) $("interim-text").textContent = t(state.lang, "micListening");
        setVoiceState("stateListening");
      },
      onEnd: () => {
        state.listening = false;
        $("mic-btn").classList.remove("listening");
        $("mic-btn").setAttribute("aria-pressed", "false");
        $("mic-label").textContent = t(state.lang, "micIdle");
        if ($("wispr-dictation-bar")) $("wispr-dictation-bar").classList.add("hidden");
        if ($("text-form")) $("text-form").classList.remove("hidden");
        if (!state.pendingAction) setVoiceState("stateIdle");
      },
      onInterim: (text) => {
        const el = $("interim-text");
        if (el) el.textContent = text || t(state.lang, "micListening");
      },
      onResult: (transcript, detectedLang) => {
        const effectiveLang = detectedLang || detectScriptLang(transcript) || "";
        if (effectiveLang && UI_LANGS.has(effectiveLang) && effectiveLang !== state.lang) {
          setLanguage(effectiveLang);
        }
        setVoiceState("stateTranscript");
        handleTranscript(transcript, effectiveLang || undefined);
      },
      onError: (err) => {
        const keyMap = {
          "not-allowed": "errDenied",
          "service-not-allowed": "errDenied",
          "audio-capture": "errNoMic",
          "no-speech": "errNoSpeech",
          "network": "errNetwork",
          "language-not-supported": "errLang",
          "bad-grammar": "errGeneric"
        };
        $("text-input").focus({ preventScroll: true });
        if (err === "not-allowed" || err === "audio-capture") {
          setVoiceState("stateMicUnavailable");
        }
        showStatus(t(state.lang, keyMap[err] || "errGeneric"), "error");
      }
    });

    state.recognition = rec;
    try {
      rec.start();
    } catch (_) {
      showStatus(t(state.lang, "errGeneric"), "error");
    }
  }

  function updateOfflineBanner() {
    const banner = $("offline-banner");
    if (!navigator.onLine) {
      banner.textContent = t(state.lang, "offlineNotice");
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }

  function setLanguage(newLang) {
    state.lang = newLang;
    localStorage.setItem("vaani_lang", state.lang);
    applyTranslations();
    updateAssistantHint();
    refreshAllViews();
  }

  // Bindings
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  $("lang-select").addEventListener("change", (e) => setLanguage(e.target.value));

  document.querySelectorAll(".lang-btn").forEach((btn) => {
    btn.addEventListener("click", () => setLanguage(btn.dataset.lang));
  });

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.theme));
  });

  document.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.quick;
      const examples = {
        note: t(state.lang, "example2"),
        list: t(state.lang, "example1"),
        task: t(state.lang, "example3"),
        reminder: t(state.lang, "example3")
      };
      $("text-input").value = examples[kind] || "";
      $("text-input").focus();
    });
  });

  $("notif-btn").addEventListener("click", () => {
    const pop = $("notif-popover");
    const open = pop.classList.toggle("hidden");
    $("notif-btn").setAttribute("aria-expanded", String(!open));
  });

  $("mic-btn").addEventListener("click", handleMicClick);

  $("text-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const val = $("text-input").value.trim();
    if (!val) return;
    speech.primeAudio();
    $("text-input").value = "";
    handleTranscript(val);
  });

  $("confirm-btn").addEventListener("click", executeConfirmedAction);

  $("edit-btn").addEventListener("click", () => {
    $("edit-input").value = state.pendingTranscript;
    $("confirm-actions").classList.add("hidden");
    $("edit-area").classList.remove("hidden");
    $("edit-input").focus();
  });

  $("edit-cancel-btn").addEventListener("click", () => {
    $("edit-area").classList.add("hidden");
    $("confirm-actions").classList.remove("hidden");
  });

  $("reparse-btn").addEventListener("click", () => {
    const edited = $("edit-input").value.trim();
    if (edited) handleTranscript(edited);
  });

  $("cancel-btn").addEventListener("click", async () => {
    state.pendingAction = null;
    $("confirm-card").classList.add("hidden");
    setVoiceState("stateIdle");
    await showReply(t(state.lang, "cancelled"), false, false);
  });

  $("undo-btn").addEventListener("click", async () => {
    const ok = await db.undoLastOperation(state.lastUndoToken);
    state.lastUndoToken = null;
    $("undo-btn").classList.add("hidden");
    await refreshAllViews();
    await showReply(t(state.lang, ok ? "undoneMsg" : "undoFailedMsg"), false, false);
  });

  $("search-input").addEventListener("input", () => renderSearchResults());

  document.querySelectorAll("[data-filter]").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.searchFilter = tab.dataset.filter;
      document.querySelectorAll("[data-filter]").forEach((x) => x.classList.toggle("active", x === tab));
      renderSearchResults();
    });
  });

  document.querySelectorAll("[data-task-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.taskTab = tab.dataset.taskTab;
      document.querySelectorAll("[data-task-tab]").forEach((x) => x.classList.toggle("active", x === tab));
      refreshAllViews();
    });
  });

  $("task-sort").addEventListener("change", (e) => {
    state.taskSort = e.target.value;
    refreshAllViews();
  });

  $("export-btn").addEventListener("click", async () => {
    const payload = await db.exportAll();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vaani-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const statusEl = $("data-status");
    statusEl.classList.add("hidden");
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = db.validateImportData(parsed);
      if (!check.valid) {
        statusEl.textContent = t(state.lang, "importInvalid");
        statusEl.className = "status-banner error";
        statusEl.classList.remove("hidden");
        return;
      }
      state.pendingImportData = parsed;
      $("import-preview-summary").textContent = `${t(state.lang, "notesTitle")}: ${check.counts.notes} · ${t(state.lang, "listsTitle")}: ${check.counts.lists} · ${t(state.lang, "tasksTitle")}: ${check.counts.tasks}`;
      $("import-preview").classList.remove("hidden");
    } catch (_) {
      statusEl.textContent = t(state.lang, "importInvalid");
      statusEl.className = "status-banner error";
      statusEl.classList.remove("hidden");
    } finally {
      e.target.value = "";
    }
  });

  $("import-confirm-btn").addEventListener("click", async () => {
    if (!state.pendingImportData) return;
    const count = await db.importAll(state.pendingImportData);
    state.pendingImportData = null;
    $("import-preview").classList.add("hidden");
    $("data-status").textContent = t(state.lang, "importSuccess", { count: String(count) });
    $("data-status").className = "status-banner info";
    $("data-status").classList.remove("hidden");
    await refreshAllViews();
  });

  $("import-cancel-btn").addEventListener("click", () => {
    state.pendingImportData = null;
    $("import-preview").classList.add("hidden");
  });

  $("clear-all-btn").addEventListener("click", async () => {
    if (!window.confirm(t(state.lang, "clearAllConfirm"))) return;
    await db.clearAll();
    $("data-status").textContent = t(state.lang, "clearedAll");
    $("data-status").className = "status-banner info";
    $("data-status").classList.remove("hidden");
    await refreshAllViews();
  });

  const RECENT_STORAGE_KEY = "vaani_recent_v1";

  function loadRecentActivity() {
    try {
      const raw = localStorage.getItem(RECENT_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
    } catch (_) {
      return [];
    }
  }

  function renderRecentStrip() {
    const strip = $("recent-strip");
    if (!strip) return;
    const items = loadRecentActivity();
    strip.innerHTML = "";
    if (!items.length) {
      strip.classList.add("hidden");
      return;
    }
    const label = document.createElement("span");
    label.className = "recent-label";
    label.textContent = t(state.lang, "recentLabel");
    strip.appendChild(label);
    items.forEach((text) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "recent-chip";
      chip.textContent = text;
      chip.title = text;
      chip.addEventListener("click", () => {
        speech.primeAudio();
        handleTranscript(text);
      });
      strip.appendChild(chip);
    });
    strip.classList.remove("hidden");
  }

  function recordRecentActivity(text) {
    const clean = (text || "").trim();
    if (!clean) return;
    const next = [clean, ...loadRecentActivity().filter((x) => x !== clean)].slice(0, 5);
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
    } catch (_) {}
    renderRecentStrip();
  }

  const SESSIONS_STORAGE_KEY = "vaani_sessions_v1";
  const ACTIVE_SESSION_KEY = "vaani_active_session_v1";
  const MAX_SESSIONS = 30;

  function loadSessions() {
    try {
      const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveSessions(sessions) {
    try {
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
    } catch (_) {}
  }

  function createSessionObject() {
    const now = Date.now();
    return {
      id: "sess_" + now + "_" + Math.random().toString(36).slice(2, 7),
      title: "",
      createdAt: now,
      updatedAt: now,
      messages: []
    };
  }

  function getActiveSessionId() {
    try {
      return localStorage.getItem(ACTIVE_SESSION_KEY) || "";
    } catch (_) {
      return "";
    }
  }

  function setActiveSessionId(id) {
    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, id);
    } catch (_) {}
  }

  function ensureActiveSession() {
    const sessions = loadSessions();
    const activeId = getActiveSessionId();
    if (activeId && sessions.some((s) => s.id === activeId)) {
      return activeId;
    }
    if (sessions.length > 0) {
      setActiveSessionId(sessions[0].id);
      return sessions[0].id;
    }
    const fresh = createSessionObject();
    saveSessions([fresh]);
    setActiveSessionId(fresh.id);
    return fresh.id;
  }

  function appendSessionTurn(role, text, lang) {
    const clean = (text || "").trim();
    if (!clean) return;
    const sessions = loadSessions();
    let activeId = getActiveSessionId();
    let idx = sessions.findIndex((s) => s.id === activeId);
    if (idx === -1) {
      const fresh = createSessionObject();
      sessions.unshift(fresh);
      activeId = fresh.id;
      setActiveSessionId(activeId);
      idx = 0;
    }
    const sess = sessions[idx];
    sess.messages.push({ role, text: clean, lang: lang || state.lang, at: Date.now() });
    if (sess.messages.length > 60) {
      sess.messages = sess.messages.slice(-60);
    }
    if (!sess.title && role === "user") {
      sess.title = clean.length > 44 ? clean.slice(0, 44) + "…" : clean;
    }
    sess.updatedAt = Date.now();
    // Move active session to top
    sessions.splice(idx, 1);
    sessions.unshift(sess);
    saveSessions(sessions);
    renderChatThread();
    renderSessionsPanel();
  }

  function renderChatThread() {
    const thread = $("chat-thread");
    const hero = $("empty-state-hero");
    if (!thread) return;
    const sessions = loadSessions();
    const active = sessions.find((s) => s.id === getActiveSessionId());
    thread.innerHTML = "";
    const hasMsgs = Boolean(active && active.messages.length > 0);
    if (hero) hero.classList.toggle("hidden", hasMsgs);
    if (!hasMsgs) {
      thread.classList.add("hidden");
      return;
    }
    active.messages.forEach((m) => {
      const bubble = document.createElement("div");
      bubble.className = "chat-msg " + (m.role === "user" ? "user" : "assistant");
      const roleEl = document.createElement("span");
      roleEl.className = "chat-msg-role";
      roleEl.textContent = m.role === "user" ? t(state.lang, "youLabel") : t(state.lang, "vaaniLabel");
      const bodyEl = document.createElement("span");
      bodyEl.textContent = m.text;
      bubble.append(roleEl, bodyEl);
      thread.appendChild(bubble);
    });
    thread.classList.remove("hidden");
  }

  function renderSessionsPanel() {
    const listEl = $("sessions-list");
    const emptyEl = $("sessions-empty");
    if (!listEl || !emptyEl) return;
    const sessions = loadSessions().filter((s) => s.messages.length > 0);
    const activeId = getActiveSessionId();
    listEl.innerHTML = "";
    emptyEl.classList.toggle("hidden", sessions.length > 0);
    sessions.forEach((s) => {
      const li = document.createElement("li");
      li.className = "session-row" + (s.id === activeId ? " active" : "");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "session-row-btn";
      btn.textContent = s.title || new Date(s.createdAt).toLocaleString();
      const meta = document.createElement("span");
      meta.className = "record-meta";
      meta.textContent = `${s.messages.length} msgs · ${new Date(s.updatedAt).toLocaleTimeString()}`;
      btn.appendChild(meta);
      btn.addEventListener("click", () => {
        setActiveSessionId(s.id);
        state.chatHistory = s.messages.slice(-12).map((m) => ({
          role: m.role,
          text: m.text,
          lang: m.lang
        }));
        $("confirm-card").classList.add("hidden");
        $("reply-box").classList.add("hidden");
        switchView("home");
        renderChatThread();
        renderSessionsPanel();
      });

      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-ghost btn-sm";
      del.textContent = t(state.lang, "deleteSessionBtn");
      del.addEventListener("click", () => {
        const remaining = loadSessions().filter((x) => x.id !== s.id);
        saveSessions(remaining);
        if (s.id === getActiveSessionId()) {
          startNewSession();
        } else {
          renderSessionsPanel();
        }
      });
      li.append(btn, del);
      listEl.appendChild(li);
    });
  }

  function startNewSession() {
    const sessions = loadSessions().filter((s) => s.messages.length > 0);
    const fresh = createSessionObject();
    sessions.unshift(fresh);
    saveSessions(sessions);
    setActiveSessionId(fresh.id);
    state.chatHistory = [];
    state.pendingAction = null;
    $("confirm-card").classList.add("hidden");
    $("reply-box").classList.add("hidden");
    $("status-banner").classList.add("hidden");
    switchView("home");
    renderChatThread();
    renderSessionsPanel();
  }

  function toggleRightDrawer(forceOpen) {
    const drawer = $("memory-drawer");
    const backdrop = $("drawer-backdrop");
    const toggleBtn = $("drawer-toggle-btn");
    if (!drawer || !backdrop) return;
    const shouldShow = typeof forceOpen === "boolean" ? forceOpen : drawer.classList.contains("hidden");
    drawer.classList.toggle("hidden", !shouldShow);
    backdrop.classList.toggle("hidden", !shouldShow);
    if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(shouldShow));
  }

  if ($("sidebar-collapse-btn")) {
    $("sidebar-collapse-btn").addEventListener("click", () => {
      const shell = $("app-shell");
      if (shell) {
        shell.classList.add("sidebar-collapsed");
        shell.classList.remove("sidebar-mobile-open");
      }
      if ($("sidebar-expand-btn")) $("sidebar-expand-btn").classList.remove("hidden");
    });
  }

  if ($("sidebar-expand-btn")) {
    $("sidebar-expand-btn").addEventListener("click", () => {
      const shell = $("app-shell");
      if (shell) shell.classList.remove("sidebar-collapsed");
      $("sidebar-expand-btn").classList.add("hidden");
    });
  }

  if ($("mobile-history-btn")) {
    $("mobile-history-btn").addEventListener("click", () => {
      const shell = $("app-shell");
      if (shell) shell.classList.toggle("sidebar-mobile-open");
    });
  }

  if ($("rail-new-chat-btn")) {
    $("rail-new-chat-btn").addEventListener("click", () => {
      speech.stopPlayback();
      startNewSession();
    });
  }

  if ($("drawer-toggle-btn")) {
    $("drawer-toggle-btn").addEventListener("click", () => toggleRightDrawer());
  }
  if ($("drawer-close-btn")) {
    $("drawer-close-btn").addEventListener("click", () => toggleRightDrawer(false));
  }
  if ($("drawer-backdrop")) {
    $("drawer-backdrop").addEventListener("click", () => toggleRightDrawer(false));
  }

  document.querySelectorAll(".summary-stat[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleRightDrawer(false);
      switchView(btn.dataset.jump);
    });
  });

  if ($("plus-menu-btn") && $("quick-popover")) {
    $("plus-menu-btn").addEventListener("click", () => {
      const open = !$("quick-popover").classList.toggle("hidden");
      $("plus-menu-btn").setAttribute("aria-expanded", String(open));
    });
  }

  document.querySelectorAll(".quick-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      if ($("quick-popover")) $("quick-popover").classList.add("hidden");
    });
  });

  document.querySelectorAll(".prompt-card[data-prompt]").forEach((card) => {
    card.addEventListener("click", () => {
      speech.primeAudio();
      handleTranscript(card.dataset.prompt);
    });
  });

  if ($("dictation-cancel-btn")) {
    $("dictation-cancel-btn").addEventListener("click", () => {
      if (state.recognition && typeof state.recognition.abort === "function") {
        try { state.recognition.abort(); } catch (_) {}
      } else if (state.recognition) {
        try { state.recognition.stop(); } catch (_) {}
      }
    });
  }

  if ($("dictation-confirm-btn")) {
    $("dictation-confirm-btn").addEventListener("click", () => {
      if (state.recognition) {
        try { state.recognition.stop(); } catch (_) {}
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      speech.stopPlayback();
      startNewSession();
    }
  });

  window.addEventListener("online", updateOfflineBanner);
  window.addEventListener("offline", updateOfflineBanner);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/service-worker.js").catch(() => {});
  }

  const WELCOME_DONE_KEY = "vaani_welcome_done_v1";
  const TOUR_DONE_KEY = "vaani_tour_done_v1";

  function initWelcomeAndTour() {
    const welcomeEl = $("welcome-screen");
    const tourEl = $("tour-tooltip");
    if (!welcomeEl || !tourEl) return;

    let welcomeDone = false;
    let tourDone = false;
    try {
      welcomeDone = localStorage.getItem(WELCOME_DONE_KEY) === "1";
      tourDone = localStorage.getItem(TOUR_DONE_KEY) === "1";
    } catch (_) {}

    let tourStep = 0;
    let activeTarget = null;
    const isMobile = window.innerWidth <= 900;
    const steps = [
      { sel: "#mic-btn", key: "tourStep1" },
      { sel: "#lang-select", key: "tourStep2" },
      { sel: ".composer-pill", key: "tourStep3" },
      { sel: "#empty-state-hero", key: "tourStep4" },
      { sel: isMobile ? "#mobile-history-btn" : "#left-sidebar", key: "tourStep5" },
      { sel: "#drawer-toggle-btn", key: "tourStep6" }
    ];

    function endTour() {
      try {
        localStorage.setItem(TOUR_DONE_KEY, "1");
      } catch (_) {}
      if (activeTarget) {
        activeTarget.classList.remove("tour-highlight");
        activeTarget = null;
      }
      tourEl.classList.add("hidden");
    }

    function showTourStep(idx) {
      try {
        if (activeTarget) {
          activeTarget.classList.remove("tour-highlight");
          activeTarget = null;
        }
        if (idx >= steps.length) {
          endTour();
          return;
        }
        const step = steps[idx];
        const target = document.querySelector(step.sel);
        if (!target) {
          endTour();
          return;
        }
        activeTarget = target;
        target.classList.add("tour-highlight");
        if ($("tour-progress")) $("tour-progress").textContent = `${idx + 1} / ${steps.length}`;
        $("tour-text").textContent = t(state.lang, step.key);
        $("tour-next-btn").textContent = idx === steps.length - 1 ? t(state.lang, "tourDoneBtn") : t(state.lang, "tourNextBtn");
        tourEl.classList.remove("hidden");

        const rect = target.getBoundingClientRect();
        const tipW = Math.min(320, window.innerWidth - 24);
        const left = Math.max(12, Math.min(window.innerWidth - tipW - 12, rect.left + rect.width / 2 - tipW / 2));
        const belowTop = rect.bottom + 12;
        const top = belowTop + 130 < window.innerHeight ? belowTop : Math.max(12, rect.top - 135);
        tourEl.style.left = `${left}px`;
        tourEl.style.top = `${top}px`;
      } catch (_) {
        endTour();
      }
    }

    const startWelcome = () => {
      try {
        localStorage.setItem(WELCOME_DONE_KEY, "1");
      } catch (_) {}
      welcomeEl.classList.add("welcome-exit");
      setTimeout(() => {
        welcomeEl.classList.add("hidden");
        welcomeEl.classList.remove("welcome-exit");
        if (!tourDone) {
          tourStep = 0;
          showTourStep(0);
        }
      }, 220);
    };

    $("tour-skip-btn").addEventListener("click", endTour);
    $("tour-next-btn").addEventListener("click", () => {
      tourStep += 1;
      showTourStep(tourStep);
    });

    $("welcome-start-btn").addEventListener("click", startWelcome);
    if ($("welcome-nav-btn")) $("welcome-nav-btn").addEventListener("click", startWelcome);

    if (!welcomeDone) {
      welcomeEl.classList.remove("hidden");
    } else if (!tourDone) {
      showTourStep(0);
    }
  }

  ensureActiveSession();
  applyTheme(state.theme);
  applyTranslations();
  renderRecentStrip();
  renderChatThread();
  renderSessionsPanel();
  updateOfflineBanner();
  refreshAllViews();
  checkSidecarHealth();
  initWelcomeAndTour();
})();
