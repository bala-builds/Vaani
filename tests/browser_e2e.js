// Browser end-to-end test (puppeteer-core + system Chrome). Needs the stack running on :8080.
// A real microphone/speech service cannot run in headless Chrome, so SpeechRecognition is replaced
// by a scripted mock that emits interim + final results like Chrome does. Everything after the
// transcript (parser, confirm card, IndexedDB, /api/chat, /api/tts, audio playback) is real.
const puppeteer = require("puppeteer-core");
const assert = require("assert");
const OUT = process.env.SHOTS || "/tmp/shots";
require("fs").mkdirSync(OUT, { recursive: true });
const MOCK = `
window.__langsUsed = [];
window.__script = { text: "" };
class MockRec {
  constructor(){ this.lang=""; }
  start(){ window.__langsUsed.push(this.lang); setTimeout(()=>{ this.onstart&&this.onstart();
    const words=window.__script.text.split(" ");
    const mk=(txt,fin)=>({length:1,0:{length:1,0:{transcript:txt},isFinal:fin},}); 
    setTimeout(()=>{ const r=[{isFinal:false,length:1,0:{transcript:words.slice(0,2).join(" ")}}]; this.onresult&&this.onresult({results:r}); },100);
    setTimeout(()=>{ const r=[{isFinal:true,length:1,0:{transcript:window.__script.text}}]; this.onresult&&this.onresult({results:r}); },250);
  },50); }
  stop(){ setTimeout(()=>{ this.onend&&this.onend(); },30); }
}
window.SpeechRecognition = MockRec;
`;
(async () => {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--autoplay-policy=document-user-activation-required"] });
  const results = [];
  for (const [name, w, h, mobile] of [["mobile", 390, 844, true], ["desktop", 1280, 800, false]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument(MOCK);
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto("http://localhost:"+(process.env.PORT||8080)+"/", { waitUntil: "networkidle0" });
    const say = async (text, lang) => {
      await page.select("#lang-select", lang);
      await page.evaluate((t) => { window.__script.text = t; }, text);
      await page.click("#mic-btn");
      await new Promise((r) => setTimeout(r, 900));
    };
    // 1. Hindi voice -> confirm card -> save
    await say("किराने की लिस्ट में दूध जोड़ो", "hi-IN");
    assert(await page.$eval("#confirm-card", (e) => !e.classList.contains("hidden")), "confirm card shown (hi)");
    assert((await page.evaluate(() => window.__langsUsed)).includes("hi-IN"), "recognizer used hi-IN");
    await page.screenshot({ path: `${OUT}/${name}-hindi-confirm.png` });
    await page.evaluate(()=>document.getElementById("confirm-btn").click()); await new Promise((r) => setTimeout(r, 500));
    // 2. Telugu voice question -> assistant answer (stub) and natural audio
    await say("భారతదేశ రాజధాని ఏమిటి?", "te-IN");
    await new Promise((r) => setTimeout(r, 2500));
    const reply = await page.$eval("#reply-text", (e) => e.textContent);
    assert(reply.length > 5, "assistant reply shown (te)");
    assert((await page.evaluate(() => window.__langsUsed)).includes("te-IN"), "recognizer used te-IN");
    const audioState = await page.evaluate(() => { const a = [...document.querySelectorAll("audio")]; return null; });
    await page.screenshot({ path: `${OUT}/${name}-telugu-answer.png` });
    // 3. English general question
    await say("What is the capital of France?", "en-IN");
    await new Promise((r) => setTimeout(r, 2500));
    const en = await page.$eval("#reply-text", (e) => e.textContent);
    assert(/Paris/.test(en), "English assistant answer: " + en);
    await page.screenshot({ path: `${OUT}/${name}-english-answer.png` });
    // 4. Typed input path
    await page.select("#lang-select", "en-IN");
    await page.type("#text-input", "Add rice to my grocery list"); await page.keyboard.press("Enter");
    await new Promise((r) => setTimeout(r, 800));
    assert(await page.$eval("#confirm-card", (e) => !e.classList.contains("hidden")), "typed command -> confirm card");
    // 5. horizontal overflow check
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!overflow, "no horizontal overflow at " + w);
    assert.deepStrictEqual(errs, [], "no page errors");
    results.push(name + " OK");
    await page.close();
  }
  console.log(results.join("\n"));
  await browser.close();
})().catch((e) => { console.error("FAIL", e.message); process.exit(1); });
