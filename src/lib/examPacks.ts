import { unzipSync } from "fflate";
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
};

/** Ensures courses/students exist, creates the shared exam test, and loads every student's case pack. */
export async function installExamPacks(sql: Sql, data: ExamPacksPayload) {
  if (data.kind !== "exam-packs/1") throw new Error("Not an exam-packs file");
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
        ${"Open Your files. Start from the Case folder / 001.txt (or the path in the brief). Enter answers A–D in the portal as instructed. No terminal."})
      returning id`;
    testId = t.id;
  }
  for (const cid of courseIds) {
    await sql`insert into test_courses (test_id, course_id) values (${testId}, ${cid}) on conflict do nothing`;
  }

  let loaded = 0;
  for (const sec of data.sections) {
    for (const s of sec.students) {
      const key = `packs/${s.roll}.zip`;
      const bytes = archive[key];
      if (!bytes) throw new Error(`Missing pack in archive for ${s.roll}`);
      const files = extractZip(bytes);
      await savePack(sql, testId!, s.roll, `${s.caseId}.zip`, files);
      loaded++;
    }
  }

  return { testId: testId!, teacher: data.teacher, title, courses: data.sections.map((s) => s.name), packs: loaded };
}
