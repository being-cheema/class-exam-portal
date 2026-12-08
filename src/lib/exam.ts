import crypto from "node:crypto";
import type { Sql } from "./db";

export type Item = { q: number; o: number[] }; // question id, display order -> original option index
export type Answers = Record<string, number>; // question id -> displayed option index

export function shuffle<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cleanAnswers(raw: unknown, items: Item[]): Answers {
  const out: Answers = {};
  if (!raw || typeof raw !== "object") return out;
  const byId = new Map(items.map((it) => [String(it.q), it]));
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const it = byId.get(k);
    if (it && Number.isInteger(v) && (v as number) >= 0 && (v as number) < it.o.length) out[k] = v as number;
  }
  return out;
}

export type AttemptRow = {
  test_id: number;
  roll: string;
  token: string;
  items: Item[];
  answers: Answers;
  seq: number;
  status: string;
  deadline: Date;
  violations: unknown[];
  closure_answer?: string;
};

/** Normalize closure tokens for compare (trim; case-insensitive). */
export function tokensMatch(expected: string, given: string): boolean {
  const a = String(expected || "").trim();
  const b = String(given || "").trim();
  if (!a) return false;
  return a.toLowerCase() === b.toLowerCase();
}

/** Grades and closes an in-progress attempt. Returns false when it was already closed. */
export async function finalize(
  sql: Sql,
  testId: number,
  roll: string,
  answers: Answers,
  reason: string,
  extraViolation?: unknown,
  closureAnswer?: string,
): Promise<boolean> {
  const rows = await sql<{ items: Item[]; closure_answer: string }[]>`
    select items, closure_answer from attempts where test_id = ${testId} and roll = ${roll} and status = 'in_progress'`;
  if (!rows[0]) return false;
  const items = rows[0].items;
  const ids = items.map((i) => i.q);
  const qs = await sql<{ id: number; correct: number }[]>`select id, correct from questions where id = any(${ids})`;
  const correct = new Map(qs.map((q) => [q.id, q.correct]));
  let score = 0;
  for (const it of items) {
    const shown = answers[String(it.q)];
    if (shown !== undefined && it.o[shown] === correct.get(it.q)) score++;
  }
  const [pack] = await sql<{ closure_token: string }[]>`
    select closure_token from student_packs where test_id = ${testId} and roll = ${roll}`;
  const expected = pack?.closure_token || "";
  const typed = closureAnswer !== undefined ? String(closureAnswer) : rows[0].closure_answer || "";
  const tokenOk = !!expected && tokensMatch(expected, typed);
  if (tokenOk) score++;
  const total = items.length + (expected ? 1 : 0);
  const viol = sql.json((extraViolation ? [extraViolation] : []));
  const res = await sql`
    update attempts set status = 'submitted', answers = ${sql.json(answers)}, closure_answer = ${typed.trim()},
      score = ${score}, total = ${total},
      reason = ${reason}, submitted_at = now(), violations = violations || ${viol}
    where test_id = ${testId} and roll = ${roll} and status = 'in_progress'`;
  return res.count > 0;
}

/** Closes every attempt whose time has run out (plus a grace window), grading the saved answers. */
export async function closeExpired(sql: Sql, filter?: { testId?: number; roll?: string }): Promise<void> {
  const rows = await sql<{ test_id: number; roll: string; answers: Answers }[]>`
    select test_id, roll, answers from attempts
    where status = 'in_progress' and deadline < now() - interval '60 seconds'
      ${filter?.testId ? sql`and test_id = ${filter.testId}` : sql``}
      ${filter?.roll ? sql`and roll = ${filter.roll}` : sql``}`;
  for (const r of rows) await finalize(sql, r.test_id, r.roll, r.answers, "Time expired");
}
