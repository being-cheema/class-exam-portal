// End-to-end test of the exam portal against a running deployment.
//   npm run test:api   (server running with ALLOW_TEST_HOOKS=1; default http://localhost:3100)
// Needs ADMIN_PASSWORD. Works alongside real data: it creates its own "E2E" courses and
// E2E-prefixed roll numbers, and deletes only those (and restores the network setting) when it finishes.
import { remoteSql } from "./lib/remote-sql.mjs";
import { deflateSync } from "node:zlib";

const BASE = process.argv[2] || process.env.BASE_URL || "http://localhost:3100";
const sql = remoteSql(BASE);
let pass = 0, fail = 0;
const failures = [];

function check(name, cond, detail = "") {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; failures.push(`${name} ${detail}`); console.log(`  ✗ ${name} ${detail}`); }
}
const section = (s) => console.log(`\n${s}`);

/** A browser-like client with its own cookie jar. */
function client() {
  const jar = new Map();
  async function req(path, { method = "GET", body, raw, headers = {} } = {}) {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload;
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = JSON.stringify(body); h["content-type"] = "application/json"; }
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
    }
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : type.startsWith("text") ? await res.text() : await res.arrayBuffer();
    return { status: res.status, data, headers: res.headers };
  }
  return { req, jar };
}

function png() {
  const w = 40, h = 20, rows = [];
  for (let y = 0; y < h; y++) { rows.push(0); for (let x = 0; x < w; x++) rows.push(...((x + y) % 2 ? [0, 0, 0] : [255, 255, 255])); }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows))), chunk("IEND", Buffer.alloc(0))]);
}
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
function upload(c, name, type, bytes) {
  const fd = new FormData();
  fd.append("file", new Blob([bytes], { type }), name);
  return c.req("/api/admin/media", { method: "POST", raw: fd });
}

let savedSettings = null;
/** Removes only what this suite created, and restores the network setting. */
async function cleanup() {
  await sql`delete from courses where name like 'E2E %'`;
  await sql`delete from students where roll like 'E2E%'`;
  await sql`delete from media m where not exists (select 1 from questions q where q.image_id = m.id or q.doc_id = m.id)`;
  if (savedSettings) await sql`insert into settings (id, data) values (1, ${sql.json(savedSettings)}) on conflict (id) do update set data = excluded.data`;
}

async function main() {
  console.log(`Testing ${BASE}`);
  savedSettings = (await sql`select data from settings where id = 1`)[0]?.data ?? { allowedIps: [] };
  await cleanup(); // leftovers from an interrupted run
  const realStudents = (await sql`select count(distinct roll)::int n from enrolments where roll not like 'E2E%'`)[0].n;

  const admin = client();
  const anon = client();

  section("Admin access");
  for (const [m, p] of [["GET", "/api/admin/settings"], ["GET", "/api/admin/courses"], ["POST", "/api/admin/courses"], ["GET", "/api/admin/courses/1"], ["DELETE", "/api/admin/courses/1"],
    ["GET", "/api/admin/courses/1/students"], ["POST", "/api/admin/tests"], ["GET", "/api/admin/tests/1"], ["PUT", "/api/admin/tests/1"], ["GET", "/api/admin/tests/1/questions"],
    ["GET", "/api/admin/tests/1/attempts"], ["GET", "/api/admin/tests/1/export"], ["POST", "/api/admin/media"], ["PUT", "/api/admin/questions/1"]]) {
    const r = await anon.req(p, { method: m, body: m === "GET" ? undefined : {} });
    check(`${m} ${p} without login → 401`, r.status === 401, `got ${r.status}`);
  }
  const forged = client();
  forged.jar.set("adm", "eyJyb2xlIjoiYWRtaW4iLCJleHAiOjk5OTk5OTk5OTk5OTl9.forged");
  check("forged admin cookie rejected", (await forged.req("/api/admin/courses")).status === 401);
  check("wrong password rejected", (await anon.req("/api/admin/session", { method: "POST", body: { password: "nope" } })).status === 401);
  check("correct password accepted", (await admin.req("/api/admin/session", { method: "POST", body: { password: process.env.ADMIN_PASSWORD } })).status === 200);
  const who = await admin.req("/api/admin/session");
  check("session reports admin and IP", who.data.admin === true && !!who.data.ip);
  const myIp = who.data.ip;
  for (const p of ["/", "/admin", "/admin/course/1", "/admin/test/1"]) check(`page ${p} renders`, (await anon.req(p)).status === 200);
  await admin.req("/api/admin/settings", { method: "PUT", body: { allowedIps: [] } });

  section("Courses");
  let r = await admin.req("/api/admin/courses", { method: "POST", body: { name: "  ", code: "X" } });
  check("course without a name rejected", r.status === 400);
  r = await admin.req("/api/admin/courses", { method: "POST", body: { name: "E2E Data Structures", code: "CS201" } });
  check("course A created", r.status === 200 && r.data.id > 0);
  const A = r.data.id;
  r = await admin.req("/api/admin/courses", { method: "POST", body: { name: "E2E Physics", code: "PH101" } });
  const B = r.data.id;
  r = await admin.req("/api/admin/courses", { method: "POST", body: { name: "E2E Throwaway", code: "" } });
  const C = r.data.id;
  check("courses listed with counts", (await admin.req("/api/admin/courses")).data.filter((c) => c.name.startsWith("E2E")).length === 3);
  r = await admin.req(`/api/admin/courses/${A}`, { method: "PUT", body: { name: "E2E Data Structures & Algorithms", code: "CS201" } });
  check("course renamed", r.status === 200 && (await admin.req(`/api/admin/courses/${A}`)).data.name === "E2E Data Structures & Algorithms");
  check("missing course → 404", (await admin.req("/api/admin/courses/999999")).status === 404);

  section("Enrolment");
  const rosterA = Array.from({ length: 125 }, (_, i) => ({ roll: `E2E${String(i + 1).padStart(3, "0")}`, name: `Student ${i + 1}` }));
  r = await admin.req(`/api/admin/courses/${A}/students`, { method: "POST", body: { students: rosterA } });
  check("125 students enrolled in course A", r.data.count === 125);
  // Course B: 3 students shared with A (one typed in a different case) + 2 of its own.
  r = await admin.req(`/api/admin/courses/${B}/students`, { method: "POST", body: { students: [{ roll: "E2E001", name: "Student 1" }, { roll: "e2e002", name: "Student 2" }, { roll: "E2E003", name: "Student 3" }, { roll: "E2EPH1", name: "Physics Only" }, { roll: "E2EPH2", name: "Physics Two" }] } });
  check("5 students enrolled in course B", r.data.count === 5);
  const rowsB = (await admin.req(`/api/admin/courses/${B}/students`)).data;
  check("a roll in another letter case is the same student", rowsB.some((s) => s.roll === "E2E002") && !rowsB.some((s) => s.roll === "e2e002"));
  check("shared students show 2 courses", rowsB.find((s) => s.roll === "E2E001")?.courses === 2 && rowsB.find((s) => s.roll === "E2EPH1")?.courses === 1);
  r = await admin.req(`/api/admin/courses/${A}/students`, { method: "POST", body: { students: [{ roll: "E2E900", name: "x" }, { roll: "e2e900", name: "y" }] } });
  check("duplicate rolls in one upload rejected", r.status === 400);
  r = await admin.req(`/api/admin/courses/${A}/students`, { method: "POST", body: { students: [{ roll: "E2E001", name: "Renamed One" }] } });
  check("re-adding updates the name everywhere", (await admin.req(`/api/admin/courses/${B}/students`)).data.find((s) => s.roll === "E2E001").name === "Renamed One");
  await admin.req(`/api/admin/courses/${C}/students`, { method: "POST", body: { students: [{ roll: "E2E003", name: "Student 3" }, { roll: "E2EC1", name: "Only In C" }] } });

  section("Tests and questions");
  r = await admin.req("/api/admin/tests", { method: "POST", body: { courseId: A, title: "" } });
  check("test without a name rejected", r.status === 400);
  r = await admin.req("/api/admin/tests", { method: "POST", body: { courseId: 999999, title: "x" } });
  check("test in a missing course → 404", r.status === 404);
  const mk = async (course, title) => (await admin.req("/api/admin/tests", { method: "POST", body: { courseId: course, title } })).data.id;
  const A1 = await mk(A, "Quiz 1"), A2 = await mk(A, "Midterm"), B1 = await mk(B, "Unit test"), C1 = await mk(C, "Throwaway test");
  let t = (await admin.req(`/api/admin/tests/${A1}`)).data;
  check("new test has defaults (75 per student, 90 min, closed)", t.count === 75 && t.duration_min === 90 && t.open === false && t.course === "E2E Data Structures & Algorithms" && t.students === 125, JSON.stringify(t));
  r = await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { open: true } });
  check("cannot open a test with no questions", r.status === 400);
  r = await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { count: -5, duration_min: 99999, max_violations: 50, title: "" } });
  check("test settings clamped to safe ranges", r.data.count === 1 && r.data.duration_min === 600 && r.data.max_violations === 10 && r.data.title === "Quiz 1", JSON.stringify(r.data));
  await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { count: 75, duration_min: 60, max_violations: 0 } });
  for (const [bad, why] of [[{ text: "", options: ["a", "b"], correct: 0 }, "empty text"], [{ text: "q", options: ["a"], correct: 0 }, "one option"], [{ text: "q", options: ["a", ""], correct: 0 }, "empty option"], [{ text: "q", options: ["a", "b"], correct: 5 }, "answer out of range"], [{ text: "q", options: Array(9).fill("o"), correct: 0 }, "nine options"]]) {
    check(`question with ${why} rejected`, (await admin.req(`/api/admin/tests/${A1}/questions`, { method: "POST", body: bad })).status === 400);
  }
  r = await admin.req(`/api/admin/tests/${A1}/questions`, { method: "POST", body: { questions: [{ text: "ok", options: ["a", "b"], correct: 0 }, { text: "", options: ["a", "b"], correct: 0 }] } });
  check("bulk import with a bad row rejected whole, naming the row", r.status === 400 && /Row 2/.test(r.data.error));
  check("questions to a missing test → 404", (await admin.req(`/api/admin/tests/999999/questions`, { method: "POST", body: { text: "q", options: ["a", "b"], correct: 0 } })).status === 404);
  r = await upload(admin, "a.png", "image/png", png());
  const imgId = r.data.id;
  check("image upload", r.status === 200 && imgId > 0);
  r = await upload(admin, "case.pdf", "application/pdf", PDF);
  const pdfId = r.data.id;
  check("PDF upload", r.status === 200 && pdfId > 0);
  check("other file types rejected", (await upload(admin, "x.exe", "application/octet-stream", Buffer.from("MZ"))).status === 400);
  const big = await upload(admin, "big.png", "image/png", Buffer.alloc(4 * 1024 * 1024 + 10));
  check("file over 4 MB rejected", big.status === 400 || big.status === 413, `got ${big.status}`);
  const pool = (tag, n) => Array.from({ length: n }, (_, i) => ({ text: `${tag} question ${i + 1}`, options: [`${tag}${i + 1} opt0`, `${tag}${i + 1} opt1`, `${tag}${i + 1} opt2`, `${tag}${i + 1} opt3`], correct: i % 4 }));
  check("99 questions imported into Quiz 1", (await admin.req(`/api/admin/tests/${A1}/questions`, { method: "POST", body: { questions: pool("A1", 99) } })).data.count === 99);
  check("question with image and PDF saved", (await admin.req(`/api/admin/tests/${A1}/questions`, { method: "POST", body: { text: "A1 media question", options: ["m0", "m1", "m2"], correct: 2, image_id: imgId, doc_id: pdfId } })).status === 200);
  await admin.req(`/api/admin/tests/${A2}/questions`, { method: "POST", body: { questions: pool("A2", 10) } });
  await admin.req(`/api/admin/tests/${B1}/questions`, { method: "POST", body: { questions: pool("B1", 5) } });
  await admin.req(`/api/admin/tests/${C1}/questions`, { method: "POST", body: { questions: pool("C1", 3) } });
  const qlist = (data) => (Array.isArray(data) ? data : data.questions);
  let allA1 = qlist((await admin.req(`/api/admin/tests/${A1}/questions`)).data);
  check("each test keeps its own pool", allA1.length === 100 && qlist((await admin.req(`/api/admin/tests/${B1}/questions`)).data).length === 5 && allA1.every((q) => q.text.startsWith("A1")));
  r = await admin.req(`/api/admin/questions/${allA1[0].id}`, { method: "PUT", body: { text: "A1 question 1 (edited)", options: allA1[0].options, correct: allA1[0].correct } });
  check("question edited", r.status === 200 && qlist((await admin.req(`/api/admin/tests/${A1}/questions`)).data)[0].text.endsWith("(edited)"));
  check("editing a missing question → 404", (await admin.req(`/api/admin/questions/999999`, { method: "PUT", body: { text: "x", options: ["a", "b"], correct: 0 } })).status === 404);
  allA1 = qlist((await admin.req(`/api/admin/tests/${A1}/questions`)).data);
  const allQs = [...allA1, ...qlist((await admin.req(`/api/admin/tests/${A2}/questions`)).data), ...qlist((await admin.req(`/api/admin/tests/${B1}/questions`)).data)];
  const correctOf = new Map(allQs.map((x) => [x.id, x.options[x.correct]]));
  const correctIdx = (p, q) => p.questions.find((x) => x.id === q).options.indexOf(correctOf.get(q));
  const course = (await admin.req(`/api/admin/courses/${A}`)).data;
  check("course page lists its tests with pool sizes", course.tests.length === 2 && course.tests[0].questions === 100 && course.students === 125);

  section("Student sees only their own courses");
  const look = async (roll) => (await client().req("/api/exam/lookup", { method: "POST", body: { roll } }));
  r = await look("NOPE-NOT-A-ROLL");
  check("unknown roll → 404", r.status === 404);
  r = await look("  e2e001 ");
  const titles = r.data.tests?.map((x) => `${x.course}/${x.title}`).sort();
  check("student in A and B sees all 3 tests from both courses", r.status === 200 && r.data.name === "Renamed One" && titles.length === 3, JSON.stringify(titles));
  check("closed tests show as not open", r.data.tests.every((x) => x.open === false && x.state === "new"));
  check("question count per test reported (min of count and pool)", r.data.tests.find((x) => x.title === "Midterm").count === 10 && r.data.tests.find((x) => x.title === "Quiz 1").count === 75);
  check("no answers or scores leak in the list", !JSON.stringify(r.data).includes("correct") && r.data.tests.every((x) => x.score === undefined));
  r = await look("E2EPH1");
  check("student only in B sees only B's test", r.data.tests.length === 1 && r.data.tests[0].title === "Unit test");
  r = await look("E2E050");
  check("student only in A sees only A's tests", r.data.tests.length === 2 && r.data.tests.every((x) => x.course.startsWith("E2E Data")));

  section("Starting a test");
  const s1 = client();
  check("cannot start a closed test", (await s1.req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: A1 } })).status === 409);
  for (const id of [A1, A2, B1, C1]) await admin.req(`/api/admin/tests/${id}`, { method: "PUT", body: { open: true } });
  check("cannot start another course's test", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2EPH1", testId: A1 } })).status === 403);
  check("cannot start a missing test", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: 999999 } })).status === 404);
  check("cannot start with a bogus test id", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: "1; drop table x" } })).status === 404);
  check("paper without a session → 401", (await s1.req("/api/exam/paper")).status === 401);
  check("start succeeds (roll in any case)", (await s1.req("/api/exam/start", { method: "POST", body: { roll: "e2e001", testId: A1 } })).status === 200);
  const p1 = (await s1.req("/api/exam/paper")).data;
  check("paper names course and test", p1.course === "E2E Data Structures & Algorithms" && p1.title === "Quiz 1");
  check("exactly 75 questions, no repeats, only from this test", p1.questions.length === 75 && new Set(p1.questions.map((x) => x.id)).size === 75 && p1.questions.every((x) => x.text.startsWith("A1")));
  check("paper carries no answer key", !p1.questions.some((x) => "correct" in x));
  check("deadline ≈ 60 minutes ahead", Math.abs(p1.deadline - Date.now() - 60 * 60000) < 120000);
  let shuffled = 0;
  for (const x of p1.questions) if (x.options.length === 4 && x.options.join() !== [0, 1, 2, 3].map((k) => x.options[0].split(" ")[0] + " opt" + k).join()) shuffled++;
  check("options are shuffled", shuffled > 40, `${shuffled}/75`);
  const s2 = client();
  await s2.req("/api/exam/start", { method: "POST", body: { roll: "E2E002", testId: A1 } });
  const p2 = (await s2.req("/api/exam/paper")).data;
  check("two students get different selections", JSON.stringify(p1.questions.map((x) => x.id)) !== JSON.stringify(p2.questions.map((x) => x.id)));
  check("a second start of the same test is locked", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: A1 } })).status === 409);
  {
    const key = "page-key-0123456789abcdef";
    const k1 = client(), k2 = client(), k3 = client();
    const first = await k1.req("/api/exam/start", { method: "POST", body: { roll: "E2E009", testId: A1, startKey: key } });
    const firstPaper = (await k1.req("/api/exam/paper")).data;
    const again = await k2.req("/api/exam/start", { method: "POST", body: { roll: "E2E009", testId: A1, startKey: key } });
    const againPaper = (await k2.req("/api/exam/paper")).data;
    check("pressing Start again from the same page resumes the same paper", first.status === 200 && again.status === 200 && JSON.stringify(firstPaper.questions) === JSON.stringify(againPaper.questions));
    check("another page (different start key) is still locked", (await k3.req("/api/exam/start", { method: "POST", body: { roll: "E2E009", testId: A1, startKey: "other-page-key-0123456789" } })).status === 409);
    const race = await Promise.all([1, 2, 3, 4, 5].map((i) => client().req("/api/exam/start", { method: "POST", body: { roll: "E2E010", testId: A1, startKey: `racing-key-number-${i}-abcdef` } })));
    check("five screens racing to start: exactly one wins", race.filter((x) => x.status === 200).length === 1 && race.filter((x) => x.status === 409).length === 4, JSON.stringify(race.map((x) => x.status)));
    await sql`delete from attempts where test_id = ${A1} and roll in ('E2E009', 'E2E010')`;
  }
  r = await look("E2E001");
  check("list shows that test as locked, the others untouched", r.data.tests.find((x) => x.id === A1).state === "locked" && r.data.tests.find((x) => x.id === B1).state === "new");

  section("Media access");
  const withImg = [[s1, p1], [s2, p2]].find(([, p]) => p.questions.some((x) => x.image));
  check("anonymous media request → 403", (await anon.req(`/api/media/${imgId}`)).status === 403);
  check("admin can read media", (await admin.req(`/api/media/${pdfId}`)).status === 200);
  if (withImg) {
    check("student reads media in their own paper", (await withImg[0].req(`/api/media/${imgId}`)).status === 200 && (await withImg[0].req(`/api/media/${pdfId}`)).status === 200);
  } else console.log("  · media question not drawn this run (random)");
  const sB = client();
  await sB.req("/api/exam/start", { method: "POST", body: { roll: "E2EPH1", testId: B1 } });
  check("student in another test cannot read this test's media", (await sB.req(`/api/media/${imgId}`)).status === 403);
  // Files in the paper are given as public, unguessable, CDN-cached addresses.
  let mediaQ = [...p1.questions, ...p2.questions].find((x) => x.image);
  // Each student draws 75 of 100 questions: start a few more until someone has the image question.
  for (let i = 11; !mediaQ && i <= 30; i++) {
    const c = client();
    await c.req("/api/exam/start", { method: "POST", body: { roll: `E2E0${i}`, testId: A1 } });
    mediaQ = (await c.req("/api/exam/paper")).data.questions?.find((x) => x.image);
    await sql`delete from attempts where test_id = ${A1} and roll = ${`E2E0${i}`}`;
  }
  if (mediaQ) {
    check("paper gives image and document as file addresses, not database ids", /^\/api\/file\/[A-Za-z0-9_-]{20,}$/.test(mediaQ.image) && /^\/api\/file\/[A-Za-z0-9_-]{20,}$/.test(mediaQ.doc?.url ?? "") && mediaQ.doc.name === "case.pdf");
    const f1 = await anon.req(mediaQ.image);
    check("file address loads without a session (so the CDN can cache it)", f1.status === 200 && f1.headers.get("content-type") === "image/png");
    check("file is cacheable for a year by CDN and browser", /public/.test(f1.headers.get("cache-control")) && /immutable/.test(f1.headers.get("cache-control")));
    check("file is sandboxed (an SVG cannot run scripts)", /sandbox/.test(f1.headers.get("content-security-policy") ?? ""));
    check("PDF file loads", (await anon.req(mediaQ.doc.url)).headers.get("content-type") === "application/pdf");
  } else console.log("  · media question not drawn this run (random)");
  check("a made-up file address → 404", (await anon.req("/api/file/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")).status === 404);
  check("a malformed file address → 404", (await anon.req("/api/file/..%2F..%2Fetc")).status === 404);

  section("Saving, submitting and seeing the score");
  const ten = Object.fromEntries(p1.questions.slice(0, 10).map((x) => [x.id, correctIdx(p1, x.id)]));
  check("save accepted", (await s1.req("/api/exam/save", { method: "POST", body: { answers: ten, seq: 5 } })).status === 200);
  const wrong = Object.fromEntries(p1.questions.slice(0, 10).map((x) => [x.id, (correctIdx(p1, x.id) + 1) % 4]));
  await s1.req("/api/exam/save", { method: "POST", body: { answers: wrong, seq: 3 } });
  let [row] = await sql`select answers, seq from attempts where test_id = ${A1} and roll = 'E2E001'`;
  check("an older, out-of-order save is ignored", row.seq === 5 && Object.entries(ten).every(([k, v]) => row.answers[k] === v));
  await s1.req("/api/exam/save", { method: "POST", body: { answers: { ...ten, 999999: 0, [p1.questions[11].id]: 7, [p1.questions[12].id]: "1" }, seq: 6 } });
  [row] = await sql`select answers from attempts where test_id = ${A1} and roll = 'E2E001'`;
  check("invalid answers are dropped", Object.keys(row.answers).length === 10);
  check("malformed save → 400", (await s1.req("/api/exam/save", { method: "POST", body: { answers: ten, seq: "x" } })).status === 400);
  r = await s1.req("/api/exam/submit", { method: "POST", body: { answers: { ...ten, [p1.questions[10].id]: (correctIdx(p1, p1.questions[10].id) + 1) % 4 }, reason: "Submitted by student" } });
  check("submit returns the score straight away", r.status === 200 && r.data.score === 10 && r.data.total === 75, JSON.stringify(r.data));
  check("session ends after submit", (await s1.req("/api/exam/paper")).status === 401);
  r = await look("E2E001");
  const q1 = r.data.tests.find((x) => x.id === A1);
  check("test list shows the score for the finished test", q1.state === "submitted" && q1.score === 10 && q1.total === 75 && !!q1.submittedAt, JSON.stringify(q1));
  check("cannot start a submitted test again", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: A1 } })).status === 409);
  // The same student can now take their other tests, in both courses.
  const s1b = client();
  check("same student starts a test in their other course", (await s1b.req("/api/exam/start", { method: "POST", body: { roll: "E2E001", testId: B1 } })).status === 200);
  const pB = (await s1b.req("/api/exam/paper")).data;
  check("whole small pool (5) given, all from that test", pB.questions.length === 5 && pB.questions.every((x) => x.text.startsWith("B1")));
  r = await s1b.req("/api/exam/submit", { method: "POST", body: { answers: Object.fromEntries(pB.questions.map((x) => [x.id, correctIdx(pB, x.id)])), reason: "Submitted by student" } });
  check("full marks graded right", r.data.score === 5 && r.data.total === 5);
  r = await look("E2E001");
  check("list shows both scores, third test still open", r.data.tests.filter((x) => x.state === "submitted").length === 2 && r.data.tests.find((x) => x.id === A2).state === "new" && r.data.tests.find((x) => x.id === A2).open === true);

  section("Violations and time limit");
  const s4 = client();
  await s4.req("/api/exam/start", { method: "POST", body: { roll: "E2E004", testId: A1 } });
  const p4 = (await s4.req("/api/exam/paper")).data;
  r = await s4.req("/api/exam/submit", { method: "POST", raw: JSON.stringify({ answers: { [p4.questions[0].id]: correctIdx(p4, p4.questions[0].id) }, reason: "Left full screen" }), headers: { "content-type": "text/plain;charset=UTF-8" } });
  [row] = await sql`select status, score, reason, violations from attempts where test_id = ${A1} and roll = 'E2E004'`;
  check("beacon submit on leaving: graded, reason and violation logged", r.status === 200 && row.status === "submitted" && row.score === 1 && row.reason === "Left full screen" && row.violations.length === 1);
  const s5 = client();
  await s5.req("/api/exam/start", { method: "POST", body: { roll: "E2E005", testId: A1 } });
  await s5.req("/api/exam/save", { method: "POST", body: { answers: {}, seq: 1, violation: "Switched tab or minimised the window" } });
  [row] = await sql`select status, violations from attempts where test_id = ${A1} and roll = 'E2E005'`;
  check("warning mode: violation logged, test keeps running", row.status === "in_progress" && row.violations.length === 1);
  const s6 = client();
  await s6.req("/api/exam/start", { method: "POST", body: { roll: "E2E006", testId: A1 } });
  const p6 = (await s6.req("/api/exam/paper")).data;
  await s6.req("/api/exam/save", { method: "POST", body: { answers: Object.fromEntries(p6.questions.slice(0, 3).map((x) => [x.id, correctIdx(p6, x.id)])), seq: 1 } });
  await sql`update attempts set deadline = now() - interval '40 seconds' where test_id = ${A1} and roll = 'E2E006'`;
  check("saving after time is over is refused", (await s6.req("/api/exam/save", { method: "POST", body: { answers: {}, seq: 2 } })).status === 409);
  r = await s6.req("/api/exam/submit", { method: "POST", body: { answers: Object.fromEntries(p6.questions.slice(0, 20).map((x) => [x.id, correctIdx(p6, x.id)])), reason: "Time is up" } });
  check("late submit counts only answers saved in time", r.data.score === 3 && r.data.reason === "Time expired", JSON.stringify(r.data));
  const s7 = client();
  await s7.req("/api/exam/start", { method: "POST", body: { roll: "E2E007", testId: A1 } });
  await sql`update attempts set deadline = now() - interval '5 minutes' where test_id = ${A1} and roll = 'E2E007'`;
  r = await look("E2E007");
  check("abandoned attempt closes itself when the student next looks", r.data.tests.find((x) => x.id === A1).state === "submitted");

  section("Invigilator actions");
  const s8 = client();
  await s8.req("/api/exam/start", { method: "POST", body: { roll: "E2E008", testId: A1 } });
  const p8 = (await s8.req("/api/exam/paper")).data;
  await s8.req("/api/exam/save", { method: "POST", body: { answers: Object.fromEntries(p8.questions.slice(0, 5).map((x) => [x.id, 0])), seq: 1 } });
  const att = `/api/admin/tests/${A1}/attempts`;
  check("allow re-entry", (await admin.req(att, { method: "POST", body: { roll: "E2E008", action: "resume" } })).status === 200);
  check("list shows re-entry allowed", (await look("E2E008")).data.tests.find((x) => x.id === A1).state === "resume");
  const s8b = client();
  check("re-entry start works", (await s8b.req("/api/exam/start", { method: "POST", body: { roll: "E2E008", testId: A1 } })).status === 200);
  const p8b = (await s8b.req("/api/exam/paper")).data;
  check("same paper, answers, option order and deadline after re-entry", JSON.stringify(p8b.questions) === JSON.stringify(p8.questions) && Object.keys(p8b.answers).length === 5 && p8b.deadline === p8.deadline);
  check("old screen cut off after re-entry", (await s8.req("/api/exam/paper")).status === 401);
  check("re-entry is one-time", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2E008", testId: A1 } })).status === 409);
  await admin.req(att, { method: "POST", body: { roll: "E2E008", action: "submit" } });
  [row] = await sql`select status, reason from attempts where test_id = ${A1} and roll = 'E2E008'`;
  check("invigilator submit", row.status === "submitted" && row.reason === "Submitted by invigilator");
  check("re-entry refused once time is over", (await admin.req(att, { method: "POST", body: { roll: "E2E006", action: "resume" } })).status === 400);
  await admin.req(att, { method: "POST", body: { roll: "E2E001", action: "reset" } });
  r = await look("E2E001");
  check("reset clears only that test", r.data.tests.find((x) => x.id === A1).state === "new" && r.data.tests.find((x) => x.id === B1).state === "submitted");

  section("Results and export");
  const res = (await admin.req(att)).data;
  check("results list every enrolled student, and only them", res.length === 125 && !res.some((x) => x.roll === "E2EPH1"));
  check("results show status, score, reason, violations", res.find((x) => x.roll === "E2E004").violations === 1 && res.find((x) => x.roll === "E2E006").score === 3);
  check("course B's results are separate", (await admin.req(`/api/admin/tests/${B1}/attempts`)).data.length === 5);
  const csv = await admin.req(`/api/admin/tests/${A1}/export`);
  const lines = csv.data.trim().split("\n");
  check("CSV export: header + 125 rows, named after the test", lines[0].startsWith("Roll,Name,Course,Status,Score") && lines.length === 126 && /Quiz-1-results\.csv/.test(csv.headers.get("content-disposition")));

  section("Removing students and courses");
  await admin.req(`/api/admin/courses/${B}/students`, { method: "DELETE", body: { roll: "E2E001" } });
  r = await look("E2E001");
  check("removed from B: B's test and score gone, A's tests remain", r.data.tests.length === 2 && !r.data.tests.some((x) => x.id === B1));
  check("their B result is deleted", (await sql`select count(*)::int n from attempts where test_id = ${B1} and roll = 'E2E001'`)[0].n === 0);
  await admin.req(`/api/admin/courses/${C}/students`, { method: "DELETE", body: { roll: "E2EC1" } });
  check("a student in no course any more is removed entirely", (await look("E2EC1")).status === 404);
  await admin.req(`/api/admin/tests/${A2}`, { method: "DELETE" });
  check("deleting a test removes it from student lists", !(await look("E2E050")).data.tests.some((x) => x.id === A2));
  await admin.req(`/api/admin/courses/${C}`, { method: "DELETE" });
  check("deleting a course removes its tests and questions", (await admin.req(`/api/admin/courses/${C}`)).status === 404 && (await sql`select count(*)::int n from questions where test_id = ${C1}`)[0].n === 0);
  check("students of a deleted course stay in their other courses", (await look("E2E003")).data.tests.length >= 1);
  check("real enrolled students untouched", (await sql`select count(distinct roll)::int n from enrolments where roll not like 'E2E%'`)[0].n === realStudents);

  section("College network restriction");
  await admin.req("/api/admin/settings", { method: "PUT", body: { allowedIps: ["bad-ip"] } }).then((x) => check("invalid IP entry rejected", x.status === 400));
  await admin.req("/api/admin/settings", { method: "PUT", body: { allowedIps: ["203.0.113.0/24"] } });
  const off = client();
  check("lookup blocked off-campus", (await off.req("/api/exam/lookup", { method: "POST", body: { roll: "E2E010" } })).status === 403);
  check("start blocked off-campus", (await off.req("/api/exam/start", { method: "POST", body: { roll: "E2E010", testId: A1 } })).status === 403);
  check("an exam in progress is blocked too", (await s5.req("/api/exam/paper")).status === 403);
  r = await off.req("/");
  check("student page says not available", typeof r.data === "string" && r.data.includes("Not available here"));
  check("spoofed IP headers do not bypass it", (await off.req("/api/exam/lookup", { method: "POST", body: { roll: "E2E010" }, headers: { "x-forwarded-for": "203.0.113.5", "x-real-ip": "203.0.113.5" } })).status === 403);
  check("admin still works from anywhere", (await admin.req("/api/admin/courses")).status === 200);
  await admin.req("/api/admin/settings", { method: "PUT", body: { allowedIps: [myIp.includes(":") ? `${myIp}/128` : `${myIp.split(".").slice(0, 2).join(".")}.0.0/16`] } });
  check("allowed when the network is listed", (await off.req("/api/exam/lookup", { method: "POST", body: { roll: "E2E010" } })).status === 200);
  await admin.req("/api/admin/settings", { method: "PUT", body: { allowedIps: [] } });

  section("Load: 120 students at once on one test");
  await sql`delete from attempts where test_id = ${A1}`;
  await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { duration_min: 60 } });
  const crowd = rosterA.slice(0, 120).map((s) => ({ s, c: client() }));
  let t0 = Date.now();
  const starts = await Promise.all(crowd.map(({ s, c }) => c.req("/api/exam/start", { method: "POST", body: { roll: s.roll, testId: A1 } }).then((x) => x.status)));
  check(`120 simultaneous starts succeed (${Date.now() - t0} ms)`, starts.every((x) => x === 200), JSON.stringify(starts.filter((x) => x !== 200)));
  t0 = Date.now();
  const papers = await Promise.all(crowd.map(({ c }) => c.req("/api/exam/paper").then((x) => x.data)));
  check(`120 simultaneous papers load (${Date.now() - t0} ms)`, papers.every((p) => p.questions?.length === 75));
  const lat = [];
  for (let round = 1; round <= 5; round++) {
    const st = await Promise.all(crowd.map(({ c }, i) => {
      const p = papers[i];
      const answers = Object.fromEntries(p.questions.slice(0, round * 15).map((x) => [x.id, correctIdx(p, x.id)]));
      const ts = Date.now();
      return c.req("/api/exam/save", { method: "POST", body: { answers, seq: round } }).then((x) => { lat.push(Date.now() - ts); return x.status; });
    }));
    if (!st.every((x) => x === 200)) { check(`save round ${round}`, false, JSON.stringify(st.filter((x) => x !== 200))); break; }
  }
  lat.sort((a, b) => a - b);
  check(`600 saves (5 rounds × 120 at once) all succeed · median ${lat[300]} ms, p95 ${lat[570]} ms`, lat.length === 600);
  const subs = await Promise.all(crowd.map(({ c }) => c.req("/api/exam/submit", { method: "POST", body: { answers: {}, reason: "Submitted by student" } }).then((x) => x.data)));
  check("120 simultaneous submits succeed, each with its score", subs.every((x) => x.ok && x.score === 75 && x.total === 75));
  t0 = Date.now();
  const looks = await Promise.all(crowd.map(({ s }) => client().req("/api/exam/lookup", { method: "POST", body: { roll: s.roll } }).then((x) => x.data)));
  check(`120 simultaneous score look-ups (${Date.now() - t0} ms)`, looks.every((x) => x.tests.find((y) => y.id === A1)?.score === 75));

  section("Sharing a test with another course");
  // State here: course A (125 students, test A1 with results), course B (E2E002, E2E003, E2EPH1, E2EPH2; test B1).
  const share = (ids) => admin.req(`/api/admin/tests/${A1}/courses`, { method: "PUT", body: { courseIds: ids } });
  check("sharing with no course is refused", (await share([])).status === 400);
  check("sharing with a missing course is refused", (await share([A, 999999])).status === 404);
  check("share Quiz 1 with course B", (await share([A, B])).status === 200);
  t = (await admin.req(`/api/admin/tests/${A1}`)).data;
  check("test lists both courses, home first", t.courses.length === 2 && t.courses[0].id === A && t.courses[0].home && t.courses[1].id === B);
  check("student count covers both courses without double-counting", t.students === 127, `got ${t.students}`);
  r = await look("E2EPH1");
  const shared = r.data.tests.find((x) => x.id === A1);
  check("a course-B student now sees Quiz 1, under their own course", !!shared && shared.course === "E2E Physics" && r.data.tests.length === 2);
  const ph = client();
  check("they can start it", (await ph.req("/api/exam/start", { method: "POST", body: { roll: "E2EPH1", testId: A1, startKey: "share-test-key-0123456789" } })).status === 200);
  const pph = (await ph.req("/api/exam/paper")).data;
  check("their paper shows their own course and comes from the same pool", pph.course === "E2E Physics" && pph.questions.length === 75 && pph.questions.every((x) => x.text.startsWith("A1")));
  r = await ph.req("/api/exam/submit", { method: "POST", body: { answers: Object.fromEntries(pph.questions.map((x) => [x.id, correctIdx(pph, x.id)])), reason: "Submitted by student" } });
  check("graded like everyone else", r.data.score === 75);
  r = (await admin.req(`/api/admin/tests/${A1}/attempts`)).data;
  check("one results list for both courses, with a course for each student", r.length === 127 && r.find((x) => x.roll === "E2EPH1")?.course === "E2E Physics" && r.find((x) => x.roll === "E2E050")?.course.startsWith("E2E Data"));
  check("a student in both courses is listed once", r.filter((x) => x.roll === "E2E002").length === 1);
  const csv2 = await admin.req(`/api/admin/tests/${A1}/export`);
  check("CSV has a Course column", csv2.data.split("\n")[0].startsWith("Roll,Name,Course,") && csv2.data.includes("E2E Physics"));
  r = (await admin.req(`/api/admin/courses/${B}`)).data;
  const inB = r.tests.find((x) => x.id === A1);
  check("course B's page lists the shared test, marked as from course A", !!inB && inB.home === false && inB.home_course.startsWith("E2E Data"));
  check("course A's page shows it is shared with 1 more", (await admin.req(`/api/admin/courses/${A}`)).data.tests.find((x) => x.id === A1).shared_with === 1);
  check("courses list counts shared tests", (await admin.req("/api/admin/courses")).data.find((c) => c.id === B).tests === 2);
  check("opening and closing is one switch for every course", (await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { open: false } })).data.open === false && (await look("E2EPH1")).data.tests.find((x) => x.id === A1).open === false);
  await admin.req(`/api/admin/tests/${A1}`, { method: "PUT", body: { open: true } });
  // E2E002 is in both A and B and has a Quiz 1 result. Removing them from B must keep it (they still reach Quiz 1 through A).
  const before002 = (await sql`select count(*)::int n from attempts where test_id = ${A1} and roll = 'E2E002'`)[0].n;
  await admin.req(`/api/admin/courses/${B}/students`, { method: "DELETE", body: { roll: "E2E002" } });
  check("removing a student from one course keeps their result reachable through the other", before002 === 1 && (await sql`select count(*)::int n from attempts where test_id = ${A1} and roll = 'E2E002'`)[0].n === 1);
  check("stop sharing with B", (await share([A])).status === 200);
  check("course-B-only student loses the test and its result", !(await look("E2EPH1")).data.tests.some((x) => x.id === A1) && (await sql`select count(*)::int n from attempts where test_id = ${A1} and roll = 'E2EPH1'`)[0].n === 0);
  check("course-A students keep their results", (await sql`select count(*)::int n from attempts where test_id = ${A1}`)[0].n >= 120);
  check("a course-B-only student can no longer start it", (await client().req("/api/exam/start", { method: "POST", body: { roll: "E2EPH2", testId: A1 } })).status === 403);
  await share([A, B]);
  await admin.req(`/api/admin/courses/${A}`, { method: "DELETE" });
  t = (await admin.req(`/api/admin/tests/${A1}`)).data;
  check("deleting the home course keeps a shared test: B becomes its home", t.course_id === B && t.courses.length === 1 && t.questions === 100);
  check("course B students still see it", (await look("E2EPH2")).data.tests.some((x) => x.id === A1));
  check("results of students who were only in A are gone", (await admin.req(`/api/admin/tests/${A1}/attempts`)).data.length === 3);
  check("students who were only in A are removed", (await look("E2E050")).status === 404);

  section("Sign out");
  check("sign out", (await admin.req("/api/admin/session", { method: "DELETE" })).status === 200 && (await admin.req("/api/admin/courses")).status === 401);
}

try {
  await main();
} catch (e) {
  fail++;
  failures.push(`crashed: ${e.stack}`);
  console.error(e);
} finally {
  await cleanup();
  await sql.end();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (failures.length) console.log("Failures:\n- " + failures.join("\n- "));
  process.exit(fail ? 1 : 0);
}
