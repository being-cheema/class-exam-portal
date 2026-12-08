"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Notify, type Test } from "./common";

type Row = {
  roll: string;
  name: string;
  zip_name: string | null;
  file_count: number | null;
  total_bytes: number | null;
  uploaded_at: string | null;
};

function size(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Optional: upload a unique zip per student. Only tests that use this tab show a file browser in the exam.
 * Leave empty and the student experience is unchanged.
 */
export default function Packs({ test, notify }: { test: Test; notify: Notify }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [packed, setPacked] = useState(0);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "ready" | "missing">("all");
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const multi = useRef<HTMLInputElement>(null);
  const one = useRef<HTMLInputElement>(null);
  const base = `/api/admin/tests/${test.id}/packs`;

  const load = useCallback(async () => {
    const r = await api<{ students: Row[]; packed: number; total: number }>(base);
    setRows(r.students);
    setPacked(r.packed);
    setTotal(r.total);
  }, [base]);

  useEffect(() => { load().catch((e) => setErr((e as Error).message)); }, [load]);

  async function upload(files: FileList | File[], roll?: string) {
    const list = [...files];
    if (!list.length) return;
    setBusy(true);
    setErr("");
    setLog([]);
    try {
      const fd = new FormData();
      for (const f of list) fd.append("file", f);
      if (roll) fd.append("roll", roll);
      const r = await api<{ uploaded: { roll: string; fileCount: number; zipName: string }[]; errors: string[] }>(base, { method: "POST", body: fd });
      notify(`${r.uploaded.length} pack${r.uploaded.length === 1 ? "" : "s"} uploaded`);
      setLog([
        ...r.uploaded.map((u) => `✓ ${u.roll}: ${u.fileCount} files from ${u.zipName}`),
        ...(r.errors || []),
      ]);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(roll: string) {
    if (!window.confirm(`Remove the material pack for ${roll}?`)) return;
    await api(base, { method: "DELETE", body: JSON.stringify({ roll }) });
    notify("Pack removed");
    load();
  }

  async function removeAll() {
    if (!window.confirm(`Delete all ${packed} student packs for this test?`)) return;
    await api(base, { method: "DELETE", body: JSON.stringify({ all: true }) });
    notify("All packs removed");
    load();
  }

  const shown = rows.filter((r) => {
    if (q && !`${r.roll} ${r.name}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "ready") return !!r.zip_name;
    if (filter === "missing") return !r.zip_name;
    return true;
  });

  return (
    <>
      <section className="stack gap-8">
        <span className="eyebrow">Student materials</span>
        <h1>{packed} of {total} packs ready</h1>
        <p className="muted" style={{ maxWidth: 720 }}>
          Upload a <b>unique .zip per student</b> (named like <span className="mono">21CS1042.zip</span>).
          That student alone browses it inside the exam — <span className="mono">.sh</span> scripts, PDFs, images, code, text, folders, the lot.
          You can put the <b>questions inside the zip</b> and skip the Questions tab; the test still opens once packs are uploaded.
          Leave this empty for a normal MCQ-only exam.
        </p>
      </section>

      <section className="card pad stack gap-16">
        <h3>Upload</h3>
        <div className="row gap-12 wrap">
          <button className="btn" disabled={busy} onClick={() => multi.current?.click()}>
            {busy ? "Uploading…" : "Upload many zips…"}
          </button>
          <input ref={multi} type="file" accept=".zip,application/zip" multiple hidden
            onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ""; }} />
          <select className="select" style={{ width: 280 }} value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Student for single upload">
            <option value="">Or pick one student…</option>
            {rows.map((r) => <option key={r.roll} value={r.roll}>{r.roll} — {r.name}{r.zip_name ? " (has pack)" : ""}</option>)}
          </select>
          <button className="btn ghost" disabled={busy || !pick} onClick={() => one.current?.click()}>Upload zip for selected</button>
          <input ref={one} type="file" accept=".zip,application/zip" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f && pick) upload([f], pick); e.target.value = ""; }} />
        </div>
        <p className="small muted">
          Tip: select many <span className="mono">ROLL.zip</span> files at once, or one big zip that contains those per-student zips inside.
          Re-uploading the same roll replaces the old pack. Skip this tab entirely if the test has no per-student files.
        </p>
        {err && <p className="error">{err}</p>}
        {log.length > 0 && (
          <div className="note stack gap-4" style={{ maxHeight: 160, overflow: "auto" }}>
            {log.map((l, i) => <span key={i} className="small mono">{l}</span>)}
          </div>
        )}
      </section>

      <section className="stack gap-12">
        <div className="row gap-12 wrap">
          <h2 className="grow">Students</h2>
          <input className="input" style={{ width: 220 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" style={{ width: 160 }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Everyone</option>
            <option value="ready">Pack ready</option>
            <option value="missing">Missing pack</option>
          </select>
          {packed > 0 && <button className="btn danger sm" onClick={removeAll}>Delete all packs</button>}
        </div>
        <div className="card" style={{ overflow: "auto", maxHeight: "60vh" }}>
          <table className="table">
            <thead>
              <tr><th>Roll</th><th>Name</th><th>Pack</th><th>Files</th><th>Size</th><th></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.roll}>
                  <td className="mono">{r.roll}</td>
                  <td>{r.name}</td>
                  <td>{r.zip_name ? <span className="pill solid">Ready</span> : <span className="muted">—</span>}</td>
                  <td className="mono">{r.file_count ?? "—"}</td>
                  <td className="small muted">{r.total_bytes != null ? size(r.total_bytes) : "—"}</td>
                  <td style={{ textAlign: "right" }}>
                    {r.zip_name && <button className="link small" onClick={() => remove(r.roll)}>Remove</button>}
                  </td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={6} className="muted" style={{ textAlign: "center", padding: 32 }}>No students match.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
