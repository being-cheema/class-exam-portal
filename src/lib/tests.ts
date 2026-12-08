import type { Sql } from "./db";

export type Test = {
  id: number;
  course_id: number; // home course
  title: string;
  count: number;
  duration_min: number;
  open: boolean;
  max_violations: number;
  instructions: string;
};

export async function getTest(sql: Sql, id: number): Promise<Test | null> {
  if (!Number.isInteger(id)) return null;
  const [t] = await sql<Test[]>`select id, course_id, title, count, duration_min, open, max_violations, instructions from tests where id = ${id}`;
  return t ?? null;
}

/** Is this student enrolled in any course the test is shared with? */
export async function canTake(sql: Sql, testId: number, roll: string): Promise<boolean> {
  const [ok] = await sql`select 1 from enrolments e join test_courses tc on tc.course_id = e.course_id
                         where tc.test_id = ${testId} and e.roll = ${roll} limit 1`;
  return !!ok;
}

/** Deletes results of students who are no longer in any course a test is shared with. */
export async function dropOrphanAttempts(sql: Sql) {
  await sql`delete from attempts a where not exists (
              select 1 from enrolments e join test_courses tc on tc.course_id = e.course_id
              where tc.test_id = a.test_id and e.roll = a.roll)`;
}

export const toId = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : NaN;
};
