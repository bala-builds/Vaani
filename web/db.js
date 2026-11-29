(function (global) {
  "use strict";

  const DB_NAME = "vaani_memory_db";
  const DB_VERSION = 1;
  const SCHEMA_VERSION = 1;

  function makeId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains("notes")) {
          db.createObjectStore("notes", { keyPath: "id", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains("lists")) {
          const listsStore = db.createObjectStore("lists", { keyPath: "listKey" });
          listsStore.createIndex("updatedAt", "updatedAt", { unique: false });
        }
        if (!db.objectStoreNames.contains("tasks")) {
          db.createObjectStore("tasks", { keyPath: "id", autoIncrement: true });
        }
      };
      request.onblocked = () => reject(new Error("Database upgrade blocked"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function normalizeNote(raw) {
    return {
      id: raw.id,
      content: raw.content || raw.text || "",
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: raw.updatedAt || raw.createdAt || new Date().toISOString(),
      lang: raw.lang || "en-IN",
      type: "note"
    };
  }

  function normalizeList(raw) {
    const items = (raw.items || []).map((item, idx) => {
      if (typeof item === "string") {
        return {
          id: `legacy_${raw.listKey}_${idx}`,
          text: item,
          createdAt: raw.updatedAt || new Date().toISOString(),
          lang: raw.lang || "en-IN"
        };
      }
      return {
        id: item.id || makeId("li"),
        text: item.text || "",
        createdAt: item.createdAt || new Date().toISOString(),
        lang: item.lang || raw.lang || "en-IN"
      };
    });
    return {
      listKey: raw.listKey,
      listDisplay: raw.listDisplay || raw.listKey,
      items,
      updatedAt: raw.updatedAt || new Date().toISOString(),
      lang: raw.lang || "en-IN",
      type: "list"
    };
  }

  function normalizeTask(raw) {
    return {
      id: raw.id,
      description: raw.description || raw.title || "",
      dueDate: raw.dueDate || "",
      dueTime: raw.dueTime || raw.due || "",
      completed: Boolean(raw.completed),
      createdAt: raw.createdAt || new Date().toISOString(),
      lang: raw.lang || "en-IN",
      type: "task"
    };
  }

  async function addNote(content, lang) {
    const db = await openDB();
    const now = new Date().toISOString();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("notes", "readwrite");
      const store = tx.objectStore("notes");
      const record = {
        content: content.trim(),
        createdAt: now,
        updatedAt: now,
        lang: lang || "en-IN",
        type: "note"
      };
      const req = store.add(record);
      req.onsuccess = () => resolve({ record: { ...record, id: req.result }, undo: { type: "note", id: req.result } });
      req.onerror = () => reject(req.error);
    });
  }

  async function addListItems(listKey, listDisplay, items, lang) {
    const db = await openDB();
    const now = new Date().toISOString();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("lists", "readwrite");
      const store = tx.objectStore("lists");
      const getReq = store.get(listKey);
      getReq.onsuccess = () => {
        const existing = getReq.result ? normalizeList(getReq.result) : null;
        const currentItems = existing ? existing.items.slice() : [];
        const addedIds = [];

        items.forEach((rawItem) => {
          const clean = (typeof rawItem === "string" ? rawItem : rawItem.text || "").trim();
          if (clean && !currentItems.some((x) => x.text.toLowerCase() === clean.toLowerCase())) {
            const newItem = { id: makeId("li"), text: clean, createdAt: now, lang: lang || "en-IN" };
            currentItems.push(newItem);
            addedIds.push(newItem.id);
          }
        });

        const record = {
          listKey,
          listDisplay: listDisplay || (existing && existing.listDisplay) || listKey,
          items: currentItems,
          lang: lang || "en-IN",
          updatedAt: now,
          type: "list"
        };
        const putReq = store.put(record);
        putReq.onsuccess = () =>
          resolve({
            record,
            undo: { type: "list_items", listKey, itemIds: addedIds, existedBefore: Boolean(existing) }
          });
        putReq.onerror = () => reject(putReq.error);
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async function addTask(description, dueDate, dueTime, lang) {
    const db = await openDB();
    const now = new Date().toISOString();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("tasks", "readwrite");
      const store = tx.objectStore("tasks");
      const record = {
        description: description.trim(),
        dueDate: (dueDate || "").trim(),
        dueTime: (dueTime || "").trim(),
        completed: false,
        createdAt: now,
        lang: lang || "en-IN",
        type: "task"
      };
      const req = store.add(record);
      req.onsuccess = () => resolve({ record: { ...record, id: req.result }, undo: { type: "task", id: req.result } });
      req.onerror = () => reject(req.error);
    });
  }

  async function toggleTask(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("tasks", "readwrite");
      const store = tx.objectStore("tasks");
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (!getReq.result) {
          reject(new Error("Task not found"));
          return;
        }
        const updated = normalizeTask(getReq.result);
        updated.completed = !updated.completed;
        const putReq = store.put(updated);
        putReq.onsuccess = () => resolve(updated);
        putReq.onerror = () => reject(putReq.error);
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async function deleteNote(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("notes", "readwrite");
      const req = tx.objectStore("notes").delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteTask(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("tasks", "readwrite");
      const req = tx.objectStore("tasks").delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteListItem(listKey, itemId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("lists", "readwrite");
      const store = tx.objectStore("lists");
      const getReq = store.get(listKey);
      getReq.onsuccess = () => {
        if (!getReq.result) {
          resolve(false);
          return;
        }
        const list = normalizeList(getReq.result);
        list.items = list.items.filter((it) => it.id !== itemId);
        if (list.items.length === 0) {
          const delReq = store.delete(listKey);
          delReq.onsuccess = () => resolve(true);
          delReq.onerror = () => reject(delReq.error);
        } else {
          list.updatedAt = new Date().toISOString();
          const putReq = store.put(list);
          putReq.onsuccess = () => resolve(true);
          putReq.onerror = () => reject(putReq.error);
        }
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async function undoLastOperation(undoToken) {
    if (!undoToken) return false;
    if (undoToken.type === "note") {
      await deleteNote(undoToken.id);
      return true;
    }
    if (undoToken.type === "task") {
      await deleteTask(undoToken.id);
      return true;
    }
    if (undoToken.type === "list_items") {
      if (!undoToken.itemIds || undoToken.itemIds.length === 0) return false;
      for (const itemId of undoToken.itemIds) {
        await deleteListItem(undoToken.listKey, itemId);
      }
      return true;
    }
    return false;
  }

  async function getAllFromStore(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllMemory() {
    const [rawNotes, rawLists, rawTasks] = await Promise.all([
      getAllFromStore("notes"),
      getAllFromStore("lists"),
      getAllFromStore("tasks")
    ]);
    const notes = rawNotes.map(normalizeNote).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    const lists = rawLists.map(normalizeList).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const tasks = rawTasks.map(normalizeTask).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return { notes, lists, tasks };
  }

  async function queryMemory(spec) {
    const { notes, lists, tasks } = await getAllMemory();
    const scope = spec.scope || spec.target || "all";
    const listKey = (spec.listKey || "").toLowerCase().trim();
    const queryText = (spec.queryText || "").toLowerCase().trim();

    if (scope === "lists" || scope === "list") {
      if (listKey) {
        const match = lists.find(
          (l) =>
            l.listKey.toLowerCase() === listKey ||
            (l.listDisplay && l.listDisplay.toLowerCase() === listKey)
        );
        if (match && match.items.length > 0) {
          return { found: true, type: "list", list: match };
        }
        return { found: false, type: "list" };
      }
      if (lists.length > 0) {
        return { found: true, type: "list", list: lists[0] };
      }
      return { found: false, type: "list" };
    }

    if (scope === "tasks") {
      if (tasks.length === 0) return { found: false, type: "tasks" };
      if (!queryText) return { found: true, type: "tasks", items: tasks };
      const filtered = tasks.filter((t) =>
        (t.description + " " + t.dueDate + " " + t.dueTime).toLowerCase().includes(queryText)
      );
      return filtered.length > 0 ? { found: true, type: "tasks", items: filtered } : { found: false, type: "tasks" };
    }

    if (scope === "notes") {
      if (notes.length === 0) return { found: false, type: "notes" };
      if (!queryText) return { found: true, type: "notes", items: notes };
      const filtered = notes.filter((n) => n.content.toLowerCase().includes(queryText));
      return filtered.length > 0 ? { found: true, type: "notes", items: filtered } : { found: false, type: "notes" };
    }

    const hits = [];
    if (queryText) {
      lists.forEach((l) => {
        if (
          l.listKey.toLowerCase().includes(queryText) ||
          l.items.some((it) => it.text.toLowerCase().includes(queryText))
        ) {
          hits.push(`${l.listDisplay}: ${l.items.map((i) => i.text).join(", ")}`);
        }
      });
      tasks.forEach((t) => {
        if ((t.description + " " + t.dueDate + " " + t.dueTime).toLowerCase().includes(queryText)) {
          const dueStr = [t.dueDate, t.dueTime].filter(Boolean).join(" ");
          hits.push(dueStr ? `${t.description} (${dueStr})` : t.description);
        }
      });
      notes.forEach((n) => {
        if (n.content.toLowerCase().includes(queryText)) {
          hits.push(n.content);
        }
      });
    }

    return hits.length > 0 ? { found: true, type: "any", items: hits } : { found: false, type: "any" };
  }

  function searchMemoryRecords(memory, query, filter) {
    const q = (query || "").toLowerCase().trim();
    const f = filter || "all";
    const results = [];

    if (f === "all" || f === "notes") {
      memory.notes.forEach((n) => {
        if (!q || n.content.toLowerCase().includes(q)) {
          results.push({ category: "notes", id: n.id, content: n.content, date: n.createdAt, due: "" });
        }
      });
    }
    if (f === "all" || f === "lists") {
      memory.lists.forEach((l) => {
        l.items.forEach((it) => {
          if (!q || it.text.toLowerCase().includes(q) || l.listDisplay.toLowerCase().includes(q)) {
            results.push({
              category: "lists",
              id: it.id,
              listKey: l.listKey,
              listName: l.listDisplay,
              content: `${l.listDisplay}: ${it.text}`,
              date: it.createdAt,
              due: ""
            });
          }
        });
      });
    }
    if (f === "all" || f === "tasks") {
      memory.tasks.forEach((t) => {
        const dueStr = [t.dueDate, t.dueTime].filter(Boolean).join(" ");
        if (!q || t.description.toLowerCase().includes(q) || dueStr.toLowerCase().includes(q)) {
          results.push({
            category: "tasks",
            id: t.id,
            content: t.description,
            completed: t.completed,
            date: t.createdAt,
            due: dueStr
          });
        }
      });
    }
    return results.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }

  async function exportAll() {
    const data = await getAllMemory();
    return {
      app: "Vaani",
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      notes: data.notes,
      lists: data.lists,
      tasks: data.tasks
    };
  }

  function validateImportData(parsed) {
    if (!parsed || typeof parsed !== "object") {
      return { valid: false, error: "Not an object" };
    }
    if (parsed.schemaVersion !== SCHEMA_VERSION) {
      return { valid: false, error: "Unsupported schemaVersion" };
    }
    if (!Array.isArray(parsed.notes) || !Array.isArray(parsed.lists) || !Array.isArray(parsed.tasks)) {
      return { valid: false, error: "Missing notes/lists/tasks arrays" };
    }
    for (const n of parsed.notes) {
      if (!n || typeof (n.content || n.text) !== "string") return { valid: false, error: "Invalid note" };
    }
    for (const l of parsed.lists) {
      if (!l || typeof l.listKey !== "string" || !Array.isArray(l.items)) return { valid: false, error: "Invalid list" };
    }
    for (const t of parsed.tasks) {
      if (!t || typeof (t.description || t.title) !== "string") return { valid: false, error: "Invalid task" };
    }
    return {
      valid: true,
      counts: { notes: parsed.notes.length, lists: parsed.lists.length, tasks: parsed.tasks.length }
    };
  }

  async function importAll(parsed) {
    const check = validateImportData(parsed);
    if (!check.valid) throw new Error(check.error);

    let imported = 0;
    for (const n of parsed.notes) {
      const content = (n.content || n.text || "").trim();
      if (content) {
        await addNote(content, n.lang || "en-IN");
        imported += 1;
      }
    }
    for (const l of parsed.lists) {
      const itemTexts = l.items.map((it) => (typeof it === "string" ? it : it.text || "")).filter(Boolean);
      if (itemTexts.length > 0) {
        await addListItems(l.listKey, l.listDisplay || l.listKey, itemTexts, l.lang || "en-IN");
        imported += itemTexts.length;
      }
    }
    for (const t of parsed.tasks) {
      const desc = (t.description || t.title || "").trim();
      if (desc) {
        await addTask(desc, t.dueDate || "", t.dueTime || "", t.lang || "en-IN");
        imported += 1;
      }
    }
    return imported;
  }

  async function clearAll() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["notes", "lists", "tasks"], "readwrite");
      tx.objectStore("notes").clear();
      tx.objectStore("lists").clear();
      tx.objectStore("tasks").clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  global.VaaniDB = {
    SCHEMA_VERSION,
    addNote,
    addListItems,
    addTask,
    toggleTask,
    deleteNote,
    deleteTask,
    deleteListItem,
    undoLastOperation,
    getAllMemory,
    queryMemory,
    searchMemoryRecords,
    exportAll,
    validateImportData,
    importAll,
    clearAll
  };
})(typeof window !== "undefined" ? window : globalThis);
