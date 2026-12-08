/**
 * Sealed exam bank (kind exam-bank/1, or a roster with an `exam` block):
 * loads class lists, creates one shared test for every course, imports the MCQ pool.
 */
import type { Sql } from "./db";
import { parseQuestionsJson } from "./csv";

export type ExamBankQuestion = { text: string; options: string[]; correct: number };

export type ExamBankSpec = {
  title: string;
  count?: number;
  duration_min?: number;
  max_violations?: number;
  instructions?: string;
  questions: ExamBankQuestion[] | unknown[]; // raw JSON bank also ok
};

export type ExamBankPayload = {
  kind: "exam-bank/1";
  teacher: string;
  courses: { name: string; code?: string; students: { roll: string; name: string }[] }[];
  exam: ExamBankSpec;
};

function normalizeQuestions(raw: unknown[]): ExamBankQuestion[] {
  // Prefer the same parser students/teachers use for Import JSON.
  const { items, errors } = parseQuestionsJson(JSON.stringify(raw));
  if (errors.length) throw new Error(errors[0]);
  if (!items.length) throw new Error("Exam bank has no questions.");
  return items;
}

/** Enrol courses/students, create/update the shared test, replace its shared question pool. */
export async function installExamBank(
  sql: Sql,
  data: {
    teacher: string;
    courses: { name: string; code?: string; students: { roll: string; name: string }[] }[];
    exam: ExamBankSpec;
  },
) {
  const questions = normalizeQuestions(data.exam.questions as unknown[]);
  const courseIds: number[] = [];
  const loaded: { name: string; students: number }[] = [];

  for (const c of data.courses) {
    const existing = await sql<{ id: number }[]>`select id from courses where name = ${c.name} limit 1`;
    let id = existing[0]?.id;
    if (!id) {
      const [row] = await sql<{ id: number }[]>`
        insert into courses (name, code) values (${c.name}, ${c.code || ""}) returning id`;
      id = row.id;
    } else if (c.code) {
      await sql`update courses set code = ${c.code} where id = ${id}`;
    }
    courseIds.push(id);
    let n = 0;
    for (const s of c.students) {
      const roll = String(s.roll || "").trim();
      const name = String(s.name || "").trim();
      if (!roll || !name) continue;
      await sql`insert into students (roll, name) values (${roll}, ${name})
                on conflict (roll) do update set name = excluded.name`;
      await sql`insert into enrolments (course_id, roll) values (${id}, ${roll}) on conflict do nothing`;
      n++;
    }
    loaded.push({ name: c.name, students: n });
  }

  const title = data.exam.title || "Examination";
  const homeId = courseIds[0];
  if (!homeId) throw new Error("Exam bank has no courses.");

  const count = Math.max(1, Math.min(1000, Math.floor(Number(data.exam.count) || Math.min(50, questions.length))));
  const duration = Math.max(1, Math.min(600, Math.floor(Number(data.exam.duration_min) || 90)));
  const maxViolations = Math.max(0, Math.min(10, Math.floor(Number(data.exam.max_violations) || 0)));
  const instructions =
    data.exam.instructions ||
    "Answer on screen. Options are shuffled per student. No phone or notes.";

  let testId: number;
  const [found] = await sql<{ id: number }[]>`
    select id from tests where title = ${title} and course_id = ${homeId} limit 1`;
  if (found) {
    testId = found.id;
    await sql`update tests set count = ${count}, duration_min = ${duration}, max_violations = ${maxViolations},
              instructions = ${instructions} where id = ${testId}`;
  } else {
    const [t] = await sql<{ id: number }[]>`
      insert into tests (course_id, title, count, duration_min, open, max_violations, instructions)
      values (${homeId}, ${title}, ${count}, ${duration}, false, ${maxViolations}, ${instructions})
      returning id`;
    testId = t.id;
  }

  for (const cid of courseIds) {
    await sql`insert into test_courses (test_id, course_id) values (${testId}, ${cid}) on conflict do nothing`;
  }

  // Shared pool only — leave any unrelated personal (roll) questions alone.
  await sql`delete from questions where test_id = ${testId} and roll is null`;
  for (const q of questions) {
    await sql`insert into questions (test_id, text, options, correct)
              values (${testId}, ${q.text}, ${sql.json(q.options)}, ${q.correct})`;
  }

  return {
    teacher: data.teacher,
    title,
    testId,
    questions: questions.length,
    count,
    courses: loaded,
  };
}
