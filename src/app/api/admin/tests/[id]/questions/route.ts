import { db, pruneMedia } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { validateQuestion, type QuestionInput } from "@/lib/questions";
import { getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const testId = toId((await params).id);
  // Shared pool only in the editor. Per-student case MCQs are loaded with packs (too many to list).
  const rows = await sql`
    select q.id, q.text, q.options, q.correct, q.image_id, q.doc_id, d.name as doc_name, d.mime as doc_mime,
           (select key from media i where i.id = q.image_id) as image_key, d.key as doc_key
    from questions q left join media d on d.id = q.doc_id
    where q.test_id = ${testId} and q.roll is null order by q.id`;
  const [{ personal }] = await sql<{ personal: number }[]>`
    select count(*)::int as personal from questions where test_id = ${testId} and roll is not null`;
  return json({ questions: rows, personal });
}

/** Body: one question, or { questions: [...] } for bulk import. */
async function handlePOST(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const b = (await req.json().catch(() => ({}))) as { questions?: unknown[] };
  const raw = Array.isArray(b.questions) ? b.questions : [b];
  const valid: QuestionInput[] = [];
  for (let i = 0; i < raw.length; i++) {
    const v = validateQuestion(raw[i]);
    if (typeof v === "string") return fail(raw.length > 1 ? `Row ${i + 1}: ${v}` : v);
    valid.push(v);
  }
  await sql.begin(async (tx) => {
    for (const q of valid) {
      await tx`insert into questions (test_id, text, options, correct, image_id, doc_id)
               values (${t.id}, ${q.text}, ${tx.json(q.options)}, ${q.correct}, ${q.image_id ?? null}, ${q.doc_id ?? null})`;
    }
  });
  return json({ ok: true, count: valid.length });
}

async function handleDELETE(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  // Shared pool only — per-student case MCQs stay until packs are re-unlocked.
  await sql`delete from questions where test_id = ${toId((await params).id)} and roll is null`;
  await pruneMedia(sql);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: false });
export const DELETE = route(handleDELETE, { repeatable: true });
