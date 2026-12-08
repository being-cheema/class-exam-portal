"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, type Notify, type Test } from "./common";

export default function TestSettings({ test, notify, onSaved }: { test: Test; notify: Notify; onSaved: (t: Partial<Test>) => void }) {
  const router = useRouter();
  const [s, setS] = useState({ title: test.title, count: test.count, duration_min: test.duration_min, max_violations: test.max_violations, instructions: test.instructions });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof s>) => setS({ ...s, ...p });

  async function save() {
    setErr("");
    setBusy(true);
    try {
      const next = await api<Test>(`/api/admin/tests/${test.id}`, { method: "PUT", body: JSON.stringify(s) });
      onSaved(next);
      setS({ title: next.title, count: next.count, duration_min: next.duration_min, max_violations: next.max_violations, instructions: next.instructions });
      notify("Settings saved");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const shared = test.courses.length > 1 ? ` It is shared with ${test.courses.length} courses and disappears from all of them.` : "";
    if (!window.confirm(`Delete "${test.title}"? Its questions and every student's result are deleted.${shared} This cannot be undone.`)) return;
    await api(`/api/admin/tests/${test.id}`, { method: "DELETE" });
    router.push(`/admin/course/${test.course_id}`);
  }

  return (
    <>
      <section className="card pad stack gap-20" style={{ gap: 20 }}>
        <h3>Paper</h3>
        <div className="field">
          <label className="label" htmlFor="t">Test name</label>
          <input id="t" className="input" value={s.title} onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="two">
          <div className="field">
            <label className="label" htmlFor="c">Questions per student</label>
            <input id="c" type="number" min={1} className="input" value={s.count} onChange={(e) => set({ count: Number(e.target.value) })} />
            <span className="small muted" style={{ marginTop: 6 }}>Picked at random from the pool. If the pool is smaller, everyone gets the whole pool.</span>
          </div>
          <div className="field">
            <label className="label" htmlFor="d">Duration in minutes</label>
            <input id="d" type="number" min={1} className="input" value={s.duration_min} onChange={(e) => set({ duration_min: Number(e.target.value) })} />
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="ins">Instructions shown before the test starts (optional)</label>
          <textarea id="ins" className="textarea" value={s.instructions} onChange={(e) => set({ instructions: e.target.value })} />
        </div>
      </section>

      <section className="card pad stack gap-16">
        <h3>Integrity</h3>
        <div className="field">
          <label className="label" htmlFor="mv">Warnings before automatic submit</label>
          <select id="mv" className="select" style={{ maxWidth: 320 }} value={s.max_violations} onChange={(e) => set({ max_violations: Number(e.target.value) })}>
            <option value={0}>None: submit on the first violation</option>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{n} warning{n > 1 ? "s" : ""}, then submit</option>)}
          </select>
          <span className="small muted" style={{ marginTop: 6 }}>
            Warnings apply to leaving full screen, switching tab, window or app, or minimising. Closing or reloading the page always submits immediately (the browser is leaving), and every event is logged.
          </span>
        </div>
        <p className="small muted">Students see their score as soon as they submit, and can review each question (their answer vs the correct one).</p>
      </section>

      {err && <p className="error">{err}</p>}
      <div className="row between">
        <button className="btn danger" onClick={remove}>Delete test</button>
        <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
      </div>
    </>
  );
}
