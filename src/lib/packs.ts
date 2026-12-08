/**
 * Per-student material packs: a teacher uploads a zip unique to each roll number.
 * Contents are extracted onto disk under data/packs/ and listed in the exam window.
 * Tests with no uploads behave exactly as before (Avisha's classes stay unchanged).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { dataDir, type Sql } from "./db";

export const MAX_ZIP_BYTES = 80 * 1024 * 1024; // 80 MB per student
export const MAX_FILES = 250;
export const MAX_FILE_BYTES = 40 * 1024 * 1024;

const SKIP = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/i;
// Only block things that could harm the lab PC if saved/opened outside the reader.
// .sh / .py / .js etc. are allowed — students only *read* them in the in-exam viewer (never executed).
const DANGEROUS_EXT = /\.(exe|bat|cmd|com|msi|scr|vbs|jse|wsf|jar|dll|so|dylib|app|dmg|pkg|apk|ipa)$/i;

const TEXT_EXTS = [
  ".txt", ".md", ".csv", ".tsv", ".json", ".xml", ".html", ".htm", ".css",
  ".py", ".java", ".c", ".cpp", ".cc", ".cxx", ".h", ".hpp", ".cs", ".js", ".ts", ".tsx", ".jsx", ".mjs", ".cjs",
  ".sql", ".r", ".rb", ".go", ".rs", ".kt", ".swift", ".php", ".pl", ".pm", ".lua", ".m", ".scala",
  ".sh", ".bash", ".zsh", ".fish", ".ps1", ".psm1",
  ".yml", ".yaml", ".toml", ".ini", ".cfg", ".conf", ".env", ".log", ".out", ".err",
  ".makefile", ".mk", ".cmake", ".gradle", ".properties", ".gitignore", ".dockerignore",
  ".ipynb", ".tex", ".bib", ".rtf",
];

const MIME: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".json": "application/json",
  ".xml": "application/xml",
  ".html": "text/html",
  ".htm": "text/html",
  ".css": "text/css",
  ".py": "text/x-python",
  ".java": "text/x-java-source",
  ".c": "text/x-c",
  ".cpp": "text/x-c",
  ".h": "text/x-c",
  ".hpp": "text/x-c",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".cjs": "text/javascript",
  ".ts": "text/typescript",
  ".tsx": "text/typescript",
  ".jsx": "text/javascript",
  ".sql": "application/sql",
  ".r": "text/x-r",
  ".rb": "text/x-ruby",
  ".go": "text/x-go",
  ".rs": "text/rust",
  ".kt": "text/x-kotlin",
  ".swift": "text/x-swift",
  ".sh": "text/x-shellscript",
  ".bash": "text/x-shellscript",
  ".zsh": "text/x-shellscript",
  ".fish": "text/x-shellscript",
  ".ps1": "text/plain",
  ".psm1": "text/plain",
  ".yml": "text/yaml",
  ".yaml": "text/yaml",
  ".toml": "application/toml",
  ".ini": "text/plain",
  ".cfg": "text/plain",
  ".conf": "text/plain",
  ".env": "text/plain",
  ".log": "text/plain",
  ".ipynb": "application/json",
  ".tex": "text/x-tex",
  ".rtf": "application/rtf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

export function guessMime(filePath: string): string {
  const base = path.posix.basename(filePath).toLowerCase();
  if (base === "makefile" || base === "dockerfile" || base === "cmakelists.txt") return "text/plain";
  return MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

export function isPreviewable(mime: string, filePath: string): boolean {
  if (mime.startsWith("image/") || mime === "application/pdf") return true;
  if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml" || mime === "application/sql" || mime === "application/toml") return true;
  const base = path.posix.basename(filePath).toLowerCase();
  if (base === "makefile" || base === "dockerfile" || base === "cmakelists.txt") return true;
  const ext = path.extname(filePath).toLowerCase();
  return TEXT_EXTS.includes(ext);
}

export function packsRoot() {
  return path.join(dataDir(), "packs");
}

function packDir(testId: number, roll: string) {
  const safe = roll.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "roll";
  return path.join(packsRoot(), String(testId), safe);
}

function cleanPath(raw: string): string | null {
  let p = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!p || p.includes("\0") || SKIP.test(p)) return null;
  const parts = p.split("/").filter((x) => x && x !== "." && x !== "..");
  if (!parts.length) return null;
  p = parts.join("/");
  if (DANGEROUS_EXT.test(p)) return null;
  return p;
}

export type ExtractedFile = { path: string; name: string; mime: string; size: number; data: Uint8Array };

/** Unzips a student pack in memory, rejecting path tricks and oversized archives. */
export function extractZip(buf: Uint8Array): ExtractedFile[] {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(buf, { filter: (file) => !file.name.endsWith("/") });
  } catch {
    throw new Error("That file is not a valid zip archive.");
  }
  const out: ExtractedFile[] = [];
  let total = 0;
  for (const [raw, data] of Object.entries(entries)) {
    const p = cleanPath(raw);
    if (!p) continue;
    if (data.byteLength > MAX_FILE_BYTES) throw new Error(`A file inside the zip is larger than ${MAX_FILE_BYTES / (1024 * 1024)} MB (${p}).`);
    total += data.byteLength;
    if (total > MAX_ZIP_BYTES) throw new Error(`Unzipped contents exceed ${MAX_ZIP_BYTES / (1024 * 1024)} MB.`);
    if (out.length >= MAX_FILES) throw new Error(`A pack can have at most ${MAX_FILES} files.`);
    out.push({ path: p, name: path.posix.basename(p), mime: guessMime(p), size: data.byteLength, data });
  }
  if (!out.length) throw new Error("The zip is empty (or only had system junk like __MACOSX).");
  out.sort((a, b) => a.path.localeCompare(b.path));
  return out;
}

/**
 * Guess the roll number from a filename like `21CS1042.zip`, `21CS1042_pack.zip`, or `pack-21CS1042.zip`.
 * Prefers an exact roster match (case-insensitive).
 */
export function rollFromFilename(filename: string, roster: string[]): string | null {
  const base = path.basename(filename).replace(/\.zip$/i, "").trim();
  if (!base) return null;
  const lower = new Map(roster.map((r) => [r.toLowerCase(), r]));
  if (lower.has(base.toLowerCase())) return lower.get(base.toLowerCase())!;
  // Try longest roster roll contained in the name (avoids matching tiny fragments).
  const hits = roster
    .filter((r) => r.length >= 4 && base.toLowerCase().includes(r.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  return hits[0] ?? null;
}

/** Writes extracted files to disk and replaces any previous pack for this student on this test. */
export async function savePack(
  sql: Sql,
  testId: number,
  roll: string,
  zipName: string,
  files: ExtractedFile[],
  closureToken = "",
): Promise<{ fileCount: number; totalBytes: number }> {
  const dir = packDir(testId, roll);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  await sql`delete from student_packs where test_id = ${testId} and roll = ${roll}`;
  const totalBytes = files.reduce((s, f) => s + f.size, 0);
  await sql`insert into student_packs (test_id, roll, zip_name, file_count, total_bytes, closure_token)
            values (${testId}, ${roll}, ${zipName.slice(0, 200)}, ${files.length}, ${totalBytes}, ${String(closureToken || "").trim()})`;

  for (const f of files) {
    const key = crypto.randomBytes(18).toString("base64url");
    const abs = path.join(dir, key);
    fs.writeFileSync(abs, f.data);
    await sql`insert into student_pack_files (test_id, roll, path, name, mime, size, key)
              values (${testId}, ${roll}, ${f.path}, ${f.name}, ${f.mime}, ${f.size}, ${key})`;
  }
  return { fileCount: files.length, totalBytes };
}

export async function deletePack(sql: Sql, testId: number, roll: string) {
  await sql`delete from student_packs where test_id = ${testId} and roll = ${roll}`;
  fs.rmSync(packDir(testId, roll), { recursive: true, force: true });
}

export async function deleteAllPacks(sql: Sql, testId: number) {
  await sql`delete from student_packs where test_id = ${testId}`;
  fs.rmSync(path.join(packsRoot(), String(testId)), { recursive: true, force: true });
}

export function readPackFile(testId: number, roll: string, key: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return null;
  const abs = path.join(packDir(testId, roll), key);
  if (!abs.startsWith(packDir(testId, roll))) return null;
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs);
}

export type PackTreeNode = { name: string; path: string; dir: boolean; children?: PackTreeNode[]; key?: string; mime?: string; size?: number; preview?: boolean };

/** Builds a nested folder tree from flat pack file rows. */
export function buildTree(files: { path: string; name: string; mime: string; size: number; key: string }[]): PackTreeNode[] {
  type Dir = { name: string; path: string; dir: true; children: Map<string, Dir | PackTreeNode> };
  const root: Dir = { name: "", path: "", dir: true, children: new Map() };
  for (const f of files) {
    const parts = f.path.split("/");
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i];
      const p = parts.slice(0, i + 1).join("/");
      let next = cur.children.get(name);
      if (!next || !("dir" in next) || !next.dir) {
        next = { name, path: p, dir: true, children: new Map() };
        cur.children.set(name, next);
      }
      cur = next as Dir;
    }
    cur.children.set(f.name, {
      name: f.name,
      path: f.path,
      dir: false,
      key: f.key,
      mime: f.mime,
      size: f.size,
      preview: isPreviewable(f.mime, f.path),
    });
  }
  const toArr = (d: Dir): PackTreeNode[] =>
    [...d.children.values()]
      .map((n) => ("dir" in n && n.dir ? { name: n.name, path: n.path, dir: true as const, children: toArr(n as Dir) } : (n as PackTreeNode)))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  return toArr(root);
}
