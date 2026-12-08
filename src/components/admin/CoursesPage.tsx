"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "./AdminShell";
import LabStatus from "./LabStatus";
import NetworkSettings from "./NetworkSettings";
import { api, type Course, type Notify } from "./common";

export default function CoursesPage() {
  return <AdminShell crumbs={[{ label: "Courses" }]}>{({ notify, ip }) => <Courses notify={notify} ip={ip} />}</AdminShell>;
}

function Courses({ notify, ip }: { notify: Notify; ip: string }) {
  const [rows, setRows] = useState<Course[] | null>(null);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await api<Course[]>("/api/admin/courses"));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      await api("/api/admin/courses", { method: "POST", body: JSON.stringify({ name, code }) });
      notify("Course created");
      setName("");
      setCode("");
      setAdding(false);
      load();
    } catch (x) {
      setErr((x as Error).message);
    }
  }

  return (
    <>
      <section className="row between wrap gap-16">
        <div className="stack gap-8">
          <span className="eyebrow">Courses</span>
          <h1>{rows ? `${rows.length} course${rows.length === 1 ? "" : "s"}` : "Courses"}</h1>
          <p className="muted">Each course has its own students and tests. A student signs in once with their roll number and sees every course they are in.</p>
        </div>
        {!adding && <button className="btn" onClick={() => setAdding(true)}>New course</button>}
      </section>

      {adding && (
        <form className="card pad stack gap-16" onSubmit={create}>
          <h3>New course</h3>
          <div className="row gap-12 wrap">
            <div className="field" style={{ flex: "0 0 180px" }}>
              <label className="label" htmlFor="cc">Code (optional)</label>
              <input id="cc" className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS201" />
            </div>
            <div className="field grow">
              <label className="label" htmlFor="cn">Course name</label>
              <input id="cn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Data Structures" autoFocus />
            </div>
          </div>
          {err && <p className="error">{err}</p>}
          <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost" onClick={() => { setAdding(false); setErr(""); }}>Cancel</button>
            <button className="btn" disabled={!name.trim()}>Create course</button>
          </div>
        </form>
      )}

      <section className="card">
        {rows?.map((c) => (
          <Link key={c.id} href={`/admin/course/${c.id}`} className="list-row">
            <span className="stack gap-4">
              {c.code && <span className="eyebrow">{c.code}</span>}
              <span style={{ fontFamily: "var(--serif)", fontSize: 20 }}>{c.name}</span>
              <span className="small muted">{c.students} student{c.students === 1 ? "" : "s"} · {c.tests} test{c.tests === 1 ? "" : "s"}</span>
            </span>
            <span className="row gap-12">
              {c.open_tests > 0 && <span className="pill solid">{c.open_tests} open</span>}
              <span className="muted" aria-hidden>›</span>
            </span>
          </Link>
        ))}
        {rows && !rows.length && <p className="muted" style={{ padding: 32, textAlign: "center" }}>No courses yet. Create the first one.</p>}
        {!rows && <p className="muted" style={{ padding: 32, textAlign: "center" }}>Loading…</p>}
      </section>

      <LabStatus notify={notify} />
      <NetworkSettings ip={ip} notify={notify} />
    </>
  );
}
