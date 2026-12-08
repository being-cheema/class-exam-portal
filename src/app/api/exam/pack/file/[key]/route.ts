import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { readPackFile } from "@/lib/packs";
import { currentAttempt } from "@/lib/studentAttempt";
import { route } from "@/lib/retry";

/** Serves one file from the signed-in student's pack. Keys are unguessable and bound to that attempt. */
async function handleGET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return new Response(OFF_CAMPUS, { status: 403 });
  const a = await currentAttempt();
  if (!a || a.status !== "in_progress") return new Response("Not found", { status: 404 });
  const key = (await params).key;
  const sql = await db();
  const [f] = await sql<{ mime: string; name: string; path: string }[]>`
    select mime, name, path from student_pack_files
    where key = ${key} and test_id = ${a.test_id} and roll = ${a.roll}`;
  if (!f) return new Response("Not found", { status: 404 });
  const data = readPackFile(a.test_id, a.roll, key);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `inline; filename="${f.name.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox",
    },
  });
}

export const GET = route(handleGET, { repeatable: true });
