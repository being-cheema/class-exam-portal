import { cookies, headers } from "next/headers";
import { ADMIN_COOKIE, isAdmin, passwordMatches, sign } from "@/lib/auth";
import { fail, json } from "@/lib/http";
import { clientIp } from "@/lib/ip";
import { serverNetworks } from "@/lib/lan";
import { route } from "@/lib/retry";

async function handleGET() {
  const admin = await isAdmin();
  return json({ admin, ip: clientIp(await headers()), ...(admin ? { networks: serverNetworks() } : {}) });
}

async function handlePOST(req: Request) {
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
