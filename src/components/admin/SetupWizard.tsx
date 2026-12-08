"use client";

import { useEffect, useState } from "react";
import { api } from "./common";

type Roster = { id: string; file: string; kind?: "roster" | "packs" };

/** First visit: pick an admin password, optionally unlock the sealed class list. All in the browser. */
export default function SetupWizard({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<"password" | "roster">("password");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [rosters, setRosters] = useState<Roster[]>([]);
  const [rosterId, setRosterId] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    api<{ rosters: Roster[] }>("/api/admin/setup").then((r) => {
      setRosters(r.rosters);
      if (r.rosters[0]) setRosterId(r.rosters[0].id);
    }).catch(() => {});
  }, []);

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (pw.length < 8) { setErr("Use at least 8 characters."); return; }
    if (pw !== pw2) { setErr("The two passwords do not match."); return; }
    setBusy(true);
    try {
      await api("/api/admin/setup", { method: "POST", body: JSON.stringify({ password: pw }) });
      setStep("roster");
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function loadRoster(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await api<{
        type?: string;
        teacher: string;
        title?: string;
        questions?: number;
        courses: { name: string; students: number }[] | string[];
      }>("/api/admin/setup", {
        method: "POST",
        body: JSON.stringify({ rosterId, passphrase: pass }),
      });
      if (r.type === "exam") {
        setNote(`Loaded ${r.title} · ${r.questions} questions`);
      } else {
        const courses = (r.courses || []).map((c) => (typeof c === "string" ? c : `${c.name} (${c.students})`));
        setNote(`Loaded ${r.teacher}: ${courses.join(", ")}`);
      }
      setTimeout(onDone, 700);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center-page">
      <div className="entry stack gap-24" style={{ maxWidth: 480 }}>
        <div className="mark">E</div>
        <div className="stack gap-8">
          <span className="eyebrow">First-time setup</span>
          <h1>{step === "password" ? "Create admin password" : "Load your class list"}</h1>
          <p className="muted">
            {step === "password"
              ? "This password opens the teacher pages on this computer. You will not need the terminal for this."
              : "If you were sent a passphrase for your sealed class list, enter it here. Or skip and add students later."}
          </p>
        </div>

        {step === "password" && (
          <form className="stack gap-16" onSubmit={savePassword}>
            <div className="field">
              <label className="label" htmlFor="pw">New password</label>
              <input id="pw" type="password" className="input" style={{ height: 48 }} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
            </div>
            <div className="field">
              <label className="label" htmlFor="pw2">Type it again</label>
              <input id="pw2" type="password" className="input" style={{ height: 48 }} value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </div>
            {err && <p className="error">{err}</p>}
            <button className="btn" style={{ height: 48, justifyContent: "center" }} disabled={busy || !pw || !pw2}>
              {busy ? "Saving…" : "Continue"}
            </button>
          </form>
        )}

        {step === "roster" && (
          <form className="stack gap-16" onSubmit={loadRoster}>
            {rosters.length > 0 ? (
              <>
                <div className="field">
                  <label className="label" htmlFor="who">Whose class list?</label>
                  <select id="who" className="select" value={rosterId} onChange={(e) => setRosterId(e.target.value)}>
                    {rosters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id}{r.kind === "packs" ? " (exam packs)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="pass">Passphrase</label>
                  <input id="pass" type="password" className="input" style={{ height: 48 }} value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
                </div>
                {err && <p className="error">{err}</p>}
                {note && <p className="note">{note}</p>}
                <div className="row gap-12">
                  <button type="button" className="btn ghost grow" style={{ justifyContent: "center" }} disabled={busy} onClick={onDone}>Skip for now</button>
                  <button className="btn grow" style={{ justifyContent: "center" }} disabled={busy || !pass || !rosterId}>
                    {busy ? "Opening…" : "Load class list"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="note">No sealed class lists in this copy. Add students later from a course page.</p>
                <button type="button" className="btn" style={{ height: 48, justifyContent: "center" }} onClick={onDone}>Open admin</button>
              </>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
