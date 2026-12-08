/** Sealed class lists (roster/*.enc): AES-256-GCM + scrypt. Same format as scripts/lib/roster-crypto.mjs. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const maxmem = 256 * 1024 * 1024;

export type RosterData = {
  teacher: string;
  courses: { name: string; code: string; students: { roll: string; name: string }[] }[];
  /** Optional preloaded exam (title + MCQ bank). Unlock installs students and the test together. */
  exam?: {
    title: string;
    count?: number;
    duration_min?: number;
    max_violations?: number;
    instructions?: string;
    questions: unknown[];
  };
};

function key(passphrase: string, salt: Buffer, kdf: { N: number; r: number; p: number }) {
  return crypto.scryptSync(passphrase.normalize("NFKC"), salt, 32, { ...kdf, maxmem });
}

/** Opens a sealed roster or exam-packs file. Caller checks `kind` / `courses`. */
export function unseal(text: string, passphrase: string): Record<string, unknown> {
  const f = JSON.parse(text) as {
    format?: string;
    kdf: { N: number; r: number; p: number; salt: string };
    cipher: { iv: string; tag: string };
    data: string;
  };
  if (f.format !== "sealed-roster/1") throw new Error("Not a sealed roster file");
  const { N, r, p, salt } = f.kdf;
  const d = crypto.createDecipheriv(
    "aes-256-gcm",
    key(passphrase, Buffer.from(salt, "base64"), { N, r, p }),
    Buffer.from(f.cipher.iv, "base64"),
  );
  d.setAuthTag(Buffer.from(f.cipher.tag, "base64"));
  try {
    return JSON.parse(Buffer.concat([d.update(Buffer.from(f.data, "base64")), d.final()]).toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new Error("Wrong passphrase");
  }
}

export function listRosterFiles(root = process.cwd()) {
  const dir = path.join(root, "roster");
  if (!fs.existsSync(dir)) return [] as { id: string; file: string; kind: "roster" | "packs" }[];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".enc"))
    .sort()
    .map((f) => ({
      id: f.replace(/\.enc$/, ""),
      file: f,
      kind: f.includes("packs") ? ("packs" as const) : ("roster" as const),
    }));
}

export function readRosterFile(file: string, root = process.cwd()) {
  const base = path.basename(file);
  if (!/^[A-Za-z0-9._-]+\.enc$/.test(base)) throw new Error("Bad roster file name");
  return fs.readFileSync(path.join(root, "roster", base), "utf8");
}
