// Browser test of the exam lockdown, driving the installed Google Chrome (headless, throwaway profile).
//   npm run test:browser   (server running with ALLOW_TEST_HOOKS=1; default http://localhost:3100)
// Creates its own "E2E UI" course (students E2EUI001..006, 9 questions, one with an image and a PDF) and deletes it afterwards.
import { chromium } from "playwright-core";
import { remoteSql } from "./lib/remote-sql.mjs";
import { readFile } from "node:fs/promises";

const BASE = process.argv[2] || "http://localhost:3100";
let pass = 0, fail = 0;
const failures = [];
const check = (name, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; failures.push(`${name} ${detail}`); console.log(`  ✗ ${name} ${detail}`); }
};
const section = (s) => console.log(`\n${s}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let adminCookie = "";
async function admin(path, method = "GET", body) {
  const res = await fetch(BASE + path, { method, headers: { "content-type": "application/json", cookie: adminCookie }, body: body ? JSON.stringify(body) : undefined });
  const c = res.headers.get("set-cookie");
  if (c) adminCookie = c.split(";")[0];
  return res.json();
}
const attempt = async (roll) => (await admin(`/api/admin/tests/${TEST}/attempts`)).find((x) => x.roll === roll);

const browser = await chromium.launch({ channel: "chrome", headless: true });

/** Opens a fresh student window, signs in with the roll and starts the exam in full screen. */
async function startExam(roll) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  // Record, in the page's own world, whether each blocked event was cancelled.
  await page.addInitScript(() => {
    window.__seen = [];
    for (const t of ["contextmenu", "copy", "paste", "cut", "selectstart", "keydown", "auxclick"]) {
      window.addEventListener(t, (e) => setTimeout(() => window.__seen.push({ t, key: e.key, prevented: e.defaultPrevented })), true);
    }
  });
  await page.goto(BASE + "/");
  await page.fill("#roll", roll);
  await page.click("text=Continue");
  await page.click('.test-row:has-text("UI Test")');
  await page.click("text=/Start in full screen|Continue in full screen/");
  await page.waitForSelector(".exam", { timeout: 15000 });
  await sleep(1200); // lockdown arms 800 ms after entering full screen
  return { ctx, page };
}
const submitted = (page) => page.waitForSelector("text=Submitted", { timeout: 15000 }).then(() => true).catch(() => false);

let saved = null;
let COURSE = 0, OTHER = 0, TEST = 0;
const sql = remoteSql(BASE);
async function cleanup() {
  await sql`delete from courses where name like 'E2E %'`;
  await sql`delete from students where roll like 'E2E%'`;
  await sql`delete from media m where not exists (select 1 from questions q where q.image_id = m.id or q.doc_id = m.id)`;
}
try {
  await cleanup();
  await admin("/api/admin/session", "POST", { password: process.env.ADMIN_PASSWORD });
  saved = await admin("/api/admin/settings"); // restored at the end
  await admin("/api/admin/settings", "PUT", { allowedIps: [] });
  // Seed: a course with 6 students and a 9-question test (one question with an image and a PDF),
  // plus a second course for E2EUI01 to check the student sees tests from both.
  COURSE = (await admin("/api/admin/courses", "POST", { name: "E2E UI Course", code: "UI100" })).id;
  OTHER = (await admin("/api/admin/courses", "POST", { name: "E2E Other Course", code: "OT200" })).id;
  await admin(`/api/admin/courses/${COURSE}/students`, "POST", { students: [1, 2, 3, 4, 5, 6].map((i) => ({ roll: `E2EUI0${i}`, name: `UI Student ${i}` })) });
  await admin(`/api/admin/courses/${OTHER}/students`, "POST", { students: [{ roll: "E2EUI01", name: "UI Student 1" }] });
  TEST = (await admin("/api/admin/tests", "POST", { courseId: COURSE, title: "UI Test" })).id;
  const otherTest = (await admin("/api/admin/tests", "POST", { courseId: OTHER, title: "Other Quiz" })).id;
  await admin(`/api/admin/tests/${TEST}/questions`, "POST", { questions: Array.from({ length: 8 }, (_, i) => ({ text: `UI question ${i + 1}: pick "right ${i + 1}"`, options: [`right ${i + 1}`, `wrong ${i + 1}a`, `wrong ${i + 1}b`, `wrong ${i + 1}c`], correct: 0 })) });
  await admin(`/api/admin/tests/${otherTest}/questions`, "POST", { text: "Other question", options: ["a", "b"], correct: 0 });
  const media = async (name, type, path) => {
    const fd = new FormData();
    fd.append("file", new Blob([await readFile(path)], { type }), name);
    const r = await fetch(BASE + "/api/admin/media", { method: "POST", headers: { cookie: adminCookie }, body: fd });
    return (await r.json()).id;
  };
  const img = await media("pattern.png", "image/png", new URL("./fixtures/pattern.png", import.meta.url));
  const pdf = await media("case-study.pdf", "application/pdf", new URL("./fixtures/case-study.pdf", import.meta.url));
  await admin(`/api/admin/tests/${TEST}/questions`, "POST", { text: "UI media question: open the document", options: ["right doc", "wrong doc a", "wrong doc b"], correct: 0, image_id: img, doc_id: pdf });
  await admin(`/api/admin/tests/${TEST}`, "PUT", { open: true, count: 9, duration_min: 30, max_violations: 0 });

  section("Student sees every course they are in (E2EUI01)");
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(BASE + "/");
    await page.fill("#roll", "e2eui01");
    await page.click("text=Continue");
    await page.waitForSelector(".test-row");
    const text = await page.textContent("main");
    check("list shows both courses and their tests", text.includes("E2E UI Course") && text.includes("E2E Other Course") && text.includes("UI Test") && text.includes("Other Quiz"));
    check("open test marked Open, closed test Not open yet", (await page.textContent('.test-row:has-text("UI Test")')).includes("Open") && (await page.textContent('.test-row:has-text("Other Quiz")')).includes("Not open yet"));
    await page.click('.test-row:has-text("Other Quiz")');
    check("a closed test explains it is not open and offers Refresh", (await page.textContent("main")).includes("not open yet") && (await page.$('button:has-text("Refresh")')) !== null);
    await page.click('button:has-text("Back")');
    check("Back returns to the list", (await page.$(".test-row")) !== null);
    await ctx.close();
  }

  section("Blocked actions do not end the exam (E2EUI02)");
  {
    const { ctx, page } = await startExam("E2EUI02");
    check("exam opens in real full screen", await page.evaluate(() => !!document.fullscreenElement));
    await page.evaluate(() => (window.__seen = []));
    await page.mouse.click(640, 300, { button: "right" });
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Meta+c");
    await page.keyboard.press("Control+v");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+p");
    await page.keyboard.press("Control+s");
    await page.keyboard.press("Control+u");
    await page.keyboard.press("F12");
    await page.keyboard.press("Control+Shift+I");
    await page.keyboard.press("F5");
    await page.mouse.click(640, 300, { button: "middle" });
    await page.mouse.dblclick(500, 200); // try selecting question text
    await sleep(300);
    const seen = await page.evaluate(() => window.__seen);
    const ctxMenu = seen.find((e) => e.t === "contextmenu");
    check("right-click menu blocked", ctxMenu?.prevented === true, JSON.stringify(ctxMenu));
    const keys = seen.filter((e) => e.t === "keydown" && e.key !== "Control" && e.key !== "Meta" && e.key !== "Shift");
    check("Ctrl/Cmd shortcuts, F5 and F12 blocked", keys.length >= 10 && keys.every((e) => e.prevented), JSON.stringify(keys.filter((k) => !k.prevented)));
    check("text selection blocked", await page.evaluate(() => String(window.getSelection()).trim() === ""));
    const copy = await page.evaluate(() => { const e = new ClipboardEvent("copy", { bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
    const paste = await page.evaluate(() => { const e = new ClipboardEvent("paste", { bubbles: true, cancelable: true }); document.body.dispatchEvent(e); return e.defaultPrevented; });
    check("copy and paste events blocked", copy && paste);
    check("still in the exam and full screen afterwards", (await page.$(".exam")) !== null && (await page.evaluate(() => !!document.fullscreenElement)));

    section("Answering, navigation and autosave (E2EUI02)");
    const qText = await page.textContent(".qtext");
    const right = qText.match(/"(right \S+)"|open the document/);
    await page.click(right?.[1] ? `.opt:has-text("${right[1]}")` : `.opt:has-text("right doc")`);
    await page.click("text=Next");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    check("arrow keys move between questions", (await page.textContent(".exam-q .eyebrow")).includes("Question 2"));
    await page.click(".opt >> nth=1"); // a wrong or right answer, either way an answer
    await page.click("text=Mark for review");
    check("marked for review shows in the grid", (await page.$(".cell.flag")) !== null);
    await page.click(".cell >> nth=0");
    check("grid jumps to a question, answer still selected", (await page.$(".opt.on")) !== null);
    await sleep(2000);
    check("header says answers saved", (await page.textContent(".exam-top")).includes("All answers saved"));
    let a = await attempt("E2EUI02");
    check("server has 2 saved answers", a.answered === 2, JSON.stringify(a));
    await page.click(".exam-top >> text=Submit");
    check("submit asks for confirmation with counts", (await page.textContent(".dialog")).includes("answered 2 of 9"));
    await page.click("text=Keep working");
    check("Keep working returns to the exam", (await page.$(".dialog")) === null && (await page.$(".exam")) !== null);
    await page.click(".exam-top >> text=Submit");
    await page.click('.dialog button:has-text("Submit")');
    check("submitted screen with score", await submitted(page) && (await page.textContent("main")).includes("/ 9"));
    check("left full screen after submitting", await page.evaluate(() => !document.fullscreenElement));
    a = await attempt("E2EUI02");
    check("server: submitted by student, 2 answers", a.status === "submitted" && a.reason === "Submitted by student" && a.violations === 0, JSON.stringify(a));
    await page.click("text=Back to my tests");
    await page.waitForSelector(".test-row");
    check("back on the list, the test shows the score", (await page.textContent('.test-row:has-text("UI Test")')).includes(`Score ${a.score}/9`));
    await page.click('.test-row:has-text("UI Test")');
    check("opening a finished test shows the score, no Start button", (await page.textContent("main")).includes("Your score") && (await page.$("text=Start in full screen")) === null);
    await ctx.close();
  }

  section("Leaving full screen submits (E2EUI01)");
  {
    const { ctx, page } = await startExam("E2EUI01");
    await page.click(".opt >> nth=0");
    await sleep(300);
    await page.evaluate(() => document.exitFullscreen());
    check("exam submitted on leaving full screen", await submitted(page));
    const a = await attempt("E2EUI01");
    check("reason 'Left full screen', violation logged, answer kept", a.reason === "Left full screen" && a.violations === 1 && a.answered === 1, JSON.stringify(a));
    await ctx.close();
  }

  section("Switching tab, window or app submits (E2EUI04)");
  {
    // Headless Chrome never loses focus, so fire exactly what a real browser fires on Alt+Tab / Cmd+Tab / a new window ...
    let { ctx, page } = await startExam("E2EUI04");
    await page.evaluate(() => window.dispatchEvent(new FocusEvent("blur")));
    let a = await attempt("E2EUI04");
    check("window losing focus (Alt+Tab, another app, another window) submits", (await submitted(page)) && (await attempt("E2EUI04")).reason === "Switched to another window or app", JSON.stringify(await attempt("E2EUI04")));
    await ctx.close();
    // ... and on a tab switch or minimise.
    await admin(`/api/admin/tests/${TEST}/attempts`, "POST", { roll: "E2EUI04", action: "reset" });
    ({ ctx, page } = await startExam("E2EUI04"));
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    check("tab hidden (switch tab, minimise) submits", (await submitted(page)) && (await attempt("E2EUI04")).reason === "Switched tab or minimised the window", JSON.stringify(await attempt("E2EUI04")));
    await ctx.close();
    // Several events from one action must count once (blur + hidden + leaving full screen together).
    await admin(`/api/admin/tests/${TEST}`, "PUT", { max_violations: 2 });
    await admin(`/api/admin/tests/${TEST}/attempts`, "POST", { roll: "E2EUI04", action: "reset" });
    ({ ctx, page } = await startExam("E2EUI04"));
    await page.evaluate(() => { window.dispatchEvent(new FocusEvent("blur")); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForSelector("text=Return to exam", { timeout: 5000 });
    await sleep(800);
    a = await attempt("E2EUI04");
    check("simultaneous events from one action count as one violation", a.violations === 1 && a.status === "in_progress", JSON.stringify(a));
    await admin(`/api/admin/tests/${TEST}`, "PUT", { max_violations: 0 });
    await ctx.close();
  }

  section("Reloading or closing the page submits (E2EUI05)");
  {
    const { ctx, page } = await startExam("E2EUI05");
    await page.click(".opt >> nth=0");
    await sleep(1500);
    await page.reload();
    await sleep(2500);
    let a = await attempt("E2EUI05");
    check("reload submits via beacon with the answer", a.status === "submitted" && a.answered === 1, JSON.stringify(a));
    await admin(`/api/admin/tests/${TEST}/attempts`, "POST", { roll: "E2EUI05", action: "reset" });
    const s2 = await startExam("E2EUI05");
    await s2.page.close({ runBeforeUnload: true });
    await sleep(2500);
    a = await attempt("E2EUI05");
    check("closing the tab submits", a.status === "submitted" && /Left or reloaded/.test(a.reason ?? ""), JSON.stringify(a));
    await s2.ctx.close();
    await ctx.close();
  }

  section("Warning mode: 1 warning, then submit (E2EUI03)");
  {
    await admin(`/api/admin/tests/${TEST}`, "PUT", { max_violations: 1 });
    const { ctx, page } = await startExam("E2EUI03");
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForSelector("text=Return to exam", { timeout: 5000 });
    check("first violation shows a warning, exam continues", (await page.textContent(".dialog")).includes("next one will submit"));
    let a;
    for (let i = 0; i < 10 && (a = await attempt("E2EUI03")).violations < 1; i++) await sleep(500);
    check("warning logged on the server, still writing", a.status === "in_progress" && a.violations === 1, JSON.stringify(a));
    await page.click("text=Return to exam");
    await sleep(900); // the lockdown re-arms 800 ms after returning; leave again straight away
    check("back in full screen", await page.evaluate(() => !!document.fullscreenElement) && (await page.$(".overlay")) === null);
    await page.evaluate(() => document.exitFullscreen());
    check("second violation submits", await submitted(page));
    a = await attempt("E2EUI03");
    check("server: submitted, 2 violations", a.status === "submitted" && a.violations === 2, JSON.stringify(a));
    await admin(`/api/admin/tests/${TEST}`, "PUT", { max_violations: 0 });
    await ctx.close();
  }

  section("Document reader (E2EUI06)");
  {
    const { ctx, page } = await startExam("E2EUI06");
    let found = false;
    for (let i = 0; i < 9 && !found; i++) {
      if (await page.$("text=Open document")) found = true;
      else await page.click(`.cell >> nth=${i + 1}`).catch(() => {});
    }
    check("question with image and document is in the paper", found);
    check("question image loads", await page.waitForFunction(() => { const i = document.querySelector(".qimg"); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 }).then(() => true).catch(() => false));
    await page.click("text=Open document");
    await page.waitForSelector(".reader canvas", { timeout: 15000 });
    check("PDF renders as canvas inside the site", await page.evaluate(() => document.querySelectorAll(".reader canvas").length >= 1));
    check("reader has no selectable text layer", await page.evaluate(() => !document.querySelector(".reader .textLayer")));
    await page.click("text=+");
    await page.mouse.click(640, 400, { button: "right" });
    await page.click(".reader >> text=Close");
    check("reading, zooming and closing do not count as violations", (await page.$(".exam")) !== null && (await attempt("E2EUI06")).violations === 0);
    await ctx.close();
  }

  section("Timer runs out (E2EUI06 with 1 minute)");
  {
    await admin(`/api/admin/tests/${TEST}/attempts`, "POST", { roll: "E2EUI06", action: "reset" });
    await admin(`/api/admin/tests/${TEST}`, "PUT", { duration_min: 1 });
    const { ctx, page } = await startExam("E2EUI06");
    await page.click(".opt >> nth=0");
    check("timer shows under a minute", /^00:[0-5]\d$/.test((await page.textContent(".timer")).trim()));
    const done = await page.waitForSelector("text=Submitted", { timeout: 75000 }).then(() => true).catch(() => false);
    const a = await attempt("E2EUI06");
    check("exam submits itself at 00:00 with the saved answer", done && a.status === "submitted" && a.reason === "Time is up" && a.answered === 1, JSON.stringify(a));
    await admin(`/api/admin/tests/${TEST}`, "PUT", { duration_min: 30 });
    await ctx.close();
  }

  section("Re-entry after a violation (E2EUI01)");
  {
    await admin(`/api/admin/tests/${TEST}/attempts`, "POST", { roll: "E2EUI01", action: "resume" });
    const { ctx, page } = await startExam("E2EUI01");
    check("student continues with earlier answer", (await page.textContent(".exam-side")).includes("1/9 answered"));
    await ctx.close();
  }

  section("Admin pages");
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE + "/admin");
    await page.fill("#pw", "wrong");
    await page.click('button:has-text("Sign in")');
    check("wrong admin password shows an error", await page.waitForSelector("text=Wrong password", { timeout: 8000 }).then(() => true).catch(() => false));
    await page.fill("#pw", process.env.ADMIN_PASSWORD);
    await page.click('button:has-text("Sign in")');
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.waitForSelector('a.list-row:has-text("E2E UI Course")', { timeout: 15000 });
    check("courses page lists courses with counts", (await page.textContent('a.list-row:has-text("E2E UI Course")')).includes("6 students"));
    check("lab network panel shown", (await page.textContent(".admin-main")).includes("Lab network"));
    await page.click('a.list-row:has-text("E2E UI Course")');
    await page.waitForSelector('a.list-row:has-text("UI Test")');
    check("course page lists its tests", (await page.textContent('a.list-row:has-text("UI Test")')).includes("9 questions in pool"));
    await page.click('.tab:has-text("Students")');
    await page.waitForSelector("td.mono");
    check("course students tab lists the roster", (await page.$$("td.mono")).length === 6);
    await page.click('.tab:has-text("Tests")');
    await page.click('a.list-row:has-text("UI Test")');
    await page.waitForSelector("td.mono", { timeout: 15000 });
    check("test results table lists the course's students", (await page.$$("td.mono")).length === 6);
    check("breadcrumbs show course and test", (await page.textContent(".crumbs")).includes("E2E UI Course") && (await page.textContent(".crumbs")).includes("UI Test"));
    for (const t of ["Questions", "Settings"]) {
      await page.click(`.tab:has-text("${t}")`);
      await sleep(800);
      check(`${t} tab renders`, (await page.textContent(".admin-main")).length > 50);
    }
    await page.click('.tab:has-text("Results")');
    await sleep(800);
    // Share the test with the other course through the dialog.
    await page.click('button:has-text("Share with other courses")');
    await page.waitForSelector('.share-row:has-text("E2E Other Course")');
    await page.check('.share-row:has-text("E2E Other Course") input[type=checkbox]');
    await page.click('.dialog button:has-text("Save")');
    await page.waitForSelector('button:has-text("Edit sharing")', { timeout: 10000 });
    const header = await page.textContent(".admin-main section");
    check("share dialog: test now lists both courses", header.includes("E2E UI Course") && header.includes("E2E Other Course"));
    await page.waitForSelector("th:has-text('Course')", { timeout: 10000 });
    check("results gain a Course column and a course filter", (await page.$('select[aria-label="Course"]')) !== null);
    await page.selectOption('select[aria-label="Course"]', { label: "E2E Other Course" });
    await sleep(300);
    check("course filter narrows the table to that course", (await page.$$("td.mono")).length === 1);
    // Create a course and test entirely through the UI.
    await page.goto(BASE + "/admin");
    await page.click('button:has-text("New course")');
    await page.fill("#cc", "UI900");
    await page.fill("#cn", "E2E Made In UI");
    await page.click('button:has-text("Create course")');
    await page.click('a.list-row:has-text("E2E Made In UI")');
    await page.click('button:has-text("New test")');
    await page.fill('input[aria-label="Test name"]', "Made In UI Quiz");
    await page.click('button:has-text("Create test")');
    await page.waitForSelector("text=Add question", { timeout: 15000 });
    check("new test opens on its Questions tab", (await page.textContent(".crumbs")).includes("Made In UI Quiz"));
    await page.click('button:has-text("Add question")');
    await page.fill("#qt", "What is 2 + 2?");
    const opts = await page.$$(".optedit .input");
    for (const [i, v] of ["3", "4", "5", "22"].entries()) await opts[i].fill(v);
    await page.check(".optedit >> nth=1 >> input[type=radio]");
    await page.click('button:has-text("Save question")');
    await page.waitForSelector("text=What is 2 + 2?", { timeout: 10000 });
    await page.waitForSelector("h1:has-text(\"1 question\")", { timeout: 10000 }).catch(() => {});
    const qText = await page.textContent(".admin-main");
    check("question added through the UI, correct answer B", qText.includes("1 question") && qText.includes("B. 4  ✓"), qText.replace(/\s+/g, " ").slice(0, 300));
    await page.click('button[aria-label="Open test"]');
    await page.waitForSelector("text=Test is open", { timeout: 10000 });
    check("test opened from the switch", true);
    check("no page errors in admin", errors.length === 0, errors.join("; "));
    await ctx.close();
  }
} catch (e) {
  fail++;
  failures.push(`crashed: ${e.stack}`);
  console.error(e);
} finally {
  if (saved) await admin("/api/admin/settings", "PUT", saved);
  await cleanup().catch(() => {});
  await sql.end();
  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (failures.length) console.log("Failures:\n- " + failures.join("\n- "));
  process.exit(fail ? 1 : 0);
}
