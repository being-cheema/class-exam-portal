import { unzipSync } from "fflate";
import {
  findBriefPath,
  gradeCaseQuestions,
  loadAnswerKey,
  parseCaseBrief,
} from "./caseQuestions";
import type { Sql } from "./db";
import { extractZip, savePack } from "./packs";

export type ExamPacksPayload = {
  kind: "exam-packs/1";
  teacher: string;
  examTitle: string;
  sections: {
    id: string;
    name: string;
    code: string;
    students: { roll: string; reg: string; name: string; caseId: string; zipName: string }[];
  }[];
  archive: string; // base64 zip: manifest.json + packs/<roll>.zip
  /** Optional: caseId → { answers: ["B",…], token?, section? }. Else roster/srijanee-cyber-answers.csv. */
  answers?: Record<string, unknown>;
};

/** Ensures courses/students exist, creates the shared exam test, and loads every student's case pack + MCQs. */
export async function installExamPacks(sql: Sql, data: ExamPacksPayload) {
  if (data.kind !== "exam-packs/1") throw new Error("Not an exam-packs file");
  const answerKey = loadAnswerKey(data.answers);
  const archive = unzipSync(Buffer.from(data.archive, "base64"));
  const courseIds: number[] = [];

  for (const sec of data.sections) {
    const existing = await sql<{ id: number }[]>`select id from courses where name = ${sec.name} limit 1`;
    let id = existing[0]?.id;
    if (!id) {
      const [row] = await sql<{ id: number }[]>`insert into courses (name, code) values (${sec.name}, ${sec.code || ""}) returning id`;
      id = row.id;
    } else {
      await sql`update courses set code = ${sec.code || ""} where id = ${id}`;
    }
    courseIds.push(id);
    for (const s of sec.students) {
      await sql`insert into students (roll, name) values (${s.roll}, ${s.name})
                on conflict (roll) do update set name = excluded.name`;
      await sql`insert into enrolments (course_id, roll) values (${id}, ${s.roll}) on conflict do nothing`;
    }
  }

  const title = data.examTitle || "End Sem Lab Exam + CIA 2";
  const homeId = courseIds[0];
  let testId: number | undefined;
  const [found] = await sql<{ id: number }[]>`select id from tests where title = ${title} and course_id = ${homeId} limit 1`;
  if (found) testId = found.id;
  else {
    const [t] = await sql<{ id: number }[]>`
      insert into tests (course_id, title, count, duration_min, open, max_violations, instructions)
      values (${homeId}, ${title}, 30, 120, false, 0,
        ${"Open Your files on the right. Start from the Case brief. Follow evidence paths in each option. Enter A–D in the portal, then type the closure token from the final record. No terminal."})
      returning id`;
    testId = t.id;
  }
  // Always 30 personal MCQs for this exam; keep packs + questions in sync on re-unlock.
  await sql`update tests set count = 30, duration_min = 120,
    instructions = ${"Open Your files on the right. Start from the Case brief. Follow evidence paths in each option. Enter A–D in the portal, then type the closure token from the final record. No terminal."}
    where id = ${testId}`;
  for (const cid of courseIds) {
    await sql`insert into test_courses (test_id, course_id) values (${testId}, ${cid}) on conflict do nothing`;
  }

  // Re-install replaces packs and personal questions; wipe in-progress attempts for a clean paper.
  await sql`delete from attempts where test_id = ${testId}`;
  await sql`delete from questions where test_id = ${testId} and roll is not null`;

  let loaded = 0;
  let questions = 0;
  for (const sec of data.sections) {
    for (const s of sec.students) {
      const key = `packs/${s.roll}.zip`;
      const bytes = archive[key];
      if (!bytes) throw new Error(`Missing pack in archive for ${s.roll}`);
      const files = extractZip(bytes);
      const caseKey = String(s.caseId).replace(/^Case-/i, "").padStart(3, "0");
      const token = answerKey.get(caseKey)?.token || "";
      await savePack(sql, testId!, s.roll, `${s.caseId}.zip`, files, token);

      const briefPath = findBriefPath(
        files.map((f) => f.path),
        s.caseId,
      );
      if (!briefPath) throw new Error(`No case brief in pack for ${s.roll} (case ${s.caseId})`);
      const brief = files.find((f) => f.path === briefPath)!;
      const parsed = parseCaseBrief(Buffer.from(brief.data).toString("utf8"));
      const graded = gradeCaseQuestions(s.caseId, parsed, answerKey);
      for (const q of graded) {
        const text = `Q${String(q.num).padStart(2, "0")}. ${q.text}`;
        await sql`insert into questions (test_id, roll, text, options, correct)
                  values (${testId}, ${s.roll}, ${text}, ${sql.json(q.options)}, ${q.correct})`;
        questions++;
      }
      loaded++;
    }
  }

  return {
    testId: testId!,
    teacher: data.teacher,
    title,
    courses: data.sections.map((s) => s.name),
    packs: loaded,
    questions,
  };
}
