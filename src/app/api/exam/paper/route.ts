import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { fail, json } from "@/lib/http";
import { currentAttempt } from "@/lib/studentAttempt";
import { route } from "@/lib/retry";

type Q = { id: number; text: string; options: string[]; image_key: string | null; doc_key: string | null; doc_name: string | null; doc_mime: string | null };

const fileUrl = (key: string) => `/api/file/${key}`;

async function handleGET(req: Request) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return fail(OFF_CAMPUS, 403);
  const a = await currentAttempt();
  if (!a) return fail("Session not found. Enter your roll number again.", 401);
  if (a.status !== "in_progress") return fail("This test has been submitted.", 409);
  const sql = await db();
  const ids = a.items.map((i) => i.q);
  const rows = await sql<Q[]>`
    select q.id, q.text, q.options, i.key as image_key, m.key as doc_key, m.name as doc_name, m.mime as doc_mime
    from questions q left join media m on m.id = q.doc_id left join media i on i.id = q.image_id
    where q.id = any(${ids})`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const [info] = await sql<{ name: string; title: string; course: string; max_violations: number }[]>`
    select s.name, t.title, t.max_violations,
      (select c.name from enrolments e join test_courses tc on tc.course_id = e.course_id join courses c on c.id = e.course_id
       where e.roll = s.roll and tc.test_id = t.id order by (c.id = t.course_id) desc, c.name limit 1) as course
    from students s, tests t
    where s.roll = ${a.roll} and t.id = ${a.test_id}`;
  const questions = a.items
    .filter((it) => byId.has(it.q))
    .map((it) => {
      const q = byId.get(it.q)!;
      return {
        id: q.id,
        text: q.text,
        options: it.o.map((orig) => q.options[orig] ?? ""),
        image: q.image_key ? fileUrl(q.image_key) : null,
        doc: q.doc_key ? { url: fileUrl(q.doc_key), name: q.doc_name, mime: q.doc_mime } : null,
      };
    });
  const [pack] = await sql<{ closure_token: string }[]>`
    select closure_token from student_packs where test_id = ${a.test_id} and roll = ${a.roll}`;
  return json({
    title: info?.title ?? "",
    course: info?.course ?? "",
    roll: a.roll,
    name: info?.name ?? "",
    deadline: new Date(a.deadline).getTime(),
    now: Date.now(),
    answers: a.answers,
    seq: a.seq,
    maxViolations: info?.max_violations ?? 0,
    violations: a.violations.length,
    hasPack: !!pack,
    needsClosureToken: !!(pack?.closure_token),
    closureAnswer: a.closure_answer || "",
    questions,
  });
}

export const GET = route(handleGET, { repeatable: true });
