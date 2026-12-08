"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Notify, type Question, type Test } from "./common";
import { downloadText, parseQuestionsCsv, parseQuestionsJson, type ParsedQuestion } from "@/lib/csv";
import Reader from "../Reader";

const KEYS = "ABCDEFGH";
type Media = { id: number; name: string; mime: string } | null;
type Draft = { id?: number; text: string; options: string[]; correct: number; image: Media; doc: Media };
const blank = (): Draft => ({ text: "", options: ["", "", "", ""], correct: -1, image: null, doc: null });

export default function Questions({ test, notify, onChange }: { test: Test; notify: Notify; onChange?: () => void }) {
  const [rows, setRows] = useState<Question[]>([]);
  const [personal, setPersonal] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<Question | null>(null);

  const base = `/api/admin/tests/${test.id}/questions`;
  const load = useCallback(async () => {
    const data = await api<{ questions: Question[]; personal: number } | Question[]>(base);
    if (Array.isArray(data)) {
      setRows(data);
      setPersonal(0);
    } else {
      setRows(data.questions);
      setPersonal(data.personal ?? 0);
    }
    onChange?.();
  }, [base, onChange]);
  useEffect(() => { load(); }, [load]);

  const edit = (x: Question) =>
    setDraft({
      id: x.id, text: x.text, options: x.options.slice(), correct: x.correct,
      image: x.image_id ? { id: x.image_id, name: "Image", mime: "image/*" } : null,
      doc: x.doc_id ? { id: x.doc_id, name: x.doc_name ?? "Document", mime: x.doc_mime ?? "" } : null,
    });

  async function remove(x: Question) {
    if (!window.confirm("Delete this question?")) return;
    await api(`/api/admin/questions/${x.id}`, { method: "DELETE" });
    notify("Question deleted");
    load();
  }

  async function removeAll() {
    if (!window.confirm(`Delete all ${rows.length} questions and their files? This cannot be undone.`)) return;
    await api(base, { method: "DELETE" });
    notify("All questions deleted");
    load();
  }

  const per = test.count;
  const shown = rows.filter((r) => !q || r.text.toLowerCase().includes(q.toLowerCase()) || r.options.some((o) => o.toLowerCase().includes(q.toLowerCase())));

  return (
    <>
      <section className="row between wrap gap-16">
        <div className="stack gap-8">
          <span className="eyebrow">Question pool</span>
          <h1>{rows.length} question{rows.length === 1 ? "" : "s"}</h1>
          <p className="muted">
            {personal > 0
              ? `${personal} per-student case MCQs are loaded with Materials (one fixed paper each; options stay A–D so evidence paths work). Shared pool below is optional.`
              : `Each student gets ${Math.min(per, rows.length || per)} random questions from this pool, with the options shuffled.`}
            {personal === 0 && rows.length > 0 && rows.length < per && ` The pool is smaller than ${per}, so everyone gets all ${rows.length} in a random order.`}
          </p>
        </div>
        <div className="row gap-8">
          <button className="btn ghost" onClick={() => { setImporting(true); setDraft(null); }}>Import CSV or JSON</button>
          <button className="btn" onClick={() => { setDraft(blank()); setImporting(false); }}>Add question</button>
        </div>
      </section>

      {importing && <Importer base={base} onClose={() => setImporting(false)} onDone={(n) => { notify(`${n} questions imported`); setImporting(false); load(); }} />}
      {draft && <Editor base={base} draft={draft} setDraft={setDraft} onSaved={() => { notify("Question saved"); setDraft(null); load(); }} />}

      <section className="stack gap-12">
        <div className="row gap-12">
          <input className="input grow" placeholder="Search questions" value={q} onChange={(e) => setQ(e.target.value)} />
          {rows.length > 0 && <button className="btn danger" onClick={removeAll}>Delete all</button>}
        </div>
        <div className="card" style={{ padding: "0 24px" }}>
          {shown.map((x) => (
            <div className="qrow" key={x.id}>
              <span className="muted mono">#{x.id}</span>
              <div className="stack gap-4" style={{ minWidth: 0 }}>
                <p style={{ whiteSpace: "pre-wrap" }}>{x.text}</p>
                <ul className="opts-mini">
                  {x.options.map((o, i) => <li key={i} className={i === x.correct ? "c" : ""}>{KEYS[i]}. {o}{i === x.correct ? "  ✓" : ""}</li>)}
                </ul>
                <div className="row gap-8" style={{ marginTop: 4 }}>
                  {x.image_id && <span className="pill">Image</span>}
                  {x.doc_id && <span className="pill">{x.doc_name}</span>}
                </div>
              </div>
              <div className="row gap-8" style={{ alignItems: "flex-start" }}>
                <button className="link small" onClick={() => setPreview(x)}>Preview</button>
                <button className="link small" onClick={() => { edit(x); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
                <button className="link small" onClick={() => remove(x)}>Delete</button>
              </div>
            </div>
          ))}
          {!shown.length && <p className="muted" style={{ padding: 32, textAlign: "center" }}>{rows.length ? "No matches." : "No questions yet. Add one, or import a file."}</p>}
        </div>
      </section>

      {preview && <Preview q={preview} onClose={() => setPreview(null)} />}
    </>
  );
}

function Preview({ q, onClose }: { q: Question; onClose: () => void }) {
  const [doc, setDoc] = useState(false);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
        <span className="eyebrow">Preview · as a student sees it (options are shuffled per student)</span>
        <p className="qtext">{q.text}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {q.image_id && <img className="qimg" src={`/api/media/${q.image_id}`} alt="" />}
        {q.doc_id && <button className="btn ghost sm doc-btn" onClick={() => setDoc(true)}>Open document · {q.doc_name}</button>}
        <div className="stack gap-8">
          {q.options.map((o, i) => <div key={i} className={`opt ${i === q.correct ? "on" : ""}`}><span className="key">{KEYS[i]}</span><span>{o}</span></div>)}
        </div>
        <button className="btn" style={{ alignSelf: "flex-end" }} onClick={onClose}>Close</button>
      </div>
      {doc && q.doc_id && <div onClick={(e) => e.stopPropagation()}><Reader doc={{ url: `/api/media/${q.doc_id}`, name: q.doc_name, mime: q.doc_mime }} onClose={() => setDoc(false)} /></div>}
    </div>
  );
}

function Upload({ label, accept, value, onChange }: { label: string; accept: string; value: Media; onChange: (m: Media) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function pick(f: File) {
    setBusy(true);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", f);
      onChange(await api<NonNullable<Media>>("/api/admin/media", { method: "POST", body: fd }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="field">
      <span className="label">{label}</span>
      {value ? (
        <div className="row gap-12 card" style={{ padding: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value.mime.startsWith("image") && <img src={`/api/media/${value.id}`} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 6 }} />}
          <span className="grow small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{value.name}</span>
          <button className="link small" onClick={() => onChange(null)}>Remove</button>
        </div>
      ) : (
        <button className="drop" onClick={() => ref.current?.click()} disabled={busy} style={{ cursor: "pointer", background: "none", font: "inherit" }}>
          {busy ? "Uploading…" : "Choose a file · up to 20 MB"}
        </button>
      )}
      <input ref={ref} type="file" accept={accept} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ""; }} />
      {err && <p className="error" style={{ marginTop: 8 }}>{err}</p>}
    </div>
  );
}

function Editor({ base, draft, setDraft, onSaved }: { base: string; draft: Draft; setDraft: (d: Draft | null) => void; onSaved: () => void }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setDraft({ ...draft, ...p });

  async function save() {
    setErr("");
    setBusy(true);
    const body = JSON.stringify({ text: draft.text, options: draft.options, correct: draft.correct, image_id: draft.image?.id ?? null, doc_id: draft.doc?.id ?? null });
    try {
      if (draft.id) await api(`/api/admin/questions/${draft.id}`, { method: "PUT", body });
      else await api(base, { method: "POST", body });
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card pad stack gap-20" style={{ gap: 20 }}>
      <div className="row between">
        <h3>{draft.id ? `Edit question #${draft.id}` : "New question"}</h3>
        <button className="link small" onClick={() => setDraft(null)}>Cancel</button>
      </div>
      <div className="field">
        <label className="label" htmlFor="qt">Question</label>
        <textarea id="qt" className="textarea" rows={4} value={draft.text} onChange={(e) => set({ text: e.target.value })} autoFocus />
      </div>
      <div className="field">
        <span className="label">Options · select the correct one</span>
        <div className="stack gap-8">
          {draft.options.map((o, i) => (
            <div className="optedit" key={i}>
              <input type="radio" className="radio" name="correct" checked={draft.correct === i} onChange={() => set({ correct: i })} aria-label={`Option ${KEYS[i]} is correct`} />
              <input className="input" value={o} placeholder={`Option ${KEYS[i]}`} onChange={(e) => { const opts = draft.options.slice(); opts[i] = e.target.value; set({ options: opts }); }} />
              <button className="link muted" disabled={draft.options.length <= 2} aria-label="Remove option"
                onClick={() => { const opts = draft.options.filter((_, j) => j !== i); set({ options: opts, correct: draft.correct === i ? -1 : draft.correct > i ? draft.correct - 1 : draft.correct }); }}>×</button>
            </div>
          ))}
        </div>
        {draft.options.length < 8 && <button className="link small" style={{ alignSelf: "flex-start", marginTop: 8 }} onClick={() => set({ options: [...draft.options, ""] })}>Add option</button>}
      </div>
      <div className="two">
        <Upload label="Image shown with the question (optional)" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" value={draft.image} onChange={(m) => set({ image: m })} />
        <Upload label="Document to read, PDF or image (optional)" accept="application/pdf,image/png,image/jpeg,image/webp" value={draft.doc} onChange={(m) => set({ doc: m })} />
      </div>
      {err && <p className="error">{err}</p>}
      <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
        <button className="btn ghost" onClick={() => setDraft(null)}>Cancel</button>
        <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save question"}</button>
      </div>
    </section>
  );
}

const CSV_TEMPLATE = `question,option_a,option_b,option_c,option_d,answer
"What is the capital of France?",Berlin,Madrid,Paris,Rome,C
"Which of these is a prime number?",21,27,29,33,C
`;

function Importer({ base, onClose, onDone }: { base: string; onClose: () => void; onDone: (n: number) => void }) {
  const [items, setItems] = useState<ParsedQuestion[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);

  async function read(f: File) {
    const text = await f.text();
    const r = f.name.toLowerCase().endsWith(".json") ? parseQuestionsJson(text) : parseQuestionsCsv(text);
    setName(f.name);
    setItems(r.items);
    setErrors(r.errors);
  }

  async function save() {
    setBusy(true);
    try {
      for (let i = 0; i < items.length; i += 200) {
        await api(base, { method: "POST", body: JSON.stringify({ questions: items.slice(i, i + 200) }) });
      }
      onDone(items.length);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card pad stack gap-16">
      <div className="row between">
        <h3>Import questions</h3>
        <button className="link small" onClick={onClose}>Cancel</button>
      </div>
      <p className="small muted">
        CSV columns: question, then 2 to 8 options, then the answer as a letter (A, B, C…). A header row is optional. JSON: a list of
        {" "}<span className="mono">{`{"question", "options": [...], "answer": "B"}`}</span>. Attach images and documents afterwards with Edit.
      </p>
      <div className="row gap-8">
        <button className="btn ghost sm" onClick={() => downloadText("questions-template.csv", CSV_TEMPLATE)}>CSV template</button>
        <button className="btn sm" onClick={() => ref.current?.click()}>Choose file</button>
        <input ref={ref} type="file" accept=".csv,.json,text/csv,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); e.target.value = ""; }} />
        {name && <span className="small muted">{name}: {items.length} question{items.length === 1 ? "" : "s"} ready</span>}
      </div>
      {errors.length > 0 && (
        <div className="error stack gap-4">
          {errors.slice(0, 8).map((e, i) => <span key={i}>{e}</span>)}
          {errors.length > 8 && <span>…and {errors.length - 8} more</span>}
        </div>
      )}
      {items.length > 0 && (
        <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
          {errors.length > 0 && <span className="small muted grow">Rows with problems are skipped.</span>}
          <button className="btn" onClick={save} disabled={busy}>{busy ? "Importing…" : `Import ${items.length} questions`}</button>
        </div>
      )}
    </section>
  );
}
