"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AdminShell from "./AdminShell";
import Students from "./Students";
import { api, type CourseDetail, type Notify } from "./common";

export default function CoursePage({ id }: { id: number }) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  return (
    <AdminShell crumbs={[{ label: "Courses", href: "/admin" }, { label: course?.name ?? "…" }]}>
      {({ notify }) => <Course id={id} notify={notify} course={course} setCourse={setCourse} />}
    </AdminShell>
  );
}

function Course({ id, notify, course, setCourse }: { id: number; notify: Notify; course: CourseDetail | null; setCourse: (c: CourseDetail) => void }) {
  const router = useRouter();
  const [tab, setTab] = useState<"Tests" | "Students">("Tests");
  const [title, setTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    try {
      setCourse(await api<CourseDetail>(`/api/admin/courses/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id, setCourse]);
  useEffect(() => { load(); }, [load]);

  async function createTest(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const t = await api<{ id: number }>("/api/admin/tests", { method: "POST", body: JSON.stringify({ courseId: id, title }) });
      router.push(`/admin/test/${t.id}?tab=Questions`);
    } catch (x) {
      setErr((x as Error).message);
    }
  }

  async function rename() {
    setErr("");
    try {
      await api(`/api/admin/courses/${id}`, { method: "PUT", body: JSON.stringify({ name, code }) });
      setEditing(false);
      notify("Course updated");
      load();
    } catch (x) {
      setErr((x as Error).message);
    }
  }

  async function remove() {
    if (!course) return;
    if (!window.confirm(`Delete "${course.name}"? Its ${course.tests.length} tests, their questions and all results are deleted. Students stay enrolled in their other courses. This cannot be undone.`)) return;
    await api(`/api/admin/courses/${id}`, { method: "DELETE" });
    router.push("/admin");
  }

  if (!course) return err ? <p className="error">{err}</p> : <p className="muted">Loading…</p>;

  return (
    <>
      <section className="row between wrap gap-16">
        {editing ? (
          <div className="row gap-12 wrap grow">
            <input className="input" style={{ width: 160 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" aria-label="Course code" />
            <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} aria-label="Course name" />
            <button className="btn" onClick={rename} disabled={!name.trim()}>Save</button>
            <button className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        ) : (
          <div className="stack gap-8">
            <span className="eyebrow">{course.code || "Course"}</span>
            <h1>{course.name}</h1>
            <p className="muted">{course.students} student{course.students === 1 ? "" : "s"} · {course.tests.length} test{course.tests.length === 1 ? "" : "s"}</p>
          </div>
        )}
        {!editing && (
          <div className="row gap-8">
            <button className="btn ghost sm" onClick={() => { setName(course.name); setCode(course.code); setEditing(true); }}>Rename</button>
            <button className="btn danger sm" onClick={remove}>Delete course</button>
          </div>
        )}
      </section>

      <nav className="tabs" aria-label="Course sections">
        {(["Tests", "Students"] as const).map((t) => (
          <button key={t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>
      {err && <p className="error">{err}</p>}

      {tab === "Tests" && (
        <>
          <section className="row between">
            <h2>Tests</h2>
            {!adding && <button className="btn" onClick={() => setAdding(true)}>New test</button>}
          </section>
          {adding && (
            <form className="card pad row gap-12 wrap" onSubmit={createTest}>
              <input className="input grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Test name, e.g. Quiz 1 or Midterm" autoFocus aria-label="Test name" />
              <button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button>
              <button className="btn" disabled={!title.trim()}>Create test</button>
            </form>
          )}
          {course.students === 0 && (
            <div className="note row gap-12 wrap">
              <span className="grow">No students in this course yet. Only enrolled students see its tests.</span>
              <button className="btn sm ghost" onClick={() => setTab("Students")}>Add students</button>
            </div>
          )}
          <section className="card">
            {course.tests.map((t) => (
              <Link key={t.id} href={`/admin/test/${t.id}`} className="list-row">
                <span className="stack gap-4">
                  <span style={{ fontFamily: "var(--serif)", fontSize: 20 }}>{t.title}</span>
                  <span className="small muted">
                    {t.questions} question{t.questions === 1 ? "" : "s"} in pool · {Math.min(t.count, t.questions || t.count)} per student · {t.duration_min} min
                    {t.writing ? ` · ${t.writing} writing now` : ""}{t.submitted ? ` · ${t.submitted} submitted` : ""}
                  </span>
                </span>
                <span className="row gap-12">
                  {!t.home && <span className="pill" title="Made in another course and shared here">From {t.home_course}</span>}
                  {t.home && t.shared_with > 0 && <span className="pill">Shared with {t.shared_with} more</span>}
                  <span className={`pill ${t.open ? "solid" : ""}`}>{t.open ? "Open" : "Closed"}</span>
                  <span className="muted" aria-hidden>›</span>
                </span>
              </Link>
            ))}
            {!course.tests.length && <p className="muted" style={{ padding: 32, textAlign: "center" }}>No tests yet.</p>}
          </section>
        </>
      )}

      {tab === "Students" && <Students courseId={id} notify={notify} onChange={load} />}
    </>
  );
}
