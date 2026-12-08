import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { fail, json } from "@/lib/http";
import { closeExpired } from "@/lib/exam";
import { route } from "@/lib/retry";

type Row = {
  id: number; title: string; course: string; code: string; count: number; pool: number; duration_min: number;
  open: boolean; max_violations: number; instructions: string; has_pack: boolean;
  status: string | null; resume_allowed: boolean | null; score: number | null; total: number | null;
  submitted_at: Date | null; reason: string | null;
};

/** A student's tests across every course they are enrolled in, with their scores. */
async function handlePOST(req: Request) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return fail(OFF_CAMPUS, 403);
  const { roll } = (await req.json().catch(() => ({}))) as { roll?: string };
  const r = String(roll ?? "").trim();
  if (!r) return fail("Enter your roll number.");
  const sql = await db();
  const [st] = await sql<{ roll: string; name: string }[]>`select roll, name from students where lower(roll) = lower(${r})`;
  if (!st) return fail("Roll number not found. Check it and try again, or ask the invigilator.", 404);
  await closeExpired(sql, { roll: st.roll });
  // A shared test appears once, under the student's own course (their home-course enrolment wins if they're in several).
  const rows = await sql<Row[]>`
    select * from (
      select distinct on (t.id) t.id, t.title, c.name as course, c.code, t.count, t.duration_min, t.open, t.max_violations, t.instructions,
             t.created_at,
             (select count(*)::int from questions q
              where q.test_id = t.id and (q.roll is null or q.roll = ${st.roll})) as pool,
             exists(select 1 from student_packs sp where sp.test_id = t.id and sp.roll = ${st.roll}) as has_pack,
             a.status, a.resume_allowed, a.score, a.total, a.submitted_at, a.reason
      from enrolments e
      join test_courses tc on tc.course_id = e.course_id
      join tests t on t.id = tc.test_id
      join courses c on c.id = e.course_id
      left join attempts a on a.test_id = t.id and a.roll = e.roll
      where e.roll = ${st.roll}
      order by t.id, (c.id = t.course_id) desc, c.name
    ) x order by course, created_at`;
  const tests = rows.map((t) => {
    let state: "new" | "resume" | "locked" | "submitted" = "new";
    if (t.status === "submitted") state = "submitted";
    else if (t.status) state = t.resume_allowed ? "resume" : "locked";
    const packOnly = t.pool === 0 && t.has_pack;
    return {
      id: t.id,
      title: t.title,
      course: t.course,
      code: t.code,
      count: packOnly ? 0 : Math.min(t.count, t.pool),
      durationMin: t.duration_min,
      open: t.open && (t.pool > 0 || t.has_pack),
      maxViolations: t.max_violations,
      instructions: t.instructions,
      hasPack: !!t.has_pack,
      packOnly,
      state,
      ...(state === "submitted" ? { score: t.score, total: t.total, submittedAt: t.submitted_at, reason: t.reason } : {}),
    };
  });
  return json({ roll: st.roll, name: st.name, tests });
}

export const POST = route(handlePOST, { repeatable: true });
