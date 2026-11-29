// Browser end-to-end test (puppeteer-core + system Chrome). Needs the stack running on :8080.
// A real microphone/speech service cannot run in headless Chrome, so SpeechRecognition is replaced
// by a scripted mock that emits interim + final results like Chrome does. Everything after the
// transcript (parser, confirm card, IndexedDB, /api/chat, /api/tts, audio playback) is real.
const fs = require("fs");
const assert = require("assert");
const puppeteer = require("puppeteer-core");

const OUT = process.env.SHOTS || "/tmp/shots";
fs.mkdirSync(OUT, { recursive: true });

function resolveChromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ];
  return candidates.find((p) => fs.existsSync(p)) || candidates[0];
}

const MOCK = `
window.__langsUsed = [];
window.__script = { text: "" };
class MockRec {
  constructor() { this.lang = ""; }
  start() {
    window.__langsUsed.push(this.lang);
    setTimeout(() => {
      this.onstart && this.onstart();
      const words = window.__script.text.split(" ");
      setTimeout(() => {
        const r = [{ isFinal: false, length: 1, 0: { transcript: words.slice(0, 2).join(" ") } }];
        this.onresult && this.onresult({ results: r });
      }, 100);
      setTimeout(() => {
        const r = [{ isFinal: true, length: 1, 0: { transcript: window.__script.text } }];
        this.onresult && this.onresult({ results: r });
      }, 250);
    }, 50);
  }
  stop() { setTimeout(() => { this.onend && this.onend(); }, 30); }
}
window.SpeechRecognition = MockRec;
`;

(async () => {
  const browser = await puppeteer.launch({
    executablePath: resolveChromePath(),
    headless: "new",
    args: ["--no-sandbox", "--autoplay-policy=document-user-activation-required"],
  });
  const baseUrl = "http://localhost:" + (process.env.PORT || 8080) + "/";
  const results = [];

  for (const [name, w, h, mobile] of [["mobile", 390, 844, true], ["desktop", 1280, 800, false]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(MOCK);

    const errs = [];
    page.on("pageerror", (e) => errs.push("pageerror: " + String(e)));
    page.on("console", (msg) => {
      if (msg.type() === "error") errs.push("console.error: " + msg.text());
    });

    await page.goto(baseUrl, { waitUntil: "networkidle0" });

    // Dismiss first-visit welcome & onboarding tour (and verify repeat visit skips them)
    if (await page.$eval("#welcome-screen", (e) => !e.classList.contains("hidden"))) {
      await page.click("#welcome-start-btn");
      await page.waitForFunction(() => document.getElementById("welcome-screen").classList.contains("hidden"), { timeout: 2000 });
    }
    if (await page.$eval("#tour-tooltip", (e) => !e.classList.contains("hidden"))) {
      await page.click("#tour-skip-btn");
      assert(await page.$eval("#tour-tooltip", (e) => e.classList.contains("hidden")), "tour skipped");
    }

    const say = async (text, lang) => {
      const prevCount = await page.$$eval("#chat-thread .chat-msg.assistant", (els) => els.length);
      await page.select("#lang-select", lang);
      await page.evaluate((t) => { window.__script.text = t; }, text);
      await page.evaluate(() => document.getElementById("mic-btn").click());
      await new Promise((r) => setTimeout(r, 400));
      await page.waitForFunction(
        (prev) => !document.getElementById("mic-btn").classList.contains("listening") &&
              (!document.getElementById("confirm-card").classList.contains("hidden") ||
               document.querySelectorAll("#chat-thread .chat-msg.assistant").length > prev),
        { timeout: 15000 },
        prevCount
      );
    };

    // 1. Hindi voice -> confirm card -> save
    await say("किराने की लिस्ट में दूध जोड़ो", "hi-IN");
    assert(await page.$eval("#confirm-card", (e) => !e.classList.contains("hidden")), "confirm card shown (hi)");
    assert((await page.evaluate(() => window.__langsUsed)).includes("hi-IN"), "recognizer used hi-IN");
    await page.screenshot({ path: `${OUT}/${name}-hindi-confirm.png` });
    const prevAfterSave = await page.$$eval("#chat-thread .chat-msg.assistant", (els) => els.length);
    await page.evaluate(() => document.getElementById("confirm-btn").click());
    await page.waitForFunction(
      (prev) => document.querySelectorAll("#chat-thread .chat-msg.assistant").length > prev,
      { timeout: 5000 },
      prevAfterSave
    );
    assert(await page.$eval("#reply-box", (e) => e.classList.contains("hidden")), "reply-box hidden to avoid duplicate");

    // 2. Cross-language ask-back in Telugu -> instant answer without confirm card
    await say("నా కిరాణా జాబితాలో ఏముంది", "te-IN");
    assert(await page.$eval("#confirm-card", (e) => e.classList.contains("hidden")), "query skips confirm card");
    const crossReply = await page.$$eval("#chat-thread .chat-msg.assistant", (els) => els[els.length - 1].textContent);
    assert(crossReply.includes("दूध"), "cross-language ask-back includes दूध: " + crossReply);
    assert((await page.evaluate(() => window.__langsUsed)).includes("te-IN"), "recognizer used te-IN");

    // 3. Telugu voice question -> assistant answer
    await say("భారతదేశ రాజధాని ఏమిటి?", "te-IN");
    const teReply = await page.$$eval("#chat-thread .chat-msg.assistant", (els) => els[els.length - 1].textContent);
    assert(teReply.length > 5 && teReply !== crossReply, "assistant reply shown (te)");
    await page.screenshot({ path: `${OUT}/${name}-telugu-answer.png` });

    // 4. Greeting -> instant reply without confirm card
    await say("hello", "en-IN");
    assert(await page.$eval("#confirm-card", (e) => e.classList.contains("hidden")), "greeting skips confirm card");

    // 5. English general question
    await say("What is the capital of France?", "en-IN");
    const enReply = await page.$$eval("#chat-thread .chat-msg.assistant", (els) => els[els.length - 1].textContent);
    assert(/Paris/i.test(enReply), "English assistant answer: " + enReply);
    await page.screenshot({ path: `${OUT}/${name}-english-answer.png` });

    // 6. Typed input path
    await page.select("#lang-select", "en-IN");
    await page.type("#text-input", "Add rice to my grocery list");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !document.getElementById("confirm-card").classList.contains("hidden"), { timeout: 5000 });
    assert(await page.$eval("#confirm-card", (e) => !e.classList.contains("hidden")), "typed command -> confirm card");

    // 7. Horizontal overflow & console error check
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!overflow, "no horizontal overflow at " + w);
    assert.deepStrictEqual(errs, [], "no page/console errors: " + errs.join("; "));

    results.push(name + " OK");
    await page.close();
  }

  console.log(results.join("\n"));
  await browser.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
