import { db } from "@/lib/db";
import { fail, json } from "@/lib/http";
import { cleanAnswers } from "@/lib/exam";
import { currentAttempt } from "@/lib/studentAttempt";
import { route } from "@/lib/retry";

async function handlePOST(req: Request) {
  const a = await currentAttempt();
  if (!a) return fail("Session expired.", 401);
  if (a.status !== "in_progress") return fail("Already submitted.", 409);
  if (Date.now() > new Date(a.deadline).getTime() + 30_000) return fail("Time is over.", 409);
  const body = (await req.json().catch(() => ({}))) as {
    answers?: unknown;
    seq?: number;
    violation?: string;
    closureAnswer?: string;
  };
  const seq = Number(body.seq);
  if (!Number.isInteger(seq)) return fail("Bad request.");
  const answers = cleanAnswers(body.answers, a.items);
  const sql = await db();
  const closure = body.closureAnswer !== undefined ? String(body.closureAnswer).slice(0, 120) : undefined;
  // Only newer saves win; out-of-order requests are ignored.
  if (closure !== undefined) {
    await sql`update attempts set answers = ${sql.json(answers)}, seq = ${seq}, closure_answer = ${closure}
              where test_id = ${a.test_id} and roll = ${a.roll} and token = ${a.token} and status = 'in_progress' and seq < ${seq}`;
  } else {
    await sql`update attempts set answers = ${sql.json(answers)}, seq = ${seq}
              where test_id = ${a.test_id} and roll = ${a.roll} and token = ${a.token} and status = 'in_progress' and seq < ${seq}`;
  }
  if (body.violation) {
    const v = { at: new Date().toISOString(), kind: String(body.violation).slice(0, 80), warned: true };
    await sql`update attempts set violations = violations || ${sql.json([v])} where test_id = ${a.test_id} and roll = ${a.roll}`;
  }
  return json({ ok: true });
}

export const POST = route(handlePOST, { repeatable: true });
