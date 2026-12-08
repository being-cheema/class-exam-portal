import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { dropOrphanAttempts, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

async function courseId(params: Ctx["params"]) {
  const sql = await db();
  const id = toId((await params).id);
  const [c] = await sql`select id from courses where id = ${id}`;
  return c ? id : null;
}

async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = await courseId(params);
  if (!id) return fail("Course not found.", 404);
  const sql = await db();
  const rows = await sql`
    select s.roll, s.name, (select count(*)::int from enrolments o where o.roll = s.roll) as courses
    from enrolments e join students s on s.roll = e.roll where e.course_id = ${id} order by s.roll`;
  return json(rows);
}

/**
 * Body: { students: [{roll, name}], replace?: boolean }. A roll number is one student across all courses,
 * so adding a roll that exists elsewhere enrols the same student (and updates the name).
 */
async function handlePOST(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = await courseId(params);
  if (!id) return fail("Course not found.", 404);
  const b = (await req.json().catch(() => ({}))) as { students?: { roll: string; name: string }[]; replace?: boolean };
  const list = (b.students ?? [])
    .map((s) => ({ roll: String(s.roll ?? "").trim().slice(0, 60), name: String(s.name ?? "").trim().slice(0, 200) }))
    .filter((s) => s.roll && s.name);
  if (!list.length) return fail("No valid rows. Each row needs a roll number and a name.");
  const seen = new Set<string>();
  const dupes = list.filter((s) => (seen.has(s.roll.toLowerCase()) ? true : (seen.add(s.roll.toLowerCase()), false)));
  if (dupes.length) return fail(`Duplicate roll numbers: ${dupes.map((d) => d.roll).slice(0, 10).join(", ")}`);
  const sql = await db();
  await sql.begin(async (tx) => {
    // Match existing students regardless of letter case, so "21cs01" and "21CS01" stay one person.
    const existing = await tx<{ roll: string }[]>`select roll from students where lower(roll) = any(${list.map((s) => s.roll.toLowerCase())})`;
    const canon = new Map(existing.map((e) => [e.roll.toLowerCase(), e.roll]));
    const rows = list.map((s) => ({ roll: canon.get(s.roll.toLowerCase()) ?? s.roll, name: s.name }));
    if (b.replace) await tx`delete from enrolments where course_id = ${id}`;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await tx`insert into students ${tx(chunk, "roll", "name")} on conflict (roll) do update set name = excluded.name`;
      await tx`insert into enrolments ${tx(chunk.map((r) => ({ course_id: id, roll: r.roll })), "course_id", "roll")} on conflict do nothing`;
    }
    if (b.replace) await dropOrphanAttempts(tx); // students left off the new list lose results only where nothing else enrols them
    await tx`delete from students s where not exists (select 1 from enrolments e where e.roll = s.roll)`;
  });
  return json({ ok: true, count: list.length });
}

/** Body: { roll } to remove one student from this course, or { all: true }. Their results in this course go too. */
async function handleDELETE(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const id = await courseId(params);
  if (!id) return fail("Course not found.", 404);
  const b = (await req.json().catch(() => ({}))) as { roll?: string; all?: boolean };
  const sql = await db();
  await sql.begin(async (tx) => {
    const rolls = b.all
      ? (await tx<{ roll: string }[]>`select roll from enrolments where course_id = ${id}`).map((r) => r.roll)
      : b.roll ? [b.roll] : [];
    if (!rolls.length) return;
    await tx`delete from enrolments where course_id = ${id} and roll = any(${rolls})`;
    // Results go only for tests the student can no longer take through any other course.
    await dropOrphanAttempts(tx);
    await tx`delete from students s where s.roll = any(${rolls}) and not exists (select 1 from enrolments e where e.roll = s.roll)`;
  });
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: true });
export const DELETE = route(handleDELETE, { repeatable: true });
