"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, time, type Attempt, type Notify, type Test } from "./common";

export default function Results({ test, notify }: { test: Test; notify: Notify }) {
  const [rows, setRows] = useState<Attempt[]>([]);
  const [filter, setFilter] = useState<"all" | "in_progress" | "submitted" | "not_started" | "flagged">("all");
  const [q, setQ] = useState("");
  const [course, setCourse] = useState("");
  const multi = test.courses.length > 1;
  const base = `/api/admin/tests/${test.id}`;

  const load = useCallback(async () => {
    try {
      setRows(await api<Attempt[]>(`${base}/attempts`));
    } catch {
      /* keep the last table */
    }
  }, [base]);

  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  async function act(roll: string, action: "resume" | "reset" | "submit", confirmText: string) {
    if (!window.confirm(confirmText)) return;
    try {
      await api(`${base}/attempts`, { method: "POST", body: JSON.stringify({ roll, action }) });
      notify("Done");
      load();
    } catch (e) {
      notify((e as Error).message);
    }
  }

  const stats = useMemo(() => {
    const scope = course ? rows.filter((r) => r.courses?.includes(course)) : rows;
    const done = scope.filter((r) => r.status === "submitted");
    const avg = done.length ? done.reduce((s, r) => s + (r.score ?? 0), 0) / done.length : null;
    return {
      total: scope.length,
      live: scope.filter((r) => r.status === "in_progress").length,
      done: done.length,
      flagged: scope.filter((r) => r.violations > 0).length,
      avg: avg === null ? "—" : `${avg.toFixed(1)}/${done[0]?.total ?? ""}`,
    };
  }, [rows, course]);

  const shown = rows.filter((r) => {
    if (q && !`${r.roll} ${r.name}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (course && !r.courses?.includes(course)) return false;
    if (filter === "in_progress") return r.status === "in_progress";
    if (filter === "submitted") return r.status === "submitted";
    if (filter === "not_started") return !r.status;
    if (filter === "flagged") return r.violations > 0;
    return true;
  });

  return (
    <>
      <section className="stats" style={{ gridTemplateColumns: "repeat(5, 1fr)" }}>
        <div className="stat"><span className="eyebrow">Students</span><b>{stats.total}</b></div>
        <div className="stat"><span className="eyebrow">Writing now</span><b>{stats.live}</b></div>
        <div className="stat"><span className="eyebrow">Submitted</span><b>{stats.done}</b></div>
        <div className="stat"><span className="eyebrow">Average</span><b>{stats.avg}</b></div>
        <div className="stat"><span className="eyebrow">Flagged</span><b>{stats.flagged}</b></div>
      </section>

      <section className="stack gap-16">
        <div className="row gap-12 wrap">
          <h2 className="grow">Results</h2>
          <input className="input" style={{ width: 220 }} placeholder="Search roll or name" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" style={{ width: 170 }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Everyone</option>
            <option value="in_progress">Writing now</option>
            <option value="submitted">Submitted</option>
            <option value="not_started">Not started</option>
            <option value="flagged">Flagged</option>
          </select>
          {multi && (
            <select className="select" style={{ width: 220 }} value={course} onChange={(e) => setCourse(e.target.value)} aria-label="Course">
              <option value="">All courses</option>
              {test.courses.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          )}
          <a className="btn ghost" href={`${base}/export`}>Export CSV</a>
        </div>
        <div className="card" style={{ overflow: "auto", maxHeight: "70vh" }}>
          <table className="table">
            <thead>
              <tr><th>Roll</th><th>Name</th>{multi && <th>Course</th>}<th>Status</th><th>Score</th><th>Started</th><th>Submitted</th><th>How it ended</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.roll}>
                  <td className="mono">{r.roll}</td>
                  <td>{r.name}</td>
                  {multi && <td className="small muted">{(r.courses ?? [r.course]).join(", ")}</td>}
                  <td>
                    {!r.status && <span className="muted">Not started</span>}
                    {r.status === "in_progress" && <span className="pill solid">Writing · {r.answered}/{r.questions}</span>}
                    {r.status === "submitted" && <span className="pill">Submitted</span>}
                    {r.resume_allowed && <span className="pill" style={{ marginLeft: 6 }}>Re-entry allowed</span>}
                  </td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{r.status === "submitted" ? `${r.score}/${r.total}` : "—"}</td>
                  <td>{time(r.started_at)}</td>
                  <td>{time(r.submitted_at)}</td>
                  <td className="small">
                    {r.reason ?? ""}
                    {r.violations > 0 && <div className="muted">{r.violations} violation{r.violations > 1 ? "s" : ""}</div>}
                  </td>
                  <td>
                    <div className="row gap-8" style={{ justifyContent: "flex-end" }}>
                      {r.status && !r.resume_allowed && (
                        <button className="btn ghost sm" title="Let the student continue with the same paper, answers and deadline"
                          onClick={() => act(r.roll, "resume",
                            r.status === "submitted"
                              ? `Re-open ${r.name}'s submitted test? They continue the same paper with saved answers. The original deadline still applies. Their previous score is cleared until they submit again.`
                              : `Allow ${r.name} to re-enter? They continue the same paper with their saved answers and original deadline.`)}>
                          {r.status === "submitted" ? "Re-open attempt" : "Allow re-entry"}
                        </button>
                      )}
                      {r.status === "in_progress" && (
                        <button className="btn ghost sm" onClick={() => act(r.roll, "submit", `Submit ${r.name}'s test now?`)}>Submit</button>
                      )}
                      {r.status && (
                        <button className="btn danger sm" onClick={() => act(r.roll, "reset", `Reset ${r.name}? Their attempt and answers are deleted and they can start a fresh paper.`)}>Reset</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={multi ? 9 : 8} className="muted" style={{ textAlign: "center", padding: 32 }}>{rows.length ? "Nothing to show." : "No students enrolled yet."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
