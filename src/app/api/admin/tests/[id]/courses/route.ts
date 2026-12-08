import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { dropOrphanAttempts, getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Body: { courseIds: number[] } — the full set of courses this test is shared with.
 * Students of every listed course see the test. Taking a course off removes the results of students
 * who are in none of the remaining courses. If the home course is taken off, the first remaining one becomes home.
 */
async function handlePUT(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const b = (await req.json().catch(() => ({}))) as { courseIds?: unknown[] };
  const ids = [...new Set((Array.isArray(b.courseIds) ? b.courseIds : []).map(toId).filter((n) => !Number.isNaN(n)))];
  if (!ids.length) return fail("A test needs at least one course.");
  const found = await sql<{ id: number }[]>`select id from courses where id = any(${ids})`;
  if (found.length !== ids.length) return fail("One of those courses no longer exists. Reload and try again.", 404);
  await sql.begin(async (tx) => {
    await tx`delete from test_courses where test_id = ${t.id} and course_id <> all(${ids})`;
    await tx`insert into test_courses ${tx(ids.map((course_id) => ({ test_id: t.id, course_id })), "test_id", "course_id")} on conflict do nothing`;
    if (!ids.includes(t.course_id)) await tx`update tests set course_id = ${ids[0]} where id = ${t.id}`;
    await dropOrphanAttempts(tx);
  });
  return json({ ok: true, courseIds: ids });
}

export const PUT = route(handlePUT, { repeatable: true });
