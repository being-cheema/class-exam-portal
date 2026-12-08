import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { route } from "@/lib/retry";

async function handleGET() {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const rows = await sql`
    select c.id, c.name, c.code,
      (select count(*)::int from enrolments e where e.course_id = c.id) as students,
      (select count(*)::int from test_courses tc where tc.course_id = c.id) as tests,
      (select count(*)::int from test_courses tc join tests t on t.id = tc.test_id where tc.course_id = c.id and t.open) as open_tests
    from courses c order by c.name`;
  return json(rows);
}

async function handlePOST(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { name?: string; code?: string };
  const name = String(b.name ?? "").trim().slice(0, 200);
  const code = String(b.code ?? "").trim().slice(0, 40);
  if (!name) return fail("Give the course a name.");
  const sql = await db();
  const [c] = await sql<{ id: number }[]>`insert into courses (name, code) values (${name}, ${code}) returning id`;
  return json({ id: c.id });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: false });
