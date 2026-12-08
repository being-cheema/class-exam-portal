"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import SetupWizard from "./SetupWizard";
import { api, type Notify } from "./common";

export type Crumb = { label: string; href?: string };

/** Sign-in gate, first-time setup, top bar with breadcrumbs, and toasts for every admin page. */
export default function AdminShell({ crumbs, children }: { crumbs: Crumb[]; children: (ctx: { notify: Notify; ip: string }) => React.ReactNode }) {
  const [state, setState] = useState<"loading" | "setup" | "login" | "in">("loading");
  const [ip, setIp] = useState("");
  const [toast, setToast] = useState("");
  const [bootErr, setBootErr] = useState("");

  const notify = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 2600);
  }, []);

  useEffect(() => {
    api<{ admin: boolean; ip: string; needsSetup?: boolean }>("/api/admin/session")
      .then((r) => {
        setIp(r.ip);
        if (r.needsSetup) setState("setup");
        else setState(r.admin ? "in" : "login");
      })
      .catch((e) => {
        setBootErr((e as Error).message || "Cannot reach the exam server.");
        setState("login");
      });
  }, []);

  if (state === "loading") return <main className="center-page"><p className="muted">Loading…</p></main>;
  if (state === "setup") return <SetupWizard onDone={() => setState("in")} />;
  if (state === "login") return <Login onIn={() => setState("in")} bootErr={bootErr} />;

  return (
    <div className="admin">
      <header className="admin-top">
        <Link href="/admin" className="row gap-12" style={{ textDecoration: "none" }}>
          <div className="mark">E</div>
          <span style={{ fontWeight: 500 }}>Exam admin</span>
        </Link>
        <nav className="crumbs grow" aria-label="Breadcrumb">
          {crumbs.map((c, i) => (
            <span key={i} className="row gap-8">
              <span aria-hidden>/</span>
              {c.href ? <Link href={c.href}>{c.label}</Link> : <span style={{ color: "var(--ink)" }}>{c.label}</span>}
            </span>
          ))}
        </nav>
        <a className="small muted" href="/" target="_blank" rel="noreferrer">Student page ↗</a>
        <button className="btn ghost sm" onClick={async () => { await api("/api/admin/session", { method: "DELETE" }); setState("login"); }}>Sign out</button>
      </header>
      <main className="admin-main">{children({ notify, ip })}</main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Login({ onIn, bootErr }: { onIn: () => void; bootErr?: string }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState(bootErr || "");
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");

  if (reset) {
    return (
      <main className="center-page">
        <form
          className="entry stack gap-24"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setErr("");
            if (next !== next2) { setErr("The new passwords do not match."); setBusy(false); return; }
            try {
              await api("/api/admin/setup", { method: "POST", body: JSON.stringify({ password: next, currentPassword: cur }) });
              onIn();
            } catch (x) {
              setErr((x as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="mark">E</div>
          <div className="stack gap-8">
            <h1>Change password</h1>
            <p className="muted">Enter the current password, then a new one. No terminal needed.</p>
          </div>
          <div className="field">
            <label className="label" htmlFor="cur">Current password</label>
            <input id="cur" type="password" className="input" style={{ height: 48 }} value={cur} onChange={(e) => setCur(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label className="label" htmlFor="n1">New password</label>
            <input id="n1" type="password" className="input" style={{ height: 48 }} value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="field">
            <label className="label" htmlFor="n2">Type it again</label>
            <input id="n2" type="password" className="input" style={{ height: 48 }} value={next2} onChange={(e) => setNext2(e.target.value)} />
          </div>
          {err && <p className="error">{err}</p>}
          <div className="row gap-12">
            <button type="button" className="btn ghost grow" style={{ justifyContent: "center" }} onClick={() => setReset(false)}>Back</button>
            <button className="btn grow" style={{ justifyContent: "center", height: 48 }} disabled={busy || !cur || !next}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </main>
    );
  }

  return (
    <main className="center-page">
      <form
        className="entry stack gap-24"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          try {
            await api("/api/admin/session", { method: "POST", body: JSON.stringify({ password: pw }) });
            onIn();
          } catch (x) {
            setErr((x as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mark">E</div>
        <div className="stack gap-8">
          <h1>Exam admin</h1>
          <p className="muted">Sign in to manage courses, tests and results.</p>
        </div>
        <div className="field">
          <label className="label" htmlFor="pw">Password</label>
          <input id="pw" type="password" className="input" style={{ height: 48 }} value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        </div>
        {err && <p className="error">{err}</p>}
        <button className="btn" style={{ height: 48, justifyContent: "center" }} disabled={busy || !pw}>{busy ? "Signing in…" : "Sign in"}</button>
        <button type="button" className="link small" onClick={() => { setReset(true); setErr(""); }}>Forgot or change password</button>
      </form>
    </main>
  );
}
