import crypto from "node:crypto";
import { cookies } from "next/headers";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error("SESSION_SECRET is not set");
  return s;
}

export function sign(payload: Record<string, unknown>, ttlSec: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlSec * 1000 })).toString("base64url");
  const mac = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${mac}`;
}

export function verify<T>(token: string | undefined): T | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const want = crypto.createHmac("sha256", secret()).update(body).digest();
  const got = Buffer.from(mac, "base64url");
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

export function passwordMatches(input: string): boolean {
  const real = process.env.ADMIN_PASSWORD ?? "";
  if (!real) return false;
  const a = crypto.createHash("sha256").update(input).digest();
  const b = crypto.createHash("sha256").update(real).digest();
  return crypto.timingSafeEqual(a, b);
}

export const ADMIN_COOKIE = "adm";
export const STUDENT_COOKIE = "stu";

export async function isAdmin(): Promise<boolean> {
  const jar = await cookies();
  return !!verify<{ role: string }>(jar.get(ADMIN_COOKIE)?.value);
}

export type StudentSession = { roll: string; testId: number; token: string };

export async function studentSession(): Promise<StudentSession | null> {
  const jar = await cookies();
  const s = verify<StudentSession>(jar.get(STUDENT_COOKIE)?.value);
  return s && Number.isInteger(s.testId) ? s : null;
}

export function randomToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}
