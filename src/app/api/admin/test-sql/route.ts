import { rawQuery } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";

/**
 * For the automated test scripts only (scripts/e2e*.mjs): lets them inspect and adjust the database while the
 * server owns it. Off unless the server is started with ALLOW_TEST_HOOKS=1, and admin-only even then.
 */
export async function POST(req: Request) {
  if (process.env.ALLOW_TEST_HOOKS !== "1") return fail("Not found", 404);
  const no = await guardAdmin();
  if (no) return no;
  const { text, params } = (await req.json().catch(() => ({}))) as { text?: string; params?: unknown[] };
  if (!text) return fail("Missing text");
  try {
    return json(await rawQuery(text, params ?? []));
  } catch (e) {
    return fail((e as Error).message, 500);
  }
}
