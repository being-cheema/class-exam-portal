"use client";

import { useEffect, useRef, useState } from "react";

/** `url` is where the file lives; it may be a preloaded in-memory copy (blob: URL). */
export type Doc = { url: string; name: string | null; mime: string | null };

/** In-page document reader. PDFs are drawn onto canvases, so there is no text to copy and no browser PDF toolbar. */
export default function Reader({ doc, onClose }: { doc: Doc; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1.3);
  const [pages, setPages] = useState(0);
  const [error, setError] = useState("");
  const isPdf = doc.mime === "application/pdf";
  const src = doc.url;
  const pdfRef = useRef<unknown>(null);

  useEffect(() => {
    if (!isPdf) return;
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
  }, [isPdf, src]);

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

  return (
    <div className="reader locked" role="dialog" aria-label={doc.name ?? "Document"}>
      <div className="reader-bar">
        <span className="eyebrow">Document</span>
        <span className="grow" style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.name}</span>
        {isPdf && <span className="small muted">{pages ? `${pages} page${pages > 1 ? "s" : ""}` : "Loading…"}</span>}
        <button className="btn ghost sm" onClick={() => setScale((s) => Math.max(0.6, +(s - 0.2).toFixed(1)))} aria-label="Zoom out">−</button>
        <span className="small mono" style={{ width: 44, textAlign: "center" }}>{Math.round(scale * 77)}%</span>
        <button className="btn ghost sm" onClick={() => setScale((s) => Math.min(3, +(s + 0.2).toFixed(1)))} aria-label="Zoom in">+</button>
        <button className="btn sm" onClick={onClose}>Close</button>
      </div>
      <div className="reader-body">
        {error && <p className="error">{error}</p>}
        {isPdf ? <div ref={host} className="stack gap-16" style={{ alignItems: "center" }} /> : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={doc.name ?? ""} style={{ width: `${scale * 60}%` }} draggable={false} />
        )}
      </div>
    </div>
  );
}
