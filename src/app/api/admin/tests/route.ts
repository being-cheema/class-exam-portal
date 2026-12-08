import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { toId } from "@/lib/tests";
import { route } from "@/lib/retry";

/** Body: { courseId, title } */
async function handlePOST(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { courseId?: number; title?: string };
  const title = String(b.title ?? "").trim().slice(0, 200);
  if (!title) return fail("Give the test a name.");
  const sql = await db();
  const [c] = await sql`select id from courses where id = ${toId(b.courseId)}`;
  if (!c) return fail("Course not found.", 404);
  const id = await sql.begin(async (tx) => {
    const [t] = await tx<{ id: number }[]>`insert into tests (course_id, title) values (${c.id}, ${title}) returning id`;
    await tx`insert into test_courses (test_id, course_id) values (${t.id}, ${c.id})`;
    return t.id;
  });
  return json({ id });
}

export const POST = route(handlePOST, { repeatable: false });
