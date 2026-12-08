"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "./AdminShell";
import Results from "./Results";
import Questions from "./Questions";
import Packs from "./Packs";
import TestSettings from "./TestSettings";
import ShareDialog from "./ShareDialog";
import { api, type Notify, type Question, type Test } from "./common";

const TABS = ["Results", "Questions", "Materials", "Settings"] as const;
type Tab = (typeof TABS)[number];

export default function TestPage({ id }: { id: number }) {
  const [test, setTest] = useState<Test | null>(null);
  return (
    <AdminShell crumbs={[{ label: "Courses", href: "/admin" }, { label: test?.course ?? "…", href: test ? `/admin/course/${test.course_id}` : undefined }, { label: test?.title ?? "…" }]}>
      {({ notify }) => <TestView id={id} notify={notify} test={test} setTest={setTest} />}
    </AdminShell>
  );
}

function TestView({ id, notify, test, setTest }: { id: number; notify: Notify; test: Test | null; setTest: (t: Test) => void }) {
  const params = useSearchParams();
  const initial = params.get("tab");
  const [tab, setTab] = useState<Tab>(TABS.includes(initial as Tab) ? (initial as Tab) : "Results");
  const [err, setErr] = useState("");
  const [sharing, setSharing] = useState(false);

  const load = useCallback(async () => {
    try {
      setTest(await api<Test>(`/api/admin/tests/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id, setTest]);
  useEffect(() => { load(); }, [load]);

  async function toggleOpen() {
    if (!test) return;
    try {
      const next = await api<Test>(`/api/admin/tests/${id}`, { method: "PUT", body: JSON.stringify({ open: !test.open }) });
      setTest({ ...test, ...next });
      notify(next.open ? "Test opened" : "Test closed");
      if (next.open) void warmFiles(id);
    } catch (e) {
      notify((e as Error).message);
    }
  }

  // While a test is open, pull images/PDFs into the server's memory cache so the first wave of students is not cold.
  const isOpen = test?.open;
  useEffect(() => {
    if (isOpen) void warmFiles(id);
  }, [isOpen, id]);

  if (!test) return err ? <p className="error">{err}</p> : <p className="muted">Loading…</p>;

  return (
    <>
      <section className="row between wrap gap-24">
        <div className="stack gap-8">
          <span className="eyebrow">{test.code ? `${test.code} · ` : ""}{test.course}</span>
          <h1>{test.title}</h1>
          <p className="muted">
            {test.questions} question{test.questions === 1 ? "" : "s"} in the pool · {Math.min(test.count, test.questions || test.count)} per student · {test.duration_min} minutes · {test.students} student{test.students === 1 ? "" : "s"}
          </p>
          <div className="row gap-8 wrap">
            <span className="small muted">For:</span>
            {test.courses.map((c) => <span key={c.id} className="pill">{c.name}</span>)}
            <button className="btn ghost sm" onClick={() => setSharing(true)}>{test.courses.length > 1 ? "Edit sharing" : "Share with other courses"}</button>
          </div>
        </div>
        <div className="row gap-16">
          <div className="stack" style={{ alignItems: "flex-end" }}>
            <span style={{ fontWeight: 500 }}>{test.open ? "Test is open" : "Test is closed"}</span>
            <span className="small muted">
              {test.open
                ? "Students can start now"
                : test.questions || test.packs
                  ? "Students see it but cannot start"
                  : "Add questions or student packs first"}
            </span>
          </div>
          <button className="switch" role="switch" aria-checked={test.open} onClick={toggleOpen} aria-label="Open test"
            disabled={!test.open && !test.questions && !(test.packs && test.packs > 0)} />
        </div>
      </section>

      <nav className="tabs" aria-label="Test sections">
        {TABS.map((t) => (
          <button key={t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>

      {tab === "Results" && <Results key={test.courses.map((c) => c.id).join()} test={test} notify={notify} />}
      {tab === "Questions" && <Questions test={test} notify={notify} onChange={load} />}
      {tab === "Materials" && <Packs test={test} notify={notify} />}
      {tab === "Settings" && <TestSettings test={test} notify={notify} onSaved={(t) => setTest({ ...test, ...t })} />}
      {sharing && <ShareDialog test={test} notify={notify} onClose={() => setSharing(false)} onSaved={load} />}
    </>
  );
}

/**
 * Fetches every image and document of a test once, two at a time, so the server has them in memory before
 * students press Start. Otherwise the first rush of students all ask for the same files at the same moment and
 * every one of those requests reaches the database.
 */
async function warmFiles(testId: number) {
  try {
    const data = await api<{ questions: Question[] } | Question[]>(`/api/admin/tests/${testId}/questions`);
    const qs = Array.isArray(data) ? data : data.questions;
    const queue = [...new Set(qs.flatMap((q) => [q.image_key, q.doc_key]).filter((k): k is string => !!k))];
    const worker = async () => {
      for (let key = queue.shift(); key; key = queue.shift()) await fetch(`/api/file/${key}`).catch(() => {});
    };
    await Promise.all([worker(), worker()]);
  } catch {
    /* warming is best-effort */
  }
}
