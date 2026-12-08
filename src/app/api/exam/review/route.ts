import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { fail, json } from "@/lib/http";
import type { Answers, Item } from "@/lib/exam";
import { tokensMatch } from "@/lib/exam";
import { route } from "@/lib/retry";

type Q = { id: number; text: string; options: string[]; correct: number };

/**
 * After submit: student enters roll again (or stays on the done screen with roll+testId)
 * and can see each question, what they picked, and the right answer.
 */
async function handlePOST(req: Request) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return fail(OFF_CAMPUS, 403);
  const body = (await req.json().catch(() => ({}))) as { roll?: string; testId?: number };
  const rollIn = String(body.roll ?? "").trim();
  const testId = Number(body.testId);
  if (!rollIn || !Number.isInteger(testId) || testId <= 0) return fail("Roll number and test are required.");

  const sql = await db();
  const [st] = await sql<{ roll: string; name: string }[]>`
    select roll, name from students where lower(roll) = lower(${rollIn})`;
  if (!st) return fail("Roll number not found.", 404);

  const [a] = await sql<{
    status: string;
    items: Item[];
    answers: Answers;
    score: number | null;
    total: number | null;
    reason: string | null;
    closure_answer: string;
  }[]>`
    select status, items, answers, score, total, reason, closure_answer
    from attempts where test_id = ${testId} and roll = ${st.roll}`;
  if (!a) return fail("No attempt found for this test.", 404);
  if (a.status !== "submitted") return fail("Review is available after you submit.", 409);

  const [pack] = await sql<{ closure_token: string }[]>`
    select closure_token from student_packs where test_id = ${testId} and roll = ${st.roll}`;
  const expectedToken = pack?.closure_token || "";
  const closure = expectedToken
    ? {
        expected: expectedToken,
        given: a.closure_answer || "",
        ok: tokensMatch(expectedToken, a.closure_answer || ""),
      }
    : null;

  const ids = a.items.map((i) => i.q);
  const rows = await sql<Q[]>`
    select id, text, options, correct from questions where id = any(${ids})`;
  const byId = new Map(rows.map((r) => [r.id, r]));

  const [info] = await sql<{ title: string; course: string }[]>`
    select t.title,
      (select c.name from enrolments e join test_courses tc on tc.course_id = e.course_id
         join courses c on c.id = e.course_id
       where e.roll = ${st.roll} and tc.test_id = t.id
       order by (c.id = t.course_id) desc, c.name limit 1) as course
    from tests t where t.id = ${testId}`;

  const questions = a.items
    .filter((it) => byId.has(it.q))
    .map((it) => {
      const q = byId.get(it.q)!;
      const options = it.o.map((orig) => q.options[orig] ?? "");
      const correctShown = it.o.indexOf(q.correct);
      const chosenRaw = a.answers[String(it.q)];
      const chosen = chosenRaw === undefined ? null : chosenRaw;
      const ok = chosen !== null && it.o[chosen] === q.correct;
      return {
        id: q.id,
        text: q.text,
        options,
        chosen,
        correct: correctShown,
        ok,
      };
    });

  return json({
    roll: st.roll,
    name: st.name,
    title: info?.title ?? "",
    course: info?.course ?? "",
    score: a.score,
    total: a.total ?? questions.length,
    reason: a.reason,
    questions,
    closure,
  });
}

export const POST = route(handlePOST, { repeatable: true });
