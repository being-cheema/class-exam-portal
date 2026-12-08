import { db } from "@/lib/db";
import { isAdmin } from "@/lib/auth";
import { currentAttempt } from "@/lib/studentAttempt";
import { route } from "@/lib/retry";

async function handleGET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return new Response("Not found", { status: 404 });
  const sql = await db();
  if (!(await isAdmin())) {
    // Students may only fetch files attached to questions in their own paper.
    const a = await currentAttempt();
    if (!a || a.status !== "in_progress") return new Response("Forbidden", { status: 403 });
    const ids = a.items.map((i) => i.q);
    const [ok] = await sql`select 1 from questions where id = any(${ids}) and (image_id = ${id} or doc_id = ${id}) limit 1`;
    if (!ok) return new Response("Forbidden", { status: 403 });
  }
  const [m] = await sql<{ mime: string; data: Buffer }[]>`select mime, data from media where id = ${id}`;
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(m.data), {
    headers: { "Content-Type": m.mime, "Cache-Control": "private, max-age=3600", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff" },
  });
}

export const GET = route(handleGET, { repeatable: true });
