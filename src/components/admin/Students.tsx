"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Notify } from "./common";
import { downloadText, parseStudents } from "@/lib/csv";

type Row = { roll: string; name: string; courses: number };

export default function Students({ courseId, notify, onChange }: { courseId: number; notify: Notify; onChange?: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const base = `/api/admin/courses/${courseId}/students`;

  const load = useCallback(async () => setRows(await api<Row[]>(base)), [base]);
  useEffect(() => { load(); }, [load]);

  const parsed = parseStudents(text);

  async function upload() {
    setErr("");
    if (replace && rows.length && !window.confirm(`Replace all ${rows.length} students in this course? Students left out lose their results in this course.`)) return;
    try {
      const r = await api<{ count: number }>(base, { method: "POST", body: JSON.stringify({ students: parsed, replace }) });
      notify(`${r.count} students saved`);
      setText("");
      load();
      onChange?.();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function remove(roll: string) {
    if (!window.confirm(`Remove ${roll} from this course? Their results in this course are deleted. Their other courses are not affected.`)) return;
    await api(base, { method: "DELETE", body: JSON.stringify({ roll }) });
    load();
    onChange?.();
  }

  const shown = rows.filter((r) => !q || `${r.roll} ${r.name}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <section className="card pad stack gap-16">
        <div className="row between wrap gap-12">
          <h3>Add students to this course</h3>
          <div className="row gap-8">
            <button className="btn ghost sm" onClick={() => downloadText("students-template.csv", "roll,name\n21CS1001,Asha Verma\n21CS1002,Rahul Iyer\n")}>Template</button>
            <button className="btn ghost sm" onClick={() => file.current?.click()}>Choose CSV file</button>
            <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = ""; }} />
          </div>
        </div>
        <textarea className="textarea mono" rows={8} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={"Paste from a spreadsheet or CSV, one student per line:\nroll,name\n21CS1001,Asha Verma\n21CS1002,Rahul Iyer"} />
        <div className="row gap-16 wrap">
          <span className="small muted grow">
            {text ? `${parsed.length} student${parsed.length === 1 ? "" : "s"} read` : "Columns: roll number, name. A header row is optional. A student already in another course is the same person, matched by roll number."}
          </span>
          <label className="row gap-8 small"><input type="checkbox" className="radio" checked={replace} onChange={(e) => setReplace(e.target.checked)} />Replace this course&apos;s list</label>
          <button className="btn" disabled={!parsed.length} onClick={upload}>Save {parsed.length || ""} students</button>
        </div>
        {err && <p className="error">{err}</p>}
      </section>

      <section className="stack gap-12">
        <div className="row gap-12">
          <h2 className="grow">{rows.length} student{rows.length === 1 ? "" : "s"}</h2>
          <input className="input" style={{ width: 240 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="card" style={{ overflow: "auto", maxHeight: "60vh" }}>
          <table className="table">
            <thead><tr><th>Roll</th><th>Name</th><th>Courses</th><th></th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.roll}>
                  <td className="mono">{r.roll}</td>
                  <td>{r.name}</td>
                  <td className="muted">{r.courses}</td>
                  <td style={{ textAlign: "right" }}><button className="link small" onClick={() => remove(r.roll)}>Remove</button></td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={4} className="muted" style={{ textAlign: "center", padding: 32 }}>No students yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
