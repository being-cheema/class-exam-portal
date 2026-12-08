"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Notify } from "./common";

type Backup = { file: string; bytes: number; at: string };
type Roster = { id: string; file: string; kind?: "roster" | "packs" };
type Info = {
  studentUrl: string;
  adminUrl: string;
  port: number;
  labLocked: boolean;
  networks: { name: string; address: string; cidr: string }[];
};

function size(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Exam-day panel: the address students type, a short checklist, and one-click backup/restore
 * so a teacher never has to open a terminal or dig through folders.
 */
export default function LabStatus({ notify }: { notify: Notify }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [rosters, setRosters] = useState<Roster[]>([]);
  const [rosterId, setRosterId] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [s, b, setup] = await Promise.all([
        api<Info & { admin: boolean }>("/api/admin/session"),
        api<{ backups: Backup[] }>("/api/admin/backup"),
        api<{ rosters: Roster[] }>("/api/admin/setup"),
      ]);
      setInfo(s);
      setBackups(b.backups);
      setRosters(setup.rosters);
      setRosterId((id) => id || setup.rosters[0]?.id || "");
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Copied to clipboard");
    } catch {
      notify("Could not copy — select the address and copy it yourself");
    }
  }

  async function snapshot() {
    setBusy("snapshot");
    setErr("");
    try {
      await api("/api/admin/backup", { method: "POST", body: JSON.stringify({ action: "snapshot" }) });
      notify("Backup saved on this computer");
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function download() {
    setBusy("download");
    setErr("");
    try {
      const res = await fetch("/api/admin/backup?download=1", { cache: "no-store" });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error((j as { error?: string }).error || "Download failed");
      }
      const blob = await res.blob();
      const name = res.headers.get("Content-Disposition")?.match(/filename="(.+)"/)?.[1] || "exam-backup.tar.gz";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Backup downloaded");
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function restoreFile(f: File) {
    if (!window.confirm(`Restore from "${f.name}"? Current courses, questions and results are replaced by this backup. A safety copy of what is here now is kept first.`)) return;
    setBusy("restore");
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", f);
      await api("/api/admin/backup", { method: "POST", body: fd });
      notify("Backup restored");
      window.location.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function restoreLocal(name: string) {
    if (!window.confirm(`Restore "${name}"? Current data is replaced. This cannot be undone except by restoring another backup.`)) return;
    setBusy(name);
    setErr("");
    try {
      await api("/api/admin/backup", { method: "POST", body: JSON.stringify({ file: name }) });
      notify("Backup restored");
      window.location.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  if (!info) {
    return err ? <p className="error">{err}</p> : <p className="muted">Loading lab status…</p>;
  }

  const checks = [
    { ok: true, text: `Students open ${info.studentUrl} in Chrome` },
    { ok: info.labLocked, text: info.labLocked ? "Student page is locked to the lab network" : "Lab network is not locked yet — use the section below" },
    { ok: true, text: "Keep this computer awake and plugged in during the exam" },
    { ok: true, text: "Open a test only when everyone is seated, then watch Results live" },
  ];

  return (
    <>
      <section className="card pad stack gap-16">
        <div className="row between wrap gap-12">
          <div className="stack gap-8">
            <span className="eyebrow">Exam day</span>
            <h3>Student address</h3>
            <p className="muted">Write this on the board. Students type it into Chrome, including <span className="mono">http://</span> and the port.</p>
          </div>
          <button className="btn ghost sm" onClick={() => load()} disabled={!!busy}>Refresh</button>
        </div>
        <div className="note row gap-12 wrap" style={{ alignItems: "center" }}>
          <span className="mono grow" style={{ fontSize: 18, fontWeight: 500 }}>{info.studentUrl}</span>
          <button className="btn sm" onClick={() => copy(info.studentUrl)}>Copy address</button>
        </div>
        {info.networks.length > 1 && (
          <p className="small muted">
            This computer is on more than one network. If students cannot connect, try{" "}
            {info.networks.slice(1).map((n) => `http://${n.address}:${info.port}`).join(" or ")}.
          </p>
        )}
        <ul className="rules" style={{ margin: 0 }}>
          {checks.map((c) => (
            <li key={c.text} style={{ color: c.ok ? undefined : "var(--ink)" }}>
              <span aria-hidden>{c.ok ? "✓" : "!"} </span>
              {c.text}
            </li>
          ))}
        </ul>
      </section>

      {rosters.length > 0 && (
        <section className="card pad stack gap-16">
          <div className="stack gap-8">
            <h3>Unlock sealed class list / exam packs</h3>
            <p className="muted">
              Unlock loads students — and for prepared exams, the test + question bank too (Avisha CS1737, Srijanee Cyber packs).
              Safe to run again. Use the passphrase when ma&apos;am sends it.
            </p>
          </div>
          <div className="row gap-12 wrap">
            <select className="select" style={{ width: 280 }} value={rosterId} onChange={(e) => setRosterId(e.target.value)}>
              {rosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id}{r.kind === "packs" ? " (exam packs)" : " (class list)"}
                </option>
              ))}
            </select>
            <input className="input grow" type="password" placeholder="Passphrase" value={pass} onChange={(e) => setPass(e.target.value)} />
            <button
              className="btn"
              disabled={!!busy || !pass || !rosterId}
              onClick={async () => {
                setBusy("roster");
                setErr("");
                try {
                  const r = await api<{
                    type?: string;
                    teacher?: string;
                    title?: string;
                    packs?: number;
                    questions?: number;
                    count?: number;
                    courses?: { name: string; students: number }[] | string[];
                  }>("/api/admin/setup", {
                    method: "POST",
                    body: JSON.stringify({ rosterId, passphrase: pass }),
                  });
                  if (r.type === "packs") notify(`Loaded ${r.packs} packs · ${r.title}`);
                  else if (r.type === "exam") notify(`Loaded ${r.title} · ${r.questions} questions (${r.count} each)`);
                  else notify(`Loaded ${r.teacher}`);
                  setPass("");
                  window.location.reload();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy("");
                }
              }}
            >
              {busy === "roster" ? "Opening…" : "Unlock"}
            </button>
          </div>
        </section>
      )}

      <section className="card pad stack gap-16">
        <div className="stack gap-8">
          <h3>Backup &amp; restore</h3>
          <p className="muted">
            Everything lives on this computer. Download a backup before every exam (and after results are in).
            A copy is also saved automatically when you stop the server.
          </p>
        </div>
        <div className="row gap-8 wrap">
          <button className="btn" onClick={download} disabled={!!busy}>{busy === "download" ? "Preparing…" : "Download backup"}</button>
          <button className="btn ghost" onClick={snapshot} disabled={!!busy}>{busy === "snapshot" ? "Saving…" : "Save backup on this computer"}</button>
          <button className="btn ghost" onClick={() => file.current?.click()} disabled={!!busy}>Restore from file…</button>
          <input ref={file} type="file" accept=".tar.gz,application/gzip" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreFile(f); e.target.value = ""; }} />
        </div>
        {backups.length > 0 && (
          <div className="stack gap-8">
            <span className="eyebrow">Saved on this computer</span>
            <div className="card" style={{ maxHeight: 220, overflow: "auto" }}>
              {backups.slice(0, 8).map((b) => (
                <div key={b.file} className="list-row" style={{ cursor: "default" }}>
                  <span className="stack gap-4 grow">
                    <span className="mono small">{b.file}</span>
                    <span className="small muted">{new Date(b.at).toLocaleString()} · {size(b.bytes)}</span>
                  </span>
                  <button className="btn ghost sm" disabled={!!busy} onClick={() => restoreLocal(b.file)}>
                    {busy === b.file ? "Restoring…" : "Restore"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {err && <p className="error">{err}</p>}
      </section>
    </>
  );
}
