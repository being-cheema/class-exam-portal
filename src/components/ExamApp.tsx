"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Reader, { type Doc } from "./Reader";
import PackBrowser from "./PackBrowser";

type TestInfo = {
  id: number;
  title: string;
  course: string;
  code: string;
  count: number;
  durationMin: number;
  open: boolean;
  maxViolations: number;
  instructions: string;
  hasPack?: boolean;
  packOnly?: boolean;
  state: "new" | "resume" | "submitted" | "locked";
  score?: number;
  total?: number;
  submittedAt?: string;
  reason?: string;
};

type Me = { roll: string; name: string; tests: TestInfo[] };

type Question = { id: number; text: string; options: string[]; image: string | null; doc: Doc | null };

type Paper = {
  title: string;
  course: string;
  roll: string;
  name: string;
  deadline: number;
  now: number;
  answers: Record<string, number>;
  seq: number;
  maxViolations: number;
  violations: number;
  hasPack?: boolean;
  needsClosureToken?: boolean;
  closureAnswer?: string;
  questions: Question[];
};

type Done = { reason?: string; score?: number; total?: number };

type ReviewQ = {
  id: number;
  text: string;
  options: string[];
  chosen: number | null;
  correct: number;
  ok: boolean;
};
type Review = {
  roll: string;
  name: string;
  title: string;
  course: string;
  score: number | null;
  total: number;
  reason: string | null;
  questions: ReviewQ[];
  closure?: { expected: string; given: string; ok: boolean } | null;
};

const KEYS = "ABCDEFGH";

/** Every exam API call is safe to repeat, so network errors and server hiccups are retried before giving up. */
async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let lastError = "Something went wrong. Try again.";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 600 * i + Math.random() * 400));
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
    } catch {
      lastError = "Cannot reach the server. Check the network connection.";
      continue;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data as T;
    lastError = (data as { error?: string }).error || lastError;
    if (res.status < 500) break; // a real answer (wrong roll, locked, closed…): don't repeat it
  }
  throw new Error(lastError);
}

// Made once per page load; lets a repeated Start from this page pick up the same attempt.
const START_KEY = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}-${Math.random()}`;

/* ---------------- Full screen helpers (Chrome, Edge, Firefox, Safari) ---------------- */
type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
const fsElement = () => document.fullscreenElement ?? (document as FsDoc).webkitFullscreenElement ?? null;
async function enterFullscreen() {
  const el = document.documentElement as FsEl;
  const req = el.requestFullscreen
    ? el.requestFullscreen({ navigationUI: "hide" })
    : el.webkitRequestFullscreen
      ? el.webkitRequestFullscreen()
      : Promise.reject(new Error("This browser does not support full screen. Use Chrome, Edge or Firefox."));
  // Some embedded browsers never settle the request; don't leave the student waiting.
  await Promise.race([req, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), 4000))]);
  if (!fsElement()) throw new Error("Full screen did not start.");
}
function exitFullscreen() {
  const d = document as FsDoc;
  if (fsElement()) (d.exitFullscreen ?? d.webkitExitFullscreen)?.call(d).catch(() => {});
}

function Status({ t }: { t: TestInfo }) {
  if (t.state === "submitted") return <span className="pill solid">Score {t.score}/{t.total}</span>;
  if (t.state === "locked") return <span className="pill">Locked</span>;
  if (t.state === "resume") return <span className="pill">Re-entry allowed</span>;
  return t.open ? <span className="pill solid">Open</span> : <span className="pill">Not open yet</span>;
}

export default function ExamApp() {
  const [phase, setPhase] = useState<"roll" | "tests" | "confirm" | "exam" | "done" | "review">("roll");
  const [roll, setRoll] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [test, setTest] = useState<TestInfo | null>(null);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rollInput = useRef<HTMLInputElement>(null);

  // A student may type before the page finishes loading; pick up what is already in the box.
  useEffect(() => {
    const typed = rollInput.current?.value;
    if (typed) setRoll(typed);
  }, []);

  async function load(r: string) {
    const data = await api<Me>("/api/exam/lookup", { method: "POST", body: JSON.stringify({ roll: r }) });
    setMe(data);
    return data;
  }

  async function lookup(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await load(roll);
      setPhase("tests");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    if (!me) return;
    setBusy(true);
    setError("");
    try {
      const data = await load(me.roll);
      if (test) setTest(data.tests.find((t) => t.id === test.id) ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (!me || !test) return;
    setError("");
    setBusy(true);
    try {
      await enterFullscreen(); // must run inside the click
    } catch {
      setBusy(false);
      setError("Full screen was blocked. Allow full screen for this site and try again.");
      return;
    }
    try {
      await api("/api/exam/start", { method: "POST", body: JSON.stringify({ roll: me.roll, testId: test.id, startKey: START_KEY }) });
      const p = await api<Paper>("/api/exam/paper");
      setPaper(p);
      setPhase("exam");
    } catch (err) {
      exitFullscreen();
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const finish = useCallback((d: Done) => {
    exitFullscreen();
    setDone(d);
    setPhase("done");
  }, []);

  async function openReview(forTest: TestInfo) {
    if (!me) return;
    setError("");
    setBusy(true);
    try {
      const data = await api<Review>("/api/exam/review", {
        method: "POST",
        body: JSON.stringify({ roll: me.roll, testId: forTest.id }),
      });
      setReview(data);
      setTest(forTest);
      setPhase("review");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (phase === "exam" && paper) return <ExamRoom paper={paper} onDone={finish} />;
  if (phase === "review" && review) {
    return (
      <ReviewPaper
        review={review}
        onBack={() => {
          setReview(null);
          setPhase(test ? "confirm" : "tests");
        }}
      />
    );
  }

  const courses = me ? [...new Set(me.tests.map((t) => t.course))] : [];
  const startable = test && (test.state === "new" || test.state === "resume");

  return (
    <main className="center-page">
      <div className="entry stack gap-24" style={{ maxWidth: phase === "tests" ? 620 : 460 }}>
        <div className="row gap-12">
          <div className="mark">E</div>
          <span className="eyebrow">Examinations</span>
        </div>

        {phase === "roll" && (
          <form onSubmit={lookup} className="stack gap-24">
            <div className="stack gap-8">
              <h1>Your tests</h1>
              <p className="muted">Enter your roll number to see your tests and scores.</p>
            </div>
            <div className="field">
              <label className="label" htmlFor="roll">Roll number</label>
              <input id="roll" ref={rollInput} className="input" style={{ height: 48, fontSize: 17 }} value={roll} onChange={(e) => setRoll(e.target.value)}
                autoFocus autoComplete="off" spellCheck={false} placeholder="e.g. 21CS1042" />
            </div>
            {error && <p className="error">{error}</p>}
            <button className="btn" style={{ height: 48, justifyContent: "center" }} disabled={busy || !roll.trim()}>
              {busy ? "Checking…" : "Continue"}
            </button>
          </form>
        )}

        {phase === "tests" && me && (
          <div className="stack gap-24">
            <div className="row between gap-16">
              <div className="stack gap-4">
                <p className="muted">Roll {me.roll}</p>
                <h1>{me.name}</h1>
              </div>
              <div className="row gap-8">
                <button className="btn ghost sm" onClick={refresh} disabled={busy}>{busy ? "Refreshing…" : "Refresh"}</button>
                <button className="btn ghost sm" onClick={() => { setMe(null); setRoll(""); setPhase("roll"); setError(""); }}>Not you?</button>
              </div>
            </div>
            {error && <p className="error">{error}</p>}
            {me.tests.length === 0 && <p className="note">You are not enrolled in any course with a test yet. If this looks wrong, speak to your teacher.</p>}
            {courses.map((c) => (
              <section key={c} className="card" aria-label={c}>
                <div className="pad stack gap-4" style={{ paddingBottom: 12 }}>
                  <span className="eyebrow">{me.tests.find((t) => t.course === c)?.code || "Course"}</span>
                  <h3>{c}</h3>
                </div>
                {me.tests.filter((t) => t.course === c).map((t) => (
                  <button key={t.id} className="test-row" onClick={() => { setTest(t); setError(""); setPhase("confirm"); }}>
                    <span className="grow stack gap-4" style={{ textAlign: "left" }}>
                      <span style={{ fontWeight: 500 }}>{t.title}</span>
                      <span className="small muted">
                        {t.packOnly ? "Your files" : `${t.count} questions`}
                        {t.hasPack && !t.packOnly ? " · files" : ""}
                        {" · "}{t.durationMin} min
                      </span>
                    </span>
                    <Status t={t} />
                    <span aria-hidden className="muted">›</span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}

        {phase === "confirm" && me && test && (
          <div className="stack gap-24">
            <div className="stack gap-8">
              <p className="muted">{test.course}</p>
              <h1>{test.title}</h1>
            </div>

            {test.state === "submitted" && (
              <div className="card pad stack gap-12">
                {test.packOnly || test.total === 0 ? (
                  <>
                    <div className="eyebrow">Status</div>
                    <div style={{ fontFamily: "var(--serif)", fontSize: 32 }}>Submitted</div>
                  </>
                ) : (
                  <>
                    <div className="eyebrow">Your score</div>
                    <div style={{ fontFamily: "var(--serif)", fontSize: 44 }}>{test.score} <span className="muted" style={{ fontSize: 22 }}>/ {test.total}</span></div>
                    <button className="btn" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => openReview(test)}>
                      {busy ? "Loading…" : "Review answers"}
                    </button>
                  </>
                )}
                {test.reason && test.reason !== "Submitted by student" && <p className="small muted">Ended: {test.reason}</p>}
              </div>
            )}
            {test.state === "locked" && <p className="note">This test was already started and is now locked. Ask the invigilator to allow re-entry, then press Refresh.</p>}
            {startable && !test.open && <p className="note">This test is not open yet. Wait for the invigilator to open it, then press Refresh.</p>}

            {startable && (
              <>
                <div className="card pad stack gap-16">
                  <div className="row gap-24">
                    {test.packOnly ? (
                      <div><div className="eyebrow">Your files</div><div style={{ fontSize: 22, fontFamily: "var(--serif)" }}>In-exam browser</div></div>
                    ) : (
                      <div><div className="eyebrow">Questions</div><div style={{ fontSize: 22, fontFamily: "var(--serif)" }}>{test.count}</div></div>
                    )}
                    <div><div className="eyebrow">Time</div><div style={{ fontSize: 22, fontFamily: "var(--serif)" }}>{test.durationMin} min</div></div>
                  </div>
                  <hr className="hr" />
                  <ul className="rules">
                    {test.packOnly && (
                      <li>Your questions and files are inside <b>Your files</b>. Open .sh, PDFs, images and text there — nothing downloads.</li>
                    )}
                    {test.hasPack && !test.packOnly && (
                      <li>You also have a personal file pack. Use <b>Your files</b> during the exam to open it.</li>
                    )}
                    {test.maxViolations > 0 ? (
                      <>
                        <li>The test runs in full screen. Leaving full screen, switching tabs or apps, or minimising counts as a warning.</li>
                        <li>You get {test.maxViolations} warning{test.maxViolations > 1 ? "s" : ""} before the test submits automatically.</li>
                      </>
                    ) : (
                      <>
                        <li>The test runs in full screen. Pressing Esc or leaving full screen submits it.</li>
                        <li>Switching tabs, opening another window or app, or minimising submits it.</li>
                      </>
                    )}
                    <li>Closing or reloading this page submits the test immediately.</li>
                    <li>Copy, paste, right-click and keyboard shortcuts are disabled.</li>
                    {!test.packOnly && <li>Answers save automatically. The test submits itself when time runs out.</li>}
                    {test.packOnly && <li>When you are done reading and working, press Submit. The test also submits when time runs out.</li>}
                  </ul>
                  {test.instructions && <p className="small" style={{ whiteSpace: "pre-wrap", color: "var(--ink-2)" }}>{test.instructions}</p>}
                </div>
                {test.state === "resume" && <p className="note">The invigilator has allowed you to continue. Your earlier answers and remaining time are kept.</p>}
              </>
            )}

            {error && <p className="error">{error}</p>}
            <div className="row gap-12">
              <button className="btn ghost" onClick={() => { setPhase("tests"); setError(""); }}>Back</button>
              {(test.state === "locked" || (startable && !test.open)) && <button className="btn ghost" onClick={refresh} disabled={busy}>{busy ? "Refreshing…" : "Refresh"}</button>}
              {startable && test.open && (
                <button className="btn grow" style={{ justifyContent: "center" }} onClick={start} disabled={busy}>
                  {busy ? "Starting…" : test.state === "resume" ? "Continue in full screen" : "Start in full screen"}
                </button>
              )}
            </div>
          </div>
        )}

        {phase === "done" && (
          <div className="stack gap-16">
            <h1>Submitted</h1>
            <p className="muted">Your answers have been recorded.</p>
            {done?.reason && done.reason !== "Submitted by student" && <p className="note">Reason: {done.reason}</p>}
            {done?.score !== undefined && done.score !== null && (done.total ?? 0) > 0 && (
              <div className="card pad stack gap-12">
                <div className="eyebrow">Score</div>
                <div style={{ fontFamily: "var(--serif)", fontSize: 44 }}>{done.score} <span className="muted" style={{ fontSize: 22 }}>/ {done.total}</span></div>
                {me && test && (done.total ?? 0) > 0 && (
                  <button className="btn" style={{ alignSelf: "flex-start" }} disabled={busy} onClick={() => openReview(test)}>
                    {busy ? "Loading…" : "Review answers"}
                  </button>
                )}
              </div>
            )}
            <button className="btn ghost" style={{ alignSelf: "flex-start" }}
              onClick={async () => { setTest(null); await refresh().catch(() => {}); setPhase("tests"); }}>Back to my tests</button>
          </div>
        )}
      </div>
    </main>
  );
}

function ReviewPaper({ review, onBack }: { review: Review; onBack: () => void }) {
  const wrong = review.questions.filter((q) => !q.ok).length;
  return (
    <main className="center-page" style={{ alignItems: "stretch" }}>
      <div className="entry stack gap-24" style={{ maxWidth: 720, width: "100%", paddingBottom: 48 }}>
        <div className="row between gap-16 wrap">
          <div className="stack gap-4">
            <p className="muted">{review.course}</p>
            <h1 style={{ fontSize: 28 }}>{review.title}</h1>
            <p className="small muted">{review.name} · {review.roll}</p>
          </div>
          <button className="btn ghost" onClick={onBack}>Back</button>
        </div>
        <div className="card pad row between wrap gap-16">
          <div>
            <div className="eyebrow">Score</div>
            <div style={{ fontFamily: "var(--serif)", fontSize: 36 }}>
              {review.score ?? 0} <span className="muted" style={{ fontSize: 18 }}>/ {review.total}</span>
            </div>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            {wrong === 0 && (!review.closure || review.closure.ok)
              ? "All correct."
              : `${wrong} MCQ incorrect${review.closure && !review.closure.ok ? " · closure token wrong" : ""} · green = right answer`}
          </p>
        </div>
        {review.closure && (
          <article className="card pad stack gap-8">
            <div className="row between gap-12">
              <span className="eyebrow">Closure token</span>
              <span className={`pill ${review.closure.ok ? "solid" : ""}`}>{review.closure.ok ? "Correct" : review.closure.given ? "Incorrect" : "Unanswered"}</span>
            </div>
            <p className="small muted" style={{ margin: 0 }}>Your answer: <span className="mono">{review.closure.given || "(empty)"}</span></p>
            <p className="small" style={{ margin: 0 }}>Correct: <span className="mono">{review.closure.expected}</span></p>
          </article>
        )}
        <div className="stack gap-20">
          {review.questions.map((q, i) => (
            <article key={q.id} className="card pad stack gap-12">
              <div className="row between gap-12">
                <span className="eyebrow">Question {i + 1}</span>
                <span className={`pill ${q.ok ? "solid" : ""}`}>{q.ok ? "Correct" : q.chosen === null ? "Unanswered" : "Incorrect"}</span>
              </div>
              <p className="qtext" style={{ fontSize: 18 }}>{q.text}</p>
              <div className="stack gap-8">
                {q.options.map((o, oi) => {
                  const isCorrect = oi === q.correct;
                  const isChosen = q.chosen === oi;
                  const cls = [
                    "opt",
                    "review-opt",
                    isCorrect ? "review-ok" : "",
                    isChosen && !isCorrect ? "review-bad" : "",
                  ].filter(Boolean).join(" ");
                  return (
                    <div key={oi} className={cls} role="presentation">
                      <span className="key">{KEYS[oi]}</span>
                      <span>
                        {o}
                        {isCorrect ? "  ✓" : ""}
                        {isChosen && !isCorrect ? "  ← your answer" : ""}
                        {isChosen && isCorrect ? "  ← your answer" : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
        <button className="btn ghost" style={{ alignSelf: "flex-start" }} onClick={onBack}>Back</button>
      </div>
    </main>
  );
}
/* ====================================================================================== */

function ExamRoom({ paper, onDone }: { paper: Paper; onDone: (d: Done) => void }) {
  const qs = paper.questions;
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(paper.answers ?? {});
  const [flags, setFlags] = useState<Set<number>>(new Set());
  const [doc, setDoc] = useState<Doc | null>(null);
  // Keep the pack on the right whenever the student has files (MCQ + evidence side by side).
  const [packOpen, setPackOpen] = useState(!!paper.hasPack);
  const [closure, setClosure] = useState(paper.closureAnswer || "");
  const files = usePreloadedFiles(qs);
  const packOnly = qs.length === 0 && !!paper.hasPack;
  const [confirm, setConfirm] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [needFs, setNeedFs] = useState(!fsElement());
  const offset = useMemo(() => paper.now - Date.now(), [paper.now]);
  const [left, setLeft] = useState(paper.deadline - (Date.now() + offset));
  const [saveState, setSaveState] = useState<"saved" | "saving" | "offline">("saved");

  const answersRef = useRef(answers);
  const closureRef = useRef(closure);
  const seqRef = useRef(paper.seq);
  const submitted = useRef(false);
  const armed = useRef(false);
  const violations = useRef(paper.violations);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(async (violation?: string) => {
    const seq = ++seqRef.current;
    setSaveState("saving");
    try {
      await api("/api/exam/save", {
        method: "POST",
        body: JSON.stringify({
          answers: answersRef.current,
          seq,
          violation,
          closureAnswer: paper.needsClosureToken ? closureRef.current : undefined,
        }),
      });
      setSaveState("saved");
    } catch {
      setSaveState("offline");
    }
  }, [paper.needsClosureToken]);

  // If a save failed (Wi-Fi blip), keep trying every few seconds with the latest answers until it lands.
  useEffect(() => {
    if (saveState !== "offline" || submitted.current) return;
    const t = setInterval(() => { if (!submitted.current) void save(); }, 3000);
    return () => clearInterval(t);
  }, [saveState, save]);

  const submit = useCallback(async (reason: string) => {
    if (submitted.current) return;
    submitted.current = true;
    armed.current = false;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const body = JSON.stringify({
      answers: answersRef.current,
      reason,
      closureAnswer: paper.needsClosureToken ? closureRef.current : undefined,
    });
    try {
      const r = await api<Done>("/api/exam/submit", { method: "POST", body });
      onDone(r);
    } catch {
      // Network trouble: fall back to a beacon, which the browser delivers even while the page closes.
      navigator.sendBeacon?.("/api/exam/submit", new Blob([body], { type: "text/plain" }));
      onDone({ reason });
    }
  }, [onDone, paper.needsClosureToken]);

  /* ---------- Violations ---------- */
  const violation = useCallback((kind: string) => {
    // One action often fires blur + visibility + full screen together. The first one disarms the
    // lockdown (warning) or submits, so the rest are ignored and it counts once.
    if (!armed.current || submitted.current) return;
    violations.current += 1;
    if (violations.current > paper.maxViolations) {
      submit(kind);
    } else {
      armed.current = false;
      save(kind);
      setWarning(kind);
    }
  }, [paper.maxViolations, save, submit]);

  // Arm the lockdown shortly after entering full screen.
  useEffect(() => {
    if (needFs || warning) return;
    const t = setTimeout(() => { armed.current = true; }, 800);
    return () => clearTimeout(t);
  }, [needFs, warning]);

  useEffect(() => {
    const onFs = () => {
      if (!fsElement()) {
        if (armed.current) violation("Left full screen");
        if (!submitted.current) setNeedFs(true);
      }
    };
    const onVis = () => { if (document.visibilityState === "hidden") violation("Switched tab or minimised the window"); };
    const onBlur = () => violation("Switched to another window or app");
    const onLeave = () => {
      if (submitted.current) return;
      submitted.current = true;
      navigator.sendBeacon?.("/api/exam/submit", new Blob([JSON.stringify({ answers: answersRef.current, reason: "Left or reloaded the exam page" })], { type: "text/plain" }));
    };
    const block = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const onMouse = (e: MouseEvent) => { if (e.button !== 0) block(e); };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      const fn = /^F\d{1,2}$/.test(k);
      if (e.ctrlKey || e.metaKey || e.altKey || fn || k === "PrintScreen" || k === "ContextMenu" || k === "Meta" || k === "OS") {
        block(e);
        if (k === "PrintScreen") navigator.clipboard?.writeText("").catch(() => {});
        return;
      }
      if (e.target instanceof HTMLElement && e.target.closest("button") && (k === " " || k === "Enter")) return;
      if (k === "ArrowRight") { e.preventDefault(); setIdx((i) => Math.min(qs.length - 1, i + 1)); }
      if (k === "ArrowLeft") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    };

    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onLeave);
    window.addEventListener("beforeunload", onLeave);
    for (const ev of ["contextmenu", "copy", "cut", "paste", "selectstart", "dragstart", "drop"]) document.addEventListener(ev, block, true);
    document.addEventListener("mousedown", onMouse, true);
    document.addEventListener("auxclick", block, true);
    window.addEventListener("keydown", onKey, true);
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === "PrintScreen") navigator.clipboard?.writeText("").catch(() => {}); };
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onLeave);
      window.removeEventListener("beforeunload", onLeave);
      for (const ev of ["contextmenu", "copy", "cut", "paste", "selectstart", "dragstart", "drop"]) document.removeEventListener(ev, block, true);
      document.removeEventListener("mousedown", onMouse, true);
      document.removeEventListener("auxclick", block, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [violation, qs.length]);

  /* ---------- Timer ---------- */
  useEffect(() => {
    const t = setInterval(() => {
      const ms = paper.deadline - (Date.now() + offset);
      setLeft(ms);
      if (ms <= 0) submit("Time is up");
    }, 500);
    return () => clearInterval(t);
  }, [paper.deadline, offset, submit]);

  /* ---------- Answers ---------- */
  function choose(qid: number, i: number) {
    const next = { ...answersRef.current };
    if (next[qid] === i) delete next[qid];
    else next[qid] = i;
    answersRef.current = next;
    setAnswers(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save(), 500);
  }

  async function backToFullscreen() {
    try {
      await enterFullscreen();
      setNeedFs(false);
      setWarning(null);
    } catch {
      /* stay on the prompt */
    }
  }

  const q = qs[idx];
  const answered = Object.keys(answers).length;
  const mins = Math.max(0, Math.floor(left / 60000));
  const secs = Math.max(0, Math.floor((left % 60000) / 1000));
  const unanswered = qs.length - answered;

  return (
    <div className="exam locked">
      <header className="exam-top">
        <div className="mark">E</div>
        <div className="grow" style={{ overflow: "hidden" }}>
          <div style={{ fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{paper.course ? `${paper.course} · ` : ""}{paper.title}</div>
          <div className="small muted">{paper.name} · {paper.roll}</div>
        </div>
        {files.total > 0 && files.done < files.total && (
          <span className="small muted" aria-live="polite">
            {files.failed ? `${files.failed} file${files.failed > 1 ? "s" : ""} could not download` : `Downloading files ${files.done}/${files.total}`}
          </span>
        )}
        <span className="small muted" aria-live="polite">{saveState === "saving" ? "Saving…" : saveState === "offline" ? "Not saved, retrying…" : "All answers saved"}</span>
        {paper.hasPack && (
          <button className="btn ghost" onClick={() => setPackOpen((v) => !v)}>
            {packOpen ? "Hide files" : "Your files"}
          </button>
        )}
        <span className={`timer ${left < 5 * 60000 ? "low" : ""}`} aria-label="Time left">{String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}</span>
        <button className="btn" onClick={() => setConfirm(true)}>Submit</button>
      </header>

      <div className={`exam-body${packOpen ? " with-pack" : ""}${packOnly ? " pack-only" : ""}`}>
        {!packOnly && (
          <aside className="exam-side">
            <div className="row between">
              <span className="eyebrow">Questions</span>
              <span className="small muted">{answered}/{qs.length} answered</span>
            </div>
            <div className="grid">
              {qs.map((x, i) => (
                <button key={x.id} className={`cell ${answers[x.id] !== undefined ? "ans" : ""} ${i === idx ? "cur" : ""} ${flags.has(x.id) ? "flag" : ""}`}
                  onClick={() => setIdx(i)} aria-label={`Question ${i + 1}`}>{i + 1}</button>
              ))}
            </div>
            <div className="legend">
              <span><i style={{ background: "var(--ink)", borderColor: "var(--ink)" }} />Answered</span>
              <span><i />Not answered</span>
              <span><i style={{ borderRadius: "50%", width: 8, height: 8, background: "var(--ink)", margin: "0 10px 0 2px" }} />Marked for review</span>
            </div>
            {paper.hasPack && !packOpen && (
              <button className="btn ghost sm" style={{ justifyContent: "center" }} onClick={() => setPackOpen(true)}>
                Show your files
              </button>
            )}
            {paper.needsClosureToken && (
              <div className="stack gap-8" style={{ marginTop: 4 }}>
                <div className="eyebrow">Closure token</div>
                <p className="small muted" style={{ margin: 0 }}>From the final evidence record. +1 mark.</p>
                <input
                  className="input"
                  style={{ height: 40, fontSize: 13, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
                  value={closure}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="Paste / type token"
                  onChange={(e) => {
                    const v = e.target.value;
                    setClosure(v);
                    closureRef.current = v;
                    if (saveTimer.current) clearTimeout(saveTimer.current);
                    saveTimer.current = setTimeout(() => save(), 500);
                  }}
                />
              </div>
            )}
          </aside>
        )}

        <main className="exam-main">
          {packOnly ? (
            <div className="exam-q" style={{ justifyContent: "center", textAlign: "center", gap: 20 }}>
              <span className="eyebrow">Your material pack</span>
              <h1 style={{ fontSize: 36 }}>Files on the right</h1>
              <p className="muted" style={{ maxWidth: 460, margin: "0 auto" }}>
                Browse folders and open files in the right panel. Enter answers in the portal as instructed, then submit when you are done.
              </p>
              {!packOpen && (
                <button className="btn" style={{ justifyContent: "center", alignSelf: "center" }} onClick={() => setPackOpen(true)}>Show your files</button>
              )}
              <button className="btn ghost" style={{ justifyContent: "center", alignSelf: "center" }} onClick={() => setConfirm(true)}>Submit exam</button>
            </div>
          ) : q && (
            <div className="exam-q">
              <div className="row between">
                <span className="eyebrow">Question {idx + 1} of {qs.length}</span>
                <button className="link small" onClick={() => setFlags((f) => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}>
                  {flags.has(q.id) ? "Unmark review" : "Mark for review"}
                </button>
              </div>
              <p className="qtext">{q.text}</p>
              {q.image && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="qimg" src={files.get(q.image)} alt="" draggable={false} />
              )}
              {q.doc && (
                <button className="btn ghost sm doc-btn" onClick={() => q.doc && setDoc({ ...q.doc, url: files.get(q.doc.url) })}>
                  Open document · {q.doc.name}
                </button>
              )}
              <div className="stack gap-8" role="radiogroup">
                {q.options.map((o, i) => (
                  <button key={i} role="radio" aria-checked={answers[q.id] === i} className={`opt ${answers[q.id] === i ? "on" : ""}`} onClick={() => choose(q.id, i)}>
                    <span className="key">{KEYS[i]}</span>
                    <span>{o}</span>
                  </button>
                ))}
              </div>
              {paper.needsClosureToken && idx === qs.length - 1 && (
                <div className="card pad stack gap-8" style={{ marginTop: 8 }}>
                  <div className="eyebrow">Closure token</div>
                  <p className="small muted" style={{ margin: 0 }}>
                    Find the closure token in the final evidence record and type it exactly here. It counts toward your score.
                  </p>
                  <input
                    className="input"
                    style={{ height: 44, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
                    value={closure}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="e.g. TOKEN-A001-123456"
                    onChange={(e) => {
                      const v = e.target.value;
                      setClosure(v);
                      closureRef.current = v;
                      if (saveTimer.current) clearTimeout(saveTimer.current);
                      saveTimer.current = setTimeout(() => save(), 500);
                    }}
                  />
                </div>
              )}
              <div className="row between" style={{ marginTop: "auto", paddingTop: 24 }}>
                <button className="btn ghost" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0}>Previous</button>
                {answers[q.id] !== undefined && <button className="link small muted" onClick={() => choose(q.id, answers[q.id])}>Clear answer</button>}
                {idx < qs.length - 1
                  ? <button className="btn" onClick={() => setIdx((i) => i + 1)}>Next</button>
                  : <button className="btn" onClick={() => setConfirm(true)}>Finish</button>}
              </div>
            </div>
          )}
        </main>

        <PackBrowser open={packOpen} onClose={() => setPackOpen(false)} />
      </div>

      {doc && <Reader doc={doc} onClose={() => setDoc(null)} />}

      {confirm && (
        <div className="overlay">
          <div className="dialog">
            <h2>Submit your exam?</h2>
            <p className="muted">
              {packOnly
                ? "This records that you finished. You cannot reopen your files after submitting."
                : `You have answered ${answered} of ${qs.length} questions${unanswered ? `; ${unanswered} are unanswered` : ""}${flags.size ? ` and ${flags.size} are marked for review` : ""}${paper.needsClosureToken ? (closure.trim() ? "; closure token entered" : "; closure token still empty") : ""}. You cannot change answers after submitting.`}
            </p>
            {paper.needsClosureToken && (
              <div className="field" style={{ marginTop: 8 }}>
                <label className="label" htmlFor="closure-confirm">Closure token</label>
                <input
                  id="closure-confirm"
                  className="input"
                  style={{ height: 44, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
                  value={closure}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => {
                    const v = e.target.value;
                    setClosure(v);
                    closureRef.current = v;
                  }}
                />
              </div>
            )}
            <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
              <button className="btn ghost" onClick={() => setConfirm(false)}>Keep working</button>
              <button className="btn" onClick={() => submit("Submitted by student")}>Submit</button>
            </div>
          </div>
        </div>
      )}

      {(warning || needFs) && !submitted.current && (
        <div className="overlay" style={{ background: "rgba(10,10,10,.92)" }}>
          <div className="dialog">
            <span className="eyebrow">{warning ? "Warning" : "Full screen required"}</span>
            <h2>{warning ? warning : "Return to full screen"}</h2>
            <p className="muted">
              {warning
                ? `This has been recorded. ${paper.maxViolations - violations.current <= 0 ? "The next one will submit your exam automatically." : `You have ${paper.maxViolations - violations.current} warning(s) left.`}`
                : "The exam continues only in full screen."}
            </p>
            <button className="btn" style={{ justifyContent: "center" }} onClick={backToFullscreen}>Return to exam</button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Downloads every image and document in the paper as soon as the test starts, a few at a time, and keeps them
 * in memory. After that the paper needs no network for files: a Wi-Fi blip mid-test doesn't break a picture.
 * Until a file has arrived, its normal address is used, so nothing waits on the preload.
 */
function usePreloadedFiles(questions: Question[]) {
  const urls = useMemo(
    () => [...new Set(questions.flatMap((q) => [q.image, q.doc?.url]).filter((u): u is string => !!u))],
    [questions],
  );
  const [ready, setReady] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const made: string[] = [];
    const queue = [...urls];
    async function fetchOne(url: string) {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (cancelled) return;
        if (attempt) await new Promise((r) => setTimeout(r, 800 * attempt));
        try {
          const res = await fetch(url);
          if (!res.ok) continue;
          const local = URL.createObjectURL(await res.blob());
          made.push(local);
          if (!cancelled) setReady((r) => ({ ...r, [url]: local }));
          return;
        } catch {
          /* network hiccup: try again */
        }
      }
      if (!cancelled) setFailed((n) => n + 1);
    }
    async function worker() {
      while (!cancelled && queue.length) await fetchOne(queue.shift()!);
    }
    // Start at a random moment in the first 15 s, two files at a time, so 250 students pressing Start together
    // don't all ask for the same files in the same second.
    const wait = setTimeout(() => void Promise.all([worker(), worker()]), Math.random() * 15_000);
    return () => {
      cancelled = true;
      clearTimeout(wait);
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [urls]);

  return {
    get: (url: string) => ready[url] ?? url,
    total: urls.length,
    done: Object.keys(ready).length,
    failed,
  };
}
