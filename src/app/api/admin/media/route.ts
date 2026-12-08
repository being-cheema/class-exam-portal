import crypto from "node:crypto";
import { db } from "@/lib/db";
import { fail, guardAdmin, json } from "@/lib/http";
import { route } from "@/lib/retry";

const MAX = 20 * 1024 * 1024; // keeps the database and every student's download reasonable
const ALLOWED = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "application/pdf"];

async function handlePOST(req: Request) {
  const no = await guardAdmin();
  if (no) return no;
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("No file received.");
  if (file.size > MAX) return fail("File is larger than 20 MB. Compress it and try again.");
  if (!ALLOWED.includes(file.type)) return fail("Only PNG, JPG, GIF, WebP, SVG images and PDF documents are supported.");
  const data = Buffer.from(await file.arrayBuffer());
  const sql = await db();
  // The key is the file's public address (/api/file/<key>): long and random, so it cannot be guessed.
  const key = crypto.randomBytes(24).toString("base64url");
  const [m] = await sql<{ id: number }[]>`insert into media (name, mime, size, data, key)
                                          values (${file.name.slice(0, 200)}, ${file.type}, ${file.size}, ${data}, ${key}) returning id`;
  return json({ id: m.id, name: file.name, mime: file.type, key });
}

export const POST = route(handlePOST, { repeatable: false });
