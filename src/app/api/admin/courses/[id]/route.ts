import { db, pruneMedia } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { dropOrphanAttempts, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = toId((await params).id);
  const sql = await db();
  const [course] = await sql`select id, name, code from courses where id = ${id}`;
  if (!course) return fail("Course not found.", 404);
  // Tests made here and tests shared into this course from another one.
  const tests = await sql`
    select t.id, t.title, t.count, t.duration_min, t.open, (t.course_id = ${id}) as home,
      h.name as home_course,
      (select count(*)::int from test_courses o where o.test_id = t.id) - 1 as shared_with,
      (select count(*)::int from questions q where q.test_id = t.id) as questions,
      (select count(*)::int from attempts a where a.test_id = t.id and a.status = 'in_progress') as writing,
      (select count(*)::int from attempts a where a.test_id = t.id and a.status = 'submitted') as submitted
    from test_courses tc join tests t on t.id = tc.test_id join courses h on h.id = t.course_id
    where tc.course_id = ${id} order by t.created_at`;
  const [{ students }] = await sql`select count(*)::int as students from enrolments where course_id = ${id}`;
  return json({ ...course, students, tests });
}

async function handlePUT(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = toId((await params).id);
  const b = (await req.json().catch(() => ({}))) as { name?: string; code?: string };
  const name = String(b.name ?? "").trim().slice(0, 200);
  if (!name) return fail("Give the course a name.");
  const sql = await db();
  const res = await sql`update courses set name = ${name}, code = ${String(b.code ?? "").trim().slice(0, 40)} where id = ${id}`;
  if (res.count === 0) return fail("Course not found.", 404);
  return json({ ok: true });
}

/** Deletes the course with its tests, questions, enrolments and results. Students stay for other courses. */
async function handleDELETE(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = toId((await params).id);
  const sql = await db();
  await sql.begin(async (tx) => {
    // A test made here but shared with other courses lives on: another of its courses becomes its home.
    await tx`update tests t set course_id = (select min(o.course_id) from test_courses o where o.test_id = t.id and o.course_id <> ${id})
             where t.course_id = ${id} and exists (select 1 from test_courses o where o.test_id = t.id and o.course_id <> ${id})`;
    await tx`delete from courses where id = ${id}`; // takes its unshared tests, links and enrolments with it
    await dropOrphanAttempts(tx);
    await tx`delete from students s where not exists (select 1 from enrolments e where e.roll = s.roll)`;
  });
  await pruneMedia(sql);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const PUT = route(handlePUT, { repeatable: true });
export const DELETE = route(handleDELETE, { repeatable: true });
