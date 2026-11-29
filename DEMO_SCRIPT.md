# Vaani — Demo Script (Under 3 Minutes)

**Pre-flight:** Start with `docker compose up --build` and open `http://localhost:8080` in Google Chrome with an empty IndexedDB state.

- **0:00–0:20 — Problem & Vaani:** Show the single-screen dashboard (`Your voice. Your language. Your memory.`) and highlight the **"Designed around your control"** card (nothing saves without permission, records stay in browser).
- **0:20–0:55 — Save in Hindi + Confirm:** Switch language to **हिंदी**. Tap the mic (or click example) for **"किराने की लिस्ट में दूध जोड़ो"**. Point out the **Understood Action** review card (`लिस्ट में जोड़ें · किराना (Grocery) · दूध`) and tap **पुष्टि करें और सेव करें**. Show the **Undo** option and Lists count updating to `1`.
- **0:55–1:20 — Cross-Language Retrieval in Telugu:** Switch language to **తెలుగు**. Ask **"నా కిరాణా జాబితాలో ఏముంది"**. Confirm search—Vaani retrieves and speaks back the saved `दूध` item from the Grocery list.
- **1:20–1:45 — English Task with Due Time:** Switch to **English** (`Needle 3 · English`). Say **"Remind me to call Ramesh tomorrow at 6 pm"**. Show the parsed due date and `18:00` due time, then confirm to save.
- **1:45–2:10 — Review, Edit, Confirm Workflow:** Say **"Remember my exam is on Friday"**, tap **Edit**, update the text to `"Remember my math exam is on Friday"`, tap **Re-check**, and confirm to save.
- **2:10–2:30 — Honest Unknown & Unsupported:** Ask `"What is my passport number?"` → Vaani replies **"I do not have that saved."** Say `"Book me a flight."` → Vaani explicitly rejects it.
- **2:30–2:50 — Search, Export & Privacy:** Open **My Memory** to filter/search saved records, then open **Data & Privacy** to show **Export JSON** (`"Your memories belong to you."`).
