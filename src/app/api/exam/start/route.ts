import crypto from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { fail, json } from "@/lib/http";
import { randomToken, sign, STUDENT_COOKIE } from "@/lib/auth";
import { shuffle, type Item } from "@/lib/exam";
import { canTake, getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

/**
 * The page sends a random `startKey` made once per page load. The attempt's token is derived from it, so
 * pressing Start again from the same page (after a network error, or a retry) picks the same attempt back up,
 * while any other screen is still locked out.
 */
function tokenFor(startKey: unknown, testId: number, roll: string): string {
  const key = typeof startKey === "string" && startKey.length >= 16 && startKey.length <= 100 ? startKey : randomToken();
  return crypto.createHash("sha256").update(`${key}:${testId}:${roll}`).digest("base64url").slice(0, 32);
}

async function handlePOST(req: Request) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return fail(OFF_CAMPUS, 403);
  const body = (await req.json().catch(() => ({}))) as { roll?: string; testId?: number; startKey?: string };
  const sql = await db();
  const test = await getTest(sql, toId(body.testId));
  if (!test) return fail("Test not found.", 404);
  const [st] = await sql<{ roll: string }[]>`select roll from students where lower(roll) = lower(${String(body.roll ?? "").trim()})`;
  if (!st || !(await canTake(sql, test.id, st.roll))) return fail("You are not enrolled in a course this test is for.", 403);
  if (!test.open) return fail("This test has not been opened yet. Wait for the invigilator.", 409);

  const token = tokenFor(body.startKey, test.id, st.roll);
  const [existing] = await sql<{ status: string; resume_allowed: boolean; token: string }[]>`
    select status, resume_allowed, token from attempts where test_id = ${test.id} and roll = ${st.roll}`;

  if (existing) {
    if (existing.status === "submitted") return fail("You have already submitted this test.", 409);
    if (existing.token !== token) {
      if (!existing.resume_allowed) return fail("This test was already started on another screen and is locked. Ask the invigilator to allow re-entry.", 409);
      // Re-entry granted by the invigilator: same paper, same answers, same deadline.
      const res = await sql`update attempts set token = ${token}, resume_allowed = false, ip = ${gate.ip}
                            where test_id = ${test.id} and roll = ${st.roll} and status = 'in_progress' and resume_allowed`;
      if (res.count === 0) return fail("Could not resume. Ask the invigilator.", 409);
    }
    // Same token: this page already started it (a repeated request). Hand the session back.
  } else {
    // Prefer this student's personal paper (case MCQs). Options stay in A–D order — paths chain between questions.
    const personal = await sql<{ id: number; n: number }[]>`
      select id, jsonb_array_length(options)::int as n from questions
      where test_id = ${test.id} and roll = ${st.roll} order by id`;
    const pool = personal.length
      ? []
      : await sql<{ id: number; n: number }[]>`
          select id, jsonb_array_length(options)::int as n from questions
          where test_id = ${test.id} and roll is null`;
    const [pack] = await sql`select 1 from student_packs where test_id = ${test.id} and roll = ${st.roll}`;
    if (personal.length === 0 && pool.length === 0 && !pack) {
      return fail("No material pack was uploaded for your roll number yet. Ask the invigilator.", 409);
    }
    const items: Item[] = personal.length
      ? personal.map((q) => ({ q: q.id, o: [...Array(q.n).keys()] }))
      : shuffle(pool)
          .slice(0, Math.min(test.count, pool.length))
          .map((q) => ({ q: q.id, o: shuffle([...Array(q.n).keys()]) }));
    const deadline = new Date(Date.now() + test.duration_min * 60_000);
    await sql`insert into attempts (test_id, roll, token, items, status, deadline, ip)
              values (${test.id}, ${st.roll}, ${token}, ${sql.json(items)}, 'in_progress', ${deadline}, ${gate.ip})
              on conflict (test_id, roll) do nothing`;
    // Two requests can race; whoever's row is there now decides.
    const [now] = await sql<{ token: string }[]>`select token from attempts where test_id = ${test.id} and roll = ${st.roll}`;
    if (now?.token !== token) return fail("This test was already started on another screen and is locked. Ask the invigilator.", 409);
  }

  (await cookies()).set(STUDENT_COOKIE, sign({ roll: st.roll, testId: test.id, token }, 60 * 60 * 8), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "1", // the lab server runs on plain http://
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return json({ ok: true });
}

// Repeatable: a repeated request with the same start key resumes the same attempt.
export const POST = route(handlePOST, { repeatable: true });
