import fs from "node:fs";
import path from "node:path";
import { backupsDir, dumpBackup, restoreBackup, writeBackup } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { route } from "@/lib/retry";

/** Lists local backup files, or downloads a fresh dump (`?download=1`). */
async function handleGET(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const url = new URL(req.url);
  if (url.searchParams.get("download") === "1") {
    const { buffer, file } = await dumpBackup();
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const dir = backupsDir();
  if (!fs.existsSync(dir)) return json({ backups: [] });
  const backups = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".tar.gz"))
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, bytes: st.size, at: st.mtime.toISOString() };
    })
    .sort((a, b) => b.at.localeCompare(a.at));
  return json({ backups });
}

/**
 * Body options:
 *  - multipart file field `file`: restore from an uploaded dump
 *  - JSON `{ file: "manual-….tar.gz" }`: restore a backup already in data/backups
 *  - JSON `{ action: "snapshot" }`: write a named backup now without downloading
 */
async function handlePOST(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const type = req.headers.get("content-type") || "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) return fail("Choose a backup file to restore.");
    if (file.size < 100) return fail("That file is too small to be a backup.");
    if (file.size > 500 * 1024 * 1024) return fail("Backup file is larger than 500 MB.");
    const buf = Buffer.from(await file.arrayBuffer());
    await restoreBackup(buf);
    return json({ ok: true });
  }
  const body = (await req.json().catch(() => ({}))) as { file?: string; action?: string };
  if (body.action === "snapshot") {
    const r = await writeBackup("manual");
    return json({ ok: true, ...r });
  }
  const name = String(body.file || "");
  if (!/^[A-Za-z0-9._-]+\.tar\.gz$/.test(name)) return fail("Pick a backup from the list.");
  const full = path.join(backupsDir(), name);
  if (!fs.existsSync(full)) return fail("That backup file was not found.");
  await restoreBackup(full);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: false });
