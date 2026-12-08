"use client";

import { useEffect, useRef, useState } from "react";

/** `url` is where the file lives; it may be a preloaded in-memory copy (blob: URL). */
export type Doc = { url: string; name: string | null; mime: string | null };

function isPdf(mime: string | null) {
  return mime === "application/pdf";
}
function isImage(mime: string | null) {
  return !!mime && mime.startsWith("image/");
}
function isText(mime: string | null, name: string | null) {
  if (mime && (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml" || mime === "application/sql" || mime === "application/toml")) return true;
  const base = (name || "").toLowerCase();
  if (base === "makefile" || base === "dockerfile" || base === "cmakelists.txt") return true;
  const ext = base.includes(".") ? base.split(".").pop()! : "";
  return ["md", "csv", "tsv", "json", "xml", "html", "htm", "css", "py", "java", "c", "cpp", "cc", "h", "hpp", "cs", "js", "mjs", "cjs", "ts", "tsx", "jsx", "sql", "r", "rb", "go", "rs", "kt", "swift", "php", "pl", "lua", "sh", "bash", "zsh", "fish", "ps1", "psm1", "yml", "yaml", "toml", "ini", "cfg", "conf", "env", "log", "txt", "ipynb", "tex", "bib", "makefile", "mk"].includes(ext);
}

/** In-page document reader. PDFs are drawn onto canvases, so there is no text to copy and no browser PDF toolbar.
 *  `docked` = right-hand exam panel (not a full-screen takeover). */
export default function Reader({
  doc,
  onClose,
  docked = false,
  onPrev,
  onNext,
  hasPrev = false,
  hasNext = false,
  positionLabel,
}: {
  doc: Doc;
  onClose: () => void;
  docked?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1.3);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState("");
  const [text, setText] = useState<string | null>(null);
  const pdfMode = isPdf(doc.mime);
  const imageMode = isImage(doc.mime);
  const textMode = !pdfMode && !imageMode && isText(doc.mime, doc.name);
  const src = doc.url;
  const pdfRef = useRef<unknown>(null);

  useEffect(() => {
    setError("");
    setText(null);
    setPages(0);
    setScale(1.3);
    pdfRef.current = null;
  }, [src]);

  useEffect(() => {
    if (!pdfMode) return;
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const data = new Uint8Array(await (await fetch(src)).arrayBuffer());
        const pdf = await pdfjs.getDocument({ data }).promise;
        if (cancelled) return;
        pdfRef.current = pdf;
        setPages(pdf.numPages);
      } catch {
        if (!cancelled) setError("Could not open this document.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfMode, src]);

  useEffect(() => {
    const pdf = pdfRef.current as import("pdfjs-dist").PDFDocumentProxy | null;
    if (!pdf || !host.current) return;
    let cancelled = false;
    const el = host.current;
    el.innerHTML = "";
    (async () => {
      const ratio = window.devicePixelRatio || 1;
      for (let i = 1; i <= pdf.numPages && !cancelled; i++) {
        const page = await pdf.getPage(i);
        const vp = page.getViewport({ scale: scale * ratio });
        const canvas = document.createElement("canvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        canvas.style.width = `${vp.width / ratio}px`;
        canvas.style.height = `${vp.height / ratio}px`;
        el.appendChild(canvas);
        await page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp }).promise;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pages, scale]);

  useEffect(() => {
    if (!textMode) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error("fail");
        const body = await res.text();
        if (!cancelled) setText(body);
      } catch {
        if (!cancelled) setError("Could not open this file.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [textMode, src]);

  return (
    <div className={`reader locked${docked ? " reader-docked" : ""}`} role="dialog" aria-label={doc.name ?? "Document"}>
      <div className="reader-bar">
        <span className="eyebrow">Document</span>
        <span className="grow" style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.name}</span>
        {pdfMode && <span className="small muted">{pages ? `${pages} page${pages > 1 ? "s" : ""}` : "Loading…"}</span>}
        {(pdfMode || imageMode) && (
          <>
            <button className="btn ghost sm" onClick={() => setScale((s) => Math.max(0.6, +(s - 0.2).toFixed(1)))} aria-label="Zoom out">−</button>
            <span className="small mono" style={{ width: 44, textAlign: "center" }}>{Math.round(scale * 77)}%</span>
            <button className="btn ghost sm" onClick={() => setScale((s) => Math.min(3, +(s + 0.2).toFixed(1)))} aria-label="Zoom in">+</button>
          </>
        )}
        {(onPrev || onNext) && (
          <>
            <button className="btn ghost sm" onClick={onPrev} disabled={!hasPrev} aria-label="Previous file">← Prev</button>
            {positionLabel && <span className="small muted mono">{positionLabel}</span>}
            <button className="btn ghost sm" onClick={onNext} disabled={!hasNext} aria-label="Next file">Next →</button>
          </>
        )}
        <button className="btn sm" onClick={onClose}>{docked ? "Files" : "Close"}</button>
      </div>
      <div className={`reader-body ${textMode ? "reader-text-wrap" : ""}`}>
        {error && <p className="error">{error}</p>}
        {pdfMode && <div ref={host} className="stack gap-16" style={{ alignItems: "center" }} />}
        {imageMode && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={doc.name ?? ""} style={{ width: `${scale * 60}%` }} draggable={false} />
        )}
        {textMode && text !== null && <pre className="reader-text">{text}</pre>}
        {!pdfMode && !imageMode && !textMode && !error && (
          <p className="muted">This file type cannot be previewed inside the exam. Ask the invigilator if you need it as a PDF or text file.</p>
        )}
      </div>
    </div>
  );
}
