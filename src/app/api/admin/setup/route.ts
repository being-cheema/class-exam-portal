import { cookies } from "next/headers";
import { ADMIN_COOKIE, isAdmin, passwordMatches, sign } from "@/lib/auth";
import { changeAdminPassword, needsSetup, saveConfig } from "@/lib/config";
import { db } from "@/lib/db";
import { installExamBank } from "@/lib/examBank";
import { installExamPacks, type ExamPacksPayload } from "@/lib/examPacks";
import { fail, json } from "@/lib/http";
import { listRosterFiles, readRosterFile, unseal, type RosterData } from "@/lib/roster";
import { route } from "@/lib/retry";

async function handleGET() {
  const rosters = listRosterFiles();
  return json({ needsSetup: needsSetup(), rosters, admin: await isAdmin() });
}

/**
 * First-time setup (no password yet): { password }
 * Change password (signed in, or with currentPassword): { password, currentPassword? }
 * Load sealed class list or exam packs (signed in): { rosterId, passphrase }
 */
async function handlePOST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    password?: string;
    currentPassword?: string;
    rosterId?: string;
    passphrase?: string;
  };

  // --- Load sealed roster / exam packs (admin only) ---
  if (body.rosterId) {
    if (!(await isAdmin())) return fail("Not signed in", 401);
    const file = listRosterFiles().find((r) => r.id === body.rosterId);
    if (!file) return fail("That sealed file was not found.");
    let data: Record<string, unknown>;
    try {
      data = unseal(readRosterFile(file.file), String(body.passphrase || "").trim().toLowerCase());
    } catch (e) {
      await new Promise((r) => setTimeout(r, 600));
      return fail((e as Error).message === "Wrong passphrase" ? "Wrong passphrase." : (e as Error).message, 401);
    }
    const sql = await db();

    if (data.kind === "exam-packs/1") {
      try {
        const result = await installExamPacks(sql, data as unknown as ExamPacksPayload);
        return json({ ok: true, type: "packs", ...result });
      } catch (e) {
        return fail((e as Error).message, 500);
      }
    }

    if (data.kind === "exam-bank/1" || (data as { exam?: unknown }).exam) {
      try {
        const payload =
          data.kind === "exam-bank/1"
            ? (data as unknown as { teacher: string; courses: RosterData["courses"]; exam: NonNullable<RosterData["exam"]> })
            : (data as unknown as RosterData);
        if (!payload.courses || !payload.exam) return fail("That file is not a class list or exam archive.");
        const result = await installExamBank(sql, {
          teacher: payload.teacher,
          courses: payload.courses,
          exam: payload.exam,
        });
        return json({ ok: true, type: "exam", ...result });
      } catch (e) {
        return fail((e as Error).message, 500);
      }
    }

    const roster = data as unknown as RosterData;
    if (!roster.courses) return fail("That file is not a class list or exam-packs archive.");
    const existing = await sql<{ id: number; name: string }[]>`select id, name from courses`;
    const byName = new Map(existing.map((c) => [c.name, c.id]));
    const loaded: { name: string; students: number }[] = [];
    for (const c of roster.courses) {
      let id = byName.get(c.name);
      if (!id) {
        const [row] = await sql<{ id: number }[]>`insert into courses (name, code) values (${c.name}, ${c.code || ""}) returning id`;
        id = row.id;
        byName.set(c.name, id);
      }
      for (const s of c.students) {
        const roll = String(s.roll || "").trim();
        const name = String(s.name || "").trim();
        if (!roll || !name) continue;
        await sql`insert into students (roll, name) values (${roll}, ${name})
                  on conflict (roll) do update set name = excluded.name`;
        await sql`insert into enrolments (course_id, roll) values (${id}, ${roll}) on conflict do nothing`;
      }
      loaded.push({ name: c.name, students: c.students.length });
    }
    return json({ ok: true, type: "roster", teacher: roster.teacher, courses: loaded });
  }

  // --- Set / change password ---
  const password = String(body.password || "");
  if (password.length < 8) return fail("Password must be at least 8 characters.");
  if (/['"$`\\]|^\s|\s$/.test(password)) return fail("Please avoid quotes, $, ` and \\, and spaces at the ends.");

  if (needsSetup()) {
    saveConfig(password);
  } else if (await isAdmin()) {
    changeAdminPassword(password);
  } else if (body.currentPassword && passwordMatches(String(body.currentPassword))) {
    changeAdminPassword(password);
  } else {
    await new Promise((r) => setTimeout(r, 800));
    return fail("Not signed in", 401);
  }

  (await cookies()).set(ADMIN_COOKIE, sign({ role: "admin" }, 60 * 60 * 12), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "1",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return json({ ok: true, needsSetup: false });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: false });
