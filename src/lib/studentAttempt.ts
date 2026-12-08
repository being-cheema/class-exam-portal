import { studentSession } from "./auth";
import { db } from "./db";
import type { AttemptRow } from "./exam";

/** The caller's live attempt, only if their session token is the current one. */
export async function currentAttempt(): Promise<AttemptRow | null> {
  const s = await studentSession();
  if (!s) return null;
  const sql = await db();
  const [a] = await sql<AttemptRow[]>`select test_id, roll, token, items, answers, seq, status, deadline, violations, closure_answer
                                      from attempts where test_id = ${s.testId} and roll = ${s.roll} and token = ${s.token}`;
  return a ?? null;
}
