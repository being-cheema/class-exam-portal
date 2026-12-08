import { fail, guardAdmin, json } from "@/lib/http";
import { getSettings, saveSettings } from "@/lib/settings";
import { isValidEntry } from "@/lib/ip";
import { route } from "@/lib/retry";

async function handleGET() {
  const no = await guardAdmin();
  if (no) return no;
  return json(await getSettings());
}

async function handlePUT(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const b = (await req.json().catch(() => ({}))) as { allowedIps?: unknown[] };
  const ips = (Array.isArray(b.allowedIps) ? b.allowedIps : []).map((s) => String(s).trim()).filter(Boolean);
  const bad = ips.filter((e) => !isValidEntry(e));
  if (bad.length) return fail(`Not a valid IP or range: ${bad.join(", ")}`);
  await saveSettings({ allowedIps: ips });
  return json({ allowedIps: ips });
}

export const GET = route(handleGET, { repeatable: true });
export const PUT = route(handlePUT, { repeatable: true });
