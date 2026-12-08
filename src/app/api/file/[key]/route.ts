import { db } from "@/lib/db";
import { route } from "@/lib/retry";

/**
 * Question images and documents, at an unguessable address that only appears inside a student's paper.
 * Files never change once uploaded (editing a question uploads a new file with a new key), so:
 *  - the browser caches the response for a year, and
 *  - the server reads a file from the database once and keeps it in memory, with requests for the
 *    same file waiting on that one read and at most 4 file reads running at a time.
 * Without this, 250 students pressing Start together sent every image request to the database at once and
 * ran it out of memory (load test, Dec 2026). Locally the memory copy also spares the embedded database.
 */

type File = { mime: string; data: Uint8Array };
const MAX_CACHE_BYTES = 96 * 1024 * 1024;
const MAX_PARALLEL_READS = 4;

const g = globalThis as unknown as { __files?: Map<string, Promise<File | null>>; __fileBytes?: number; __reads?: number; __waiters?: (() => void)[] };
const files: Map<string, Promise<File | null>> = (g.__files ??= new Map());
g.__fileBytes ??= 0;
g.__reads ??= 0;
const waiters = (g.__waiters ??= []);

async function limited<T>(fn: () => Promise<T>): Promise<T> {
  while (g.__reads! >= MAX_PARALLEL_READS) await new Promise<void>((r) => waiters.push(r));
  g.__reads!++;
  try {
    return await fn();
  } finally {
    g.__reads!--;
    waiters.shift()?.();
  }
}

function load(key: string): Promise<File | null> {
  const hit = files.get(key);
  if (hit) return hit;
  const p = limited(async () => {
    const sql = await db();
    const [m] = await sql<{ mime: string; data: Buffer }[]>`select mime, data from media where key = ${key}`;
    return m ? { mime: m.mime, data: new Uint8Array(m.data) } : null;
  });
  files.set(key, p);
  p.then(
    (f) => {
      if (!f) return void files.delete(key); // don't remember misses: the file may be uploaded later
      g.__fileBytes! += f.data.byteLength;
      // Forget the oldest files when the memory budget is exceeded (Map keeps insertion order).
      for (const [k, v] of files) {
        if (g.__fileBytes! <= MAX_CACHE_BYTES || k === key) break;
        files.delete(k);
        v.then((old: File | null) => { if (old) g.__fileBytes! -= old.data.byteLength; });
      }
    },
    () => files.delete(key), // a failed read is retried by the next request
  );
  return p;
}

async function handleGET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key;
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(key)) return new Response("Not found", { status: 404 });
  const f = await load(key);
  if (!f) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(f.data as BodyInit, {
    headers: {
      "Content-Type": f.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "CDN-Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      // An uploaded SVG could carry a script: never let a file run anything on this site.
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
    },
  });
}

export const GET = route(handleGET, { repeatable: true });
