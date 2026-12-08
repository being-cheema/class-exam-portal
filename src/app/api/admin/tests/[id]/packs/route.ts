import { unzipSync } from "fflate";
import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import {
  deleteAllPacks,
  deletePack,
  extractZip,
  MAX_ZIP_BYTES,
  rollFromFilename,
  savePack,
} from "@/lib/packs";
import { canTake, getTest, toId } from "@/lib/tests";
import { route } from "@/lib/retry";

type Ctx = { params: Promise<{ id: string }> };

/** If the upload is a zip of per-student zips (ROLL.zip inside), expand it into separate uploads. */
function expandMaybeBundle(name: string, buf: Uint8Array): { name: string; data: Uint8Array }[] {
  if (!name.toLowerCase().endsWith(".zip")) return [{ name, data: buf }];
  try {
    const entries = unzipSync(buf, { filter: (f) => !f.name.endsWith("/") && f.name.toLowerCase().endsWith(".zip") });
    const inner = Object.entries(entries).map(([n, data]) => ({ name: n.split("/").pop() || n, data }));
    // Only treat as a bundle when there are 2+ inner student zips (a single nested zip is ambiguous).
    if (inner.length >= 2) return inner;
  } catch {
    /* plain student zip */
  }
  return [{ name, data: buf }];
}

/** Roster + who already has a pack for this test. */
async function handleGET(_req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const rows = await sql<{ roll: string; name: string; zip_name: string | null; file_count: number | null; total_bytes: number | null; uploaded_at: Date | null }[]>`
    with roster as (
      select distinct e.roll from enrolments e
      join test_courses tc on tc.course_id = e.course_id where tc.test_id = ${t.id})
    select s.roll, s.name, p.zip_name, p.file_count, p.total_bytes, p.uploaded_at
    from roster r join students s on s.roll = r.roll
    left join student_packs p on p.test_id = ${t.id} and p.roll = s.roll
    order by s.roll`;
  const packed = rows.filter((r) => r.zip_name).length;
  return json({ students: rows, packed, total: rows.length });
}

/**
 * Upload one or many student zips.
 * Form fields: `file` (repeated), optional `roll` when uploading a single zip for a known student.
 * Filename should contain the roll (e.g. 21CS1042.zip) when roll is not sent.
 */
async function handlePOST(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);

  const form = await req.formData().catch(() => null);
  if (!form) return fail("No upload received.");
  const explicitRoll = String(form.get("roll") || "").trim();
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) return fail("Choose at least one .zip file.");

  const rosterRows = await sql<{ roll: string }[]>`
    select distinct e.roll from enrolments e join test_courses tc on tc.course_id = e.course_id where tc.test_id = ${t.id}`;
  const roster = rosterRows.map((r) => r.roll);

  const results: { roll: string; fileCount: number; zipName: string }[] = [];
  const errors: string[] = [];

  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      errors.push(`${file.name}: only .zip files are accepted.`);
      continue;
    }
    if (file.size > MAX_ZIP_BYTES * 3) {
      errors.push(`${file.name}: larger than ${(MAX_ZIP_BYTES * 3) / (1024 * 1024)} MB.`);
      continue;
    }
    let parts: { name: string; data: Uint8Array }[];
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      // A single file with an explicit roll is always that student's pack (not a bundle).
      parts = files.length === 1 && explicitRoll ? [{ name: file.name, data: buf }] : expandMaybeBundle(file.name, buf);
    } catch (e) {
      errors.push(`${file.name}: ${(e as Error).message}`);
      continue;
    }
    for (const part of parts) {
      if (part.data.byteLength > MAX_ZIP_BYTES) {
        errors.push(`${part.name}: larger than ${MAX_ZIP_BYTES / (1024 * 1024)} MB.`);
        continue;
      }
      const roll = (parts.length === 1 && files.length === 1 && explicitRoll) || rollFromFilename(part.name, roster);
      if (!roll) {
        errors.push(`${part.name}: could not match a roll number. Rename it to ROLL.zip (e.g. 21CS1042.zip) or pick the student first.`);
        continue;
      }
      const [st] = await sql<{ roll: string }[]>`select roll from students where lower(roll) = lower(${roll})`;
      if (!st || !(await canTake(sql, t.id, st.roll))) {
        errors.push(`${part.name}: ${roll} is not enrolled in a course for this test.`);
        continue;
      }
      try {
        const extracted = extractZip(part.data);
        const saved = await savePack(sql, t.id, st.roll, part.name, extracted);
        results.push({ roll: st.roll, fileCount: saved.fileCount, zipName: part.name });
      } catch (e) {
        errors.push(`${part.name}: ${(e as Error).message}`);
      }
    }
  }

  if (!results.length) return fail(errors[0] || "Nothing was uploaded.", 400);
  return json({ ok: true, uploaded: results, errors });
}

/** Body: { roll } to delete one, or { all: true } to clear every pack on this test. */
async function handleDELETE(req: Request, { params }: Ctx) {
  const no = await guardAdmin();
  if (no) return no;
  const sql = await db();
  const t = await getTest(sql, toId((await params).id));
  if (!t) return fail("Test not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { roll?: string; all?: boolean };
  if (body.all) {
    await deleteAllPacks(sql, t.id);
    return json({ ok: true });
  }
  const roll = String(body.roll || "").trim();
  if (!roll) return fail("Missing roll number.");
  await deletePack(sql, t.id, roll);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: false });
export const DELETE = route(handleDELETE, { repeatable: true });
