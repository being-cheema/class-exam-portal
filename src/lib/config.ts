/**
 * Local lab config (admin password + session secret). Lives in data/config.json so the
 * teacher can finish first-time setup in the browser — no terminal Q&A.
 * Environment variables (.env.local) still win when present (used by automated tests).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./db";

export type AppConfig = { adminPassword: string; sessionSecret: string };

function configPath() {
  return path.join(dataDir(), "config.json");
}

function readFile(): AppConfig | null {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath(), "utf8")) as Partial<AppConfig>;
    if (!raw.adminPassword || !raw.sessionSecret || String(raw.sessionSecret).length < 16) return null;
    return { adminPassword: String(raw.adminPassword), sessionSecret: String(raw.sessionSecret) };
  } catch {
    return null;
  }
}

export function getAdminPassword(): string {
  return process.env.ADMIN_PASSWORD || readFile()?.adminPassword || "";
}

export function getSessionSecret(): string {
  const env = process.env.SESSION_SECRET;
  if (env && env.length >= 16) return env;
  const file = readFile()?.sessionSecret;
  if (file && file.length >= 16) return file;
  throw new Error("SESSION_SECRET is not set. Open /admin and finish first-time setup.");
}

/** True until an admin password exists (env or data/config.json). */
export function needsSetup(): boolean {
  return !getAdminPassword();
}

/** Creates or replaces the on-disk config. Does not clear ADMIN_PASSWORD in the environment. */
export function saveConfig(adminPassword: string, sessionSecret?: string): AppConfig {
  fs.mkdirSync(dataDir(), { recursive: true });
  const next: AppConfig = {
    adminPassword,
    sessionSecret: sessionSecret && sessionSecret.length >= 16 ? sessionSecret : crypto.randomBytes(32).toString("base64url"),
  };
  const prev = readFile();
  if (prev?.sessionSecret && !sessionSecret) next.sessionSecret = prev.sessionSecret;
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  // Keep the running process in sync so cookies work immediately after web setup.
  process.env.ADMIN_PASSWORD = next.adminPassword;
  process.env.SESSION_SECRET = next.sessionSecret;
  return next;
}

export function changeAdminPassword(nextPassword: string) {
  const secret = getSessionSecret();
  return saveConfig(nextPassword, secret);
}
