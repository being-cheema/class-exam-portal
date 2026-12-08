import { db } from "@/lib/db";
import { closeExpired, finalize } from "@/lib/exam";
import { fail, guardAdmin, json } from "@/lib/http";
import { getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

/** Every student in any course the test is shared with (with that course), and their attempt (if any). */
async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  await closeExpired(sql, { testId: t.id });
  const rows = await sql`
    with roster as (
      select e.roll, array_agg(c.name order by (c.id = ${t.course_id}) desc, c.name) as courses
      from enrolments e join test_courses tc on tc.course_id = e.course_id join courses c on c.id = e.course_id
      where tc.test_id = ${t.id}
      group by e.roll)
    select s.roll, s.name, r.courses[1] as course, r.courses, a.status, a.score, a.total, a.reason, a.started_at, a.submitted_at, a.deadline,
           a.ip, a.resume_allowed, jsonb_array_length(coalesce(a.violations, '[]'::jsonb))::int as violations,
           (select count(*) from jsonb_object_keys(coalesce(a.answers, '{}'::jsonb)))::int as answered,
           jsonb_array_length(coalesce(a.items, '[]'::jsonb))::int as questions
    from roster r join students s on s.roll = r.roll
    left join attempts a on a.roll = s.roll and a.test_id = ${t.id}
    order by r.courses[1], s.roll`;
  return json(rows);
}

/** Body: { roll, action: "resume" | "reset" | "submit" } */
async function handlePOST(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const testId = toId((await params).id);
  const { roll, action } = (await req.json().catch(() => ({}))) as { roll?: string; action?: string };
  if (!roll) return fail("Missing roll number.");
  const sql = await db();
  if (action === "reset") {
    await sql`delete from attempts where test_id = ${testId} and roll = ${roll}`;
  } else if (action === "resume") {
    // Re-opens a submitted attempt too (e.g. accidental exit); the original deadline still applies.
    // Clear the old score so the live Results table does not keep showing a finished mark while they rewrite.
    const res = await sql`update attempts set resume_allowed = true, status = 'in_progress', submitted_at = null,
                            score = null, total = null, reason = null
                          where test_id = ${testId} and roll = ${roll} and deadline > now()`;
    if (res.count === 0) return fail("Cannot allow re-entry: no attempt, or its time is already over.");
  } else if (action === "submit") {
    const [a] = await sql<{ answers: Record<string, number> }[]>`select answers from attempts where test_id = ${testId} and roll = ${roll}`;
    if (a) await finalize(sql, testId, roll, a.answers, "Submitted by invigilator");
  } else return fail("Unknown action.");
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: true });
