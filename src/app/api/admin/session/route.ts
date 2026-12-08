import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE, isAdmin, passwordMatches, sign } from "@/lib/auth";
import { needsSetup } from "@/lib/config";
import { fail, json } from "@/lib/http";
import { clientIp } from "@/lib/ip";
import { serverNetworks } from "@/lib/lan";
import { getSettings } from "@/lib/settings";
import { route } from "@/lib/retry";

async function handleGET() {
  const setup = needsSetup();
  const admin = setup ? false : await isAdmin();
  const ip = clientIp(await headers());
  if (!admin) return json({ admin, ip, needsSetup: setup });
  const port = Number(process.env.PORT) || 3000;
  const networks = serverNetworks();
  const settings = await getSettings();
  // Prefer a real lab interface (skip VPNs / VMs) so the address on the board is the one that works.
  const preferred = networks.find((n) => !/vmnet|vbox|virtualbox|docker|veth|br-|utun|tailscale|zerotier|hyper-v|vethernet|wsl/i.test(n.name)) ?? networks[0];
  const studentUrl = preferred ? `http://${preferred.address}:${port}` : `http://localhost:${port}`;
  return json({
    admin,
    ip,
    needsSetup: false,
    port,
    networks,
    studentUrl,
    adminUrl: `http://localhost:${port}/admin`,
    labLocked: (settings.allowedIps?.length ?? 0) > 0,
    allowedIps: settings.allowedIps ?? [],
  });
}

async function handlePOST(req: Request) {
  if (needsSetup()) return fail("Finish first-time setup first.", 409);
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  if (!passwordMatches(String(password ?? ""))) {
    await new Promise((r) => setTimeout(r, 800));
    return fail("Wrong password.", 401);
  }
  (await cookies()).set(ADMIN_COOKIE, sign({ role: "admin" }, 60 * 60 * 12), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.COOKIE_SECURE === "1", // the lab server runs on plain http://
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  return json({ ok: true });
}

async function handleDELETE() {
  (await cookies()).delete(ADMIN_COOKIE);
  return json({ ok: true });
}

export const GET = route(handleGET, { repeatable: true });
export const POST = route(handlePOST, { repeatable: true });
export const DELETE = route(handleDELETE, { repeatable: true });
