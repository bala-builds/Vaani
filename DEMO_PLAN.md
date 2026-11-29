# Vaani — Demo Plan (Under 3 Minutes)

**Setup before recording/presenting:**
1. Run `docker compose up` and open `http://localhost:8080` in Google Chrome.
2. Ensure microphone permission is granted (or keep the text input ready as backup).
3. Start with empty IndexedDB stores (`Notes: 0`, `Lists: 0`, `Tasks: 0`).

---

## Script (2 min 30 sec total)

### 1. Intro & Language Picker (0:00 – 0:25)
- Show the single main screen: three empty stores on the right, mic button and engine badge (`Cactus Needle 3 (Sidecar)`) on the left.
- Point out the honest privacy footer: browser speech recognition uses internet; saved data stays locally in IndexedDB.

### 2. Save in Hindi + Confirm Step (0:25 – 1:05)
- Click **हिंदी** in the language picker. Notice all labels, prompts, and the engine badge update from the single translation table.
- Tap the mic and say: **"किराने की लिस्ट में दूध जोड़ो"**
- Show that **nothing is saved yet**: the transcript and understood action card appear (`लिस्ट में जोड़ें — किराना (Grocery) + दूध`) with **पुष्टि करें (Confirm)**, **बदलें (Edit)**, and **रद्द करें (Cancel)**.
- Click **पुष्टि करें (Confirm)**. Vaani saves to IndexedDB, updates the Lists count to `1`, and speaks/displays the Hindi confirmation.

### 3. Retrieve in Telugu (1:05 – 1:40)
- Click **తెలుగు** in the language picker.
- Tap the mic and say: **"నా కిరాణా జాబితాలో ఏముంది"**
- Confirm the understood query action. Vaani reads back the Grocery list containing `दूध` (saved from Hindi!) and speaks the Telugu response.

### 4. English Task with Due Time (1:40 – 2:10)
- Click **English** in the language picker (badge shows `Cactus Needle 3 (Sidecar)`).
- Tap the mic and say: **"Remind me to call Ramesh tomorrow at 6 pm"**
- Show the understood task (`Add task — call Ramesh (tomorrow at 6 pm)`), tap **Confirm**, and point out the Tasks store updating to `1` with `Due: tomorrow at 6 pm`.

### 5. Honest Unknown Answer & Unsupported Rejection (2:10 – 2:45)
- Ask something never saved: **"What is on my hardware list?"** → Confirm → Vaani replies honestly: **"I do not have that."** (never invents items).
- Say an unsupported command: **"What is the weather today?"** → Vaani explicitly rejects it and asks to rephrase.
- (Optional 10s bonus): Stop the sidecar container (`docker compose stop sidecar`), run an English command, and show the badge switching to `JS Rule Parser (Fallback)` while still working seamlessly.
