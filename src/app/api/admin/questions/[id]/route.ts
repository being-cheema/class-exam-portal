import { db, pruneMedia } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { validateQuestion } from "@/lib/questions";
import { toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

async function handlePUT(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = toId((await params).id);
  const v = validateQuestion(await req.json().catch(() => ({})));
  if (typeof v === "string") return fail(v);
  const sql = await db();
  const res = await sql`update questions set text = ${v.text}, options = ${sql.json(v.options)}, correct = ${v.correct},
                        image_id = ${v.image_id ?? null}, doc_id = ${v.doc_id ?? null} where id = ${id}`;
  if (res.count === 0) return fail("Question not found.", 404);
  await pruneMedia(sql);
  return json({ ok: true });
}

async function handleDELETE(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  await sql`delete from questions where id = ${toId((await params).id)}`;
  await pruneMedia(sql);
  return json({ ok: true });
}

export const PUT = route(handlePUT, { repeatable: true });
export const DELETE = route(handleDELETE, { repeatable: true });
