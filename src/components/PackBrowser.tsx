"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Reader, { type Doc } from "./Reader";

type Node = {
  name: string;
  path: string;
  dir: boolean;
  children?: Node[];
  key?: string;
  mime?: string;
  size?: number;
  preview?: boolean;
};

type Pack = { hasPack: boolean; zipName: string | null; files: number; tree: Node[] };

function size(n?: number) {
  if (n == null) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function flattenPreviewable(nodes: Node[]): Node[] {
  const out: Node[] = [];
  const walk = (list: Node[]) => {
    for (const n of list) {
      if (n.dir && n.children) walk(n.children);
      else if (!n.dir && n.preview && n.key) out.push(n);
    }
  };
  walk(nodes);
  return out;
}

function Tree({ nodes, depth, onOpen }: { nodes: Node[]; depth: number; onOpen: (n: Node) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <ul className="pack-tree" style={{ paddingLeft: depth ? 14 : 0 }}>
      {nodes.map((n) => (
        <li key={n.path}>
          {n.dir ? (
            <>
              <button className="pack-row" onClick={() => setOpen((o) => ({ ...o, [n.path]: !o[n.path] }))}>
                <span className="pack-ico" aria-hidden>{open[n.path] ? "▾" : "▸"}</span>
                <span className="grow">{n.name}</span>
                <span className="small muted">folder</span>
              </button>
              {open[n.path] && n.children && <Tree nodes={n.children} depth={depth + 1} onOpen={onOpen} />}
            </>
          ) : (
            <button className="pack-row" disabled={!n.preview} onClick={() => n.preview && onOpen(n)} title={n.preview ? "Open" : "This file type cannot be previewed in the exam"}>
              <span className="pack-ico" aria-hidden>·</span>
              <span className="grow" style={{ textAlign: "left" }}>{n.name}</span>
              <span className="small muted">{size(n.size)}{n.preview ? "" : " · no preview"}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Right-side in-exam file panel. Files open inside this column — questions stay visible on the left. */
export default function PackBrowser({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [pack, setPack] = useState<Pack | null>(null);
  const [err, setErr] = useState("");
  const [doc, setDoc] = useState<Doc | null>(null);
  const [fileIndex, setFileIndex] = useState(0);

  const previewFiles = useMemo(() => (pack?.tree ? flattenPreviewable(pack.tree) : []), [pack]);

  const openAt = useCallback((idx: number) => {
    const n = previewFiles[idx];
    if (!n?.key) return;
    setFileIndex(idx);
    setDoc({ url: `/api/exam/pack/file/${n.key}`, name: n.name, mime: n.mime || null });
  }, [previewFiles]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/exam/pack", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { error?: string }).error || "Could not load your files.");
      setPack(data as Pack);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setErr("");
      setDoc(null);
      setFileIndex(0);
      load();
    }
  }, [open, load]);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && fileIndex > 0) {
        e.preventDefault();
        openAt(fileIndex - 1);
      } else if (e.key === "ArrowRight" && fileIndex < previewFiles.length - 1) {
        e.preventDefault();
        openAt(fileIndex + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doc, fileIndex, openAt, previewFiles.length]);

  if (!open) return null;

  return (
    <aside className="exam-pack locked" aria-label="Your files">
      <div className="exam-pack-bar">
        <div className="stack gap-2 grow" style={{ minWidth: 0 }}>
          <span className="eyebrow">Your files</span>
          <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {pack?.zipName ? pack.zipName.replace(/\.zip$/i, "") : "Material pack"}
            {pack?.files ? ` · ${pack.files} files` : ""}
          </span>
        </div>
        <button className="btn ghost sm" onClick={onClose}>Hide</button>
      </div>

      {doc ? (
        <div className="exam-pack-viewer">
          <Reader
            doc={doc}
            onClose={() => setDoc(null)}
            docked
            onPrev={() => openAt(fileIndex - 1)}
            onNext={() => openAt(fileIndex + 1)}
            hasPrev={fileIndex > 0}
            hasNext={fileIndex < previewFiles.length - 1}
            positionLabel={previewFiles.length ? `${fileIndex + 1} / ${previewFiles.length}` : undefined}
          />
        </div>
      ) : (
        <div className="exam-pack-body">
          {err && <p className="error">{err}</p>}
          {!pack && !err && <p className="muted">Loading your files…</p>}
          {pack && !pack.hasPack && (
            <p className="muted">No material pack was uploaded for your roll number. Ask the invigilator if that looks wrong.</p>
          )}
          {pack?.hasPack && (
            <>
              <p className="small muted" style={{ marginBottom: 10 }}>
                Open a file here — the exam stays on the left. Use ← Prev / Next → (or arrow keys) to move between files.
              </p>
              <Tree
                nodes={pack.tree}
                depth={0}
                onOpen={(n) => {
                  const idx = previewFiles.findIndex((f) => f.key === n.key);
                  openAt(idx >= 0 ? idx : 0);
                }}
              />
            </>
          )}
        </div>
      )}
    </aside>
  );
}

/** Lightweight probe used by the exam room to show the "Your files" button only when a pack exists. */
export async function studentHasPack(): Promise<boolean> {
  try {
    const res = await fetch("/api/exam/pack", { cache: "no-store" });
    if (!res.ok) return false;
    const data = (await res.json()) as { hasPack?: boolean };
    return !!data.hasPack;
  } catch {
    return false;
  }
}
