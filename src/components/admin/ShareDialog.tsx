"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type Course, type Notify, type Test } from "./common";

/** Pick every course a test is for. Students of all ticked courses see it; there is one paper, one switch, one result list. */
export default function ShareDialog({ test, notify, onClose, onSaved }: { test: Test; notify: Notify; onClose: () => void; onSaved: () => void }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set(test.courses.map((c) => c.id)));
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Course[]>("/api/admin/courses").then(setCourses).catch((e) => setErr((e as Error).message));
  }, []);

  const removing = test.courses.filter((c) => !picked.has(c.id));
  const students = useMemo(() => (courses ?? []).filter((c) => picked.has(c.id)).reduce((n, c) => n + c.students, 0), [courses, picked]);
  const shown = (courses ?? []).filter((c) => !q || `${c.code} ${c.name}`.toLowerCase().includes(q.toLowerCase()));

  function toggle(id: number) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }

  async function save() {
    if (removing.length && !window.confirm(`Stop sharing with ${removing.map((c) => c.name).join(", ")}? Students only in ${removing.length > 1 ? "those courses" : "that course"} lose access, and their results for this test are deleted.`)) return;
    setBusy(true);
    setErr("");
    try {
      await api(`/api/admin/tests/${test.id}/courses`, { method: "PUT", body: JSON.stringify({ courseIds: [...picked] }) });
      notify(picked.size > 1 ? `Shared with ${picked.size} courses` : "Sharing updated");
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share test">
        <span className="eyebrow">Share test</span>
        <h2>Which courses is “{test.title}” for?</h2>
        <p className="small muted">
          Students in every ticked course see this test. It stays one test: the same questions, one Open switch and one results list, with a
          Course column so you can tell sections apart.
        </p>
        {(courses?.length ?? 0) > 6 && <input className="input" placeholder="Search courses" value={q} onChange={(e) => setQ(e.target.value)} />}
        <div className="card" style={{ maxHeight: 320, overflow: "auto" }}>
          {!courses && <p className="muted" style={{ padding: 20 }}>Loading…</p>}
          {shown.map((c) => (
            <label key={c.id} className="share-row">
              <input type="checkbox" className="radio" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
              <span className="grow stack">
                <span>{c.name}</span>
                <span className="small muted">{c.code ? `${c.code} · ` : ""}{c.students} student{c.students === 1 ? "" : "s"}</span>
              </span>
              {c.id === test.course_id && <span className="pill">Made here</span>}
            </label>
          ))}
        </div>
        <p className="small muted">{picked.size} course{picked.size === 1 ? "" : "s"} · about {students} students</p>
        {err && <p className="error">{err}</p>}
        <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" onClick={save} disabled={busy || picked.size === 0}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}
