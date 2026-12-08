import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { fail, json } from "@/lib/http";
import { cleanAnswers, finalize } from "@/lib/exam";
import { currentAttempt } from "@/lib/studentAttempt";
import { STUDENT_COOKIE } from "@/lib/auth";
import { route } from "@/lib/retry";

const NOT_VIOLATIONS = new Set(["Submitted by student", "Time is up"]);

// Accepts JSON from fetch() and text/plain from navigator.sendBeacon().
async function handlePOST(req: Request) {
  const a = await currentAttempt();
  if (!a) return fail("Session expired.", 401);
  let body: { answers?: unknown; reason?: string; closureAnswer?: string } = {};
  try { body = JSON.parse((await req.text()) || "{}"); } catch { /* treat as empty */ }
  const sql = await db();
  const late = Date.now() > new Date(a.deadline).getTime() + 30_000;
  // After the deadline only answers already saved in time count.
  const answers = late ? a.answers : { ...a.answers, ...cleanAnswers(body.answers, a.items) };
  const closure = late
    ? a.closure_answer
    : body.closureAnswer !== undefined
      ? String(body.closureAnswer).slice(0, 120)
      : a.closure_answer;
  const reason = String(body.reason || "Submitted by student").slice(0, 120);
  const violation = !NOT_VIOLATIONS.has(reason) ? { at: new Date().toISOString(), kind: reason, warned: false } : undefined;
  if (a.status === "in_progress") {
    await finalize(sql, a.test_id, a.roll, answers, late ? "Time expired" : reason, violation, closure);
  }
  const [r] = await sql<{ score: number; total: number; reason: string }[]>`
    select score, total, reason from attempts where test_id = ${a.test_id} and roll = ${a.roll}`;
  (await cookies()).delete(STUDENT_COOKIE);
  return json({ ok: true, reason: r?.reason, score: r?.score, total: r?.total });
}

export const POST = route(handlePOST, { repeatable: true });
