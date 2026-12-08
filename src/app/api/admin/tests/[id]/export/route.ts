import { db } from "@/lib/db";
import { closeExpired } from "@/lib/exam";
import { fail, guardAdmin } from "@/lib/http";
import { getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

async function handleGET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  await closeExpired(sql, { testId: t.id });
  const rows = await sql`
    with roster as (
      select distinct on (e.roll) e.roll, c.name as course
      from enrolments e join test_courses tc on tc.course_id = e.course_id join courses c on c.id = e.course_id
      where tc.test_id = ${t.id}
      order by e.roll, (c.id = ${t.course_id}) desc, c.name)
    select s.roll, s.name, r.course, coalesce(a.status, 'not started') as status, a.score, a.total, a.reason,
           jsonb_array_length(coalesce(a.violations, '[]'::jsonb)) as violations, a.started_at, a.submitted_at, a.ip
    from roster r join students s on s.roll = r.roll
    left join attempts a on a.roll = s.roll and a.test_id = ${t.id}
    order by r.course, s.roll`;
  const head = ["Roll", "Name", "Course", "Status", "Score", "Total", "Reason", "Violations", "Started", "Submitted", "IP"];
  const lines = [head.join(","), ...rows.map((r) => [r.roll, r.name, r.course, r.status, r.score, r.total, r.reason, r.violations, r.started_at, r.submitted_at, r.ip].map(cell).join(","))];
  const file = `${t.title}`.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-") || "results";
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}-results.csv"`, "Cache-Control": "no-store" },
  });
}

export const GET = route(handleGET, { repeatable: true });
