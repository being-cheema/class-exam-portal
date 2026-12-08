import { db } from "@/lib/db";
import { examGate, OFF_CAMPUS } from "@/lib/gate";
import { fail, json } from "@/lib/http";
import { buildTree } from "@/lib/packs";
import { currentAttempt } from "@/lib/studentAttempt";
import { route } from "@/lib/retry";

/** The signed-in student's material pack for the live attempt (folder tree). Empty when none was uploaded. */
async function handleGET(req: Request) {
  const gate = await examGate(req.headers);
  if (!gate.ok) return fail(OFF_CAMPUS, 403);
  const a = await currentAttempt();
  if (!a) return fail("Session expired.", 401);
  if (a.status !== "in_progress") return fail("This test has been submitted.", 409);
  const sql = await db();
  const [pack] = await sql<{ zip_name: string; file_count: number }[]>`
    select zip_name, file_count from student_packs where test_id = ${a.test_id} and roll = ${a.roll}`;
  if (!pack) return json({ hasPack: false, zipName: null, tree: [], files: 0 });
  const files = await sql<{ path: string; name: string; mime: string; size: number; key: string }[]>`
    select path, name, mime, size, key from student_pack_files
    where test_id = ${a.test_id} and roll = ${a.roll} order by path`;
  return json({
    hasPack: true,
    zipName: pack.zip_name,
    files: pack.file_count,
    tree: buildTree(files),
  });
}

export const GET = route(handleGET, { repeatable: true });
