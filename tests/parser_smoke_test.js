"use strict";

const assert = require("assert");
require("../web/i18n.js");
require("../web/parser.js");
require("../web/db.js");

const { parseWithRules } = globalThis.VaaniParser;
const { searchMemoryRecords, validateImportData, SCHEMA_VERSION } = globalThis.VaaniDB;

const FIXED_BASE = new Date("2026-11-28T10:00:00");

function runParserTests() {
  // 1. English note
  const enNote = parseWithRules("Remember that my college ID is in my backpack.", "en-IN", FIXED_BASE);
  assert.strictEqual(enNote.action, "add_note");
  assert.strictEqual(enNote.content, "my college ID is in my backpack");

  // 2. English list
  const enList = parseWithRules("Add milk to my grocery list.", "en-IN", FIXED_BASE);
  assert.strictEqual(enList.action, "add_list_item");
  assert.strictEqual(enList.listKey, "grocery");
  assert.deepStrictEqual(enList.items, ["milk"]);

  // 3. English multiple-item list
  const enMulti = parseWithRules("Add bread, eggs and rice to grocery", "en-IN", FIXED_BASE);
  assert.strictEqual(enMulti.action, "add_list_item");
  assert.strictEqual(enMulti.listKey, "grocery");
  assert.deepStrictEqual(enMulti.items, ["bread", "eggs", "rice"]);

  // 4. English task + relative date + 18:00
  const enTask = parseWithRules("Remind me to call Ramesh tomorrow at 6 pm", "en-IN", FIXED_BASE);
  assert.strictEqual(enTask.action, "add_task");
  assert.strictEqual(enTask.description, "call Ramesh");
  assert.strictEqual(enTask.dueDate, "2026-11-29");
  assert.strictEqual(enTask.dueTime, "18:00");

  // 5. English query
  const enQuery = parseWithRules("What is on my grocery list?", "en-IN", FIXED_BASE);
  assert.strictEqual(enQuery.action, "query");
  assert.strictEqual(enQuery.scope, "lists");
  assert.strictEqual(enQuery.listKey, "grocery");

  // 6. Hindi list
  const hiList = parseWithRules("किराने की लिस्ट में दूध जोड़ो", "hi-IN", FIXED_BASE);
  assert.strictEqual(hiList.action, "add_list_item");
  assert.strictEqual(hiList.listKey, "grocery");
  assert.deepStrictEqual(hiList.items, ["दूध"]);

  // 7. Hindi query
  const hiQuery = parseWithRules("मेरी किराने की लिस्ट में क्या है?", "hi-IN", FIXED_BASE);
  assert.strictEqual(hiQuery.action, "query");
  assert.strictEqual(hiQuery.scope, "lists");
  assert.strictEqual(hiQuery.listKey, "grocery");

  // 8. Telugu list
  const teList = parseWithRules("నా కిరాణా జాబితాలో పాలు చేర్చు", "te-IN", FIXED_BASE);
  assert.strictEqual(teList.action, "add_list_item");
  assert.strictEqual(teList.listKey, "grocery");
  assert.deepStrictEqual(teList.items, ["పాలు"]);

  // 9. Telugu query
  const teQuery = parseWithRules("నా కిరాణా జాబితాలో ఏముంది", "te-IN", FIXED_BASE);
  assert.strictEqual(teQuery.action, "query");
  assert.strictEqual(teQuery.scope, "lists");
  assert.strictEqual(teQuery.listKey, "grocery");

  // 10. Unsupported command
  const unsupported = parseWithRules("Book me a flight.", "en-IN", FIXED_BASE);
  assert.strictEqual(unsupported.action, "reject");
  assert.strictEqual(unsupported.reason, "unsupported");

  // 11. Ambiguous command
  const ambiguous = parseWithRules("Do something with my college.", "en-IN", FIXED_BASE);
  assert.strictEqual(ambiguous.action, "reject");
  assert.strictEqual(ambiguous.reason, "ambiguous");

  // 12. Empty command
  const empty = parseWithRules("   ", "en-IN", FIXED_BASE);
  assert.strictEqual(empty.action, "reject");
  assert.strictEqual(empty.reason, "empty");

  // 13. Greetings & general questions
  assert.strictEqual(parseWithRules("hi", "en-IN", FIXED_BASE).action, "greet");
  assert.strictEqual(parseWithRules("नमस्ते", "hi-IN", FIXED_BASE).action, "greet");
  assert.strictEqual(parseWithRules("నమస్కారం", "te-IN", FIXED_BASE).action, "greet");
  assert.strictEqual(parseWithRules("What is the capital of India?", "en-IN", FIXED_BASE).action, "ask_assistant");
  assert.strictEqual(parseWithRules("నీ పేరేంటి", "te-IN", FIXED_BASE).action, "ask_assistant");
  assert.strictEqual(parseWithRules("Write a short birthday wish", "en-IN", FIXED_BASE).action, "ask_assistant");
  assert.strictEqual(parseWithRules("Open YouTube", "en-IN", FIXED_BASE).action, "open_app");
  assert.strictEqual(parseWithRules("Switch to dark mode", "en-IN", FIXED_BASE).action, "set_theme");
  assert.strictEqual(parseWithRules("Open my tasks", "en-IN", FIXED_BASE).action, "open_view");

  console.log("Parser tests: 21/21 passed.");
}

function runStorageHelperTests() {
  const sampleMemory = {
    notes: [{ id: 1, content: "College ID is in backpack", createdAt: "2026-11-28T10:00:00Z" }],
    lists: [
      {
        listKey: "grocery",
        listDisplay: "Grocery",
        items: [{ id: "li_1", text: "milk", createdAt: "2026-11-28T10:05:00Z" }]
      }
    ],
    tasks: [
      { id: 1, description: "Call Ramesh", dueDate: "2026-11-29", dueTime: "18:00", completed: false, createdAt: "2026-11-28T10:10:00Z" }
    ]
  };

  assert.strictEqual(searchMemoryRecords(sampleMemory, "milk", "all").length, 1);
  assert.strictEqual(searchMemoryRecords(sampleMemory, "milk", "notes").length, 0);
  assert.strictEqual(searchMemoryRecords(sampleMemory, "Ramesh", "tasks").length, 1);
  assert.strictEqual(searchMemoryRecords(sampleMemory, "passport", "all").length, 0);

  const validExport = { schemaVersion: SCHEMA_VERSION, ...sampleMemory };
  assert.strictEqual(validateImportData(validExport).valid, true);
  assert.strictEqual(validateImportData({ schemaVersion: 999 }).valid, false);
  assert.strictEqual(validateImportData(null).valid, false);

  console.log("Storage & validation tests: passed.");
}

runParserTests();
runStorageHelperTests();
