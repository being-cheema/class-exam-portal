import { db, pruneMedia } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { deleteAllPacks } from "@/lib/packs";
import { getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const [c] = await sql<{ name: string; code: string }[]>`select name, code from courses where id = ${t.course_id}`;
  const [{ questions }] = await sql`select count(*)::int as questions from questions where test_id = ${t.id}`;
  const [{ packs }] = await sql`select count(*)::int as packs from student_packs where test_id = ${t.id}`;
  const [{ students }] = await sql`select count(distinct e.roll)::int as students from enrolments e
                                   join test_courses tc on tc.course_id = e.course_id where tc.test_id = ${t.id}`;
  const courses = await sql`select c.id, c.name, c.code, (c.id = ${t.course_id}) as home,
                              (select count(*)::int from enrolments e where e.course_id = c.id) as students
                            from test_courses tc join courses c on c.id = tc.course_id
                            where tc.test_id = ${t.id} order by (c.id = ${t.course_id}) desc, c.name`;
  return json({ ...t, course: c?.name ?? "", code: c?.code ?? "", questions, packs, students, courses });
}

const clamp = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

/** Any subset of: title, count, duration_min, open, max_violations, instructions. */
async function handlePUT(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const next = {
    title: b.title !== undefined ? String(b.title).trim().slice(0, 200) || t.title : t.title,
    count: b.count !== undefined ? clamp(b.count, 1, 1000, t.count) : t.count,
    duration_min: b.duration_min !== undefined ? clamp(b.duration_min, 1, 600, t.duration_min) : t.duration_min,
    open: b.open !== undefined ? Boolean(b.open) : t.open,
    max_violations: b.max_violations !== undefined ? clamp(b.max_violations, 0, 10, t.max_violations) : t.max_violations,
    instructions: b.instructions !== undefined ? String(b.instructions).slice(0, 5000) : t.instructions,
  };
  if (next.open && !t.open) {
    const [{ n }] = await sql`select count(*)::int as n from questions where test_id = ${t.id}`;
    const [{ packs }] = await sql`select count(*)::int as packs from student_packs where test_id = ${t.id}`;
    if (!n && !packs) return fail("Add MCQ questions, or upload student material packs (Materials tab), before opening the test.");
  }
  await sql`update tests set ${sql(next, "title", "count", "duration_min", "open", "max_violations", "instructions")} where id = ${t.id}`;
  return json({ ...t, ...next });
}

async function handleDELETE(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const id = toId((await params).id);
  await deleteAllPacks(sql, id);
  await sql`delete from tests where id = ${id}`;
  await pruneMedia(sql);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const PUT = route(handlePUT, { repeatable: true });
export const DELETE = route(handleDELETE, { repeatable: true });
