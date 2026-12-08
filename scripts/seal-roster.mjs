// Seals a teacher's class list for the public repository.
//   npm run seal-roster -- <teacher-id> "<Teacher name>" <students.csv> [--code CS1737]
// Reads only roll_number, name and course_name from the CSV (every other column is ignored), groups the
// students into one course per course_name, and writes roster/<teacher-id>.enc with a new passphrase.
// The passphrase is printed once and appended to ROSTER_PASSPHRASES.txt (never committed): send it to the
// teacher privately.
import fs from "node:fs";
import path from "node:path";
import { newPassphrase, seal, unseal } from "./lib/roster-crypto.mjs";

/** RFC 4180 CSV: quoted fields, commas and newlines inside quotes, "" escapes. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", q = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

/** "AI & Data Science - Section A" / "… Lab. Section A" → "… · Section A" */
function courseName(raw) {
  return raw.replace(/\s*[-.]?\s+(Section\s+\w+)\s*$/i, " · $1").trim();
}

const [id, teacher, csvPath, ...rest] = process.argv.slice(2);
if (!id || !teacher || !csvPath || !/^[a-z0-9-]+$/.test(id)) {
  console.error('Usage: npm run seal-roster -- <teacher-id> "<Teacher name>" <students.csv> [--code CS1737]');
  process.exit(1);
}
const code = rest[0] === "--code" ? rest[1] ?? "" : "";

const rows = parseCsv(fs.readFileSync(csvPath, "utf8"));
const courses = new Map();
for (const r of rows) {
  const roll = (r.roll_number ?? "").trim();
  const name = (r.name ?? "").trim();
  if (!roll || !name) continue;
  const c = courseName(r.course_name || "Class");
  if (!courses.has(c)) courses.set(c, []);
  courses.get(c).push({ roll, name });
}
if (!courses.size) throw new Error("No students found: the CSV needs roll_number and name columns.");

const data = {
  teacher,
  sealedAt: new Date().toISOString().slice(0, 10),
  courses: [...courses].sort(([a], [b]) => a.localeCompare(b)).map(([name, students]) => ({ name, code, students })),
};
const passphrase = newPassphrase();
const out = path.join("roster", `${id}.enc`);
fs.mkdirSync("roster", { recursive: true });
const sealed = seal(data, passphrase);
// Prove it opens before anyone relies on it.
if (JSON.stringify(unseal(sealed, passphrase)) !== JSON.stringify(data)) throw new Error("Seal check failed");
fs.writeFileSync(out, sealed);
fs.appendFileSync("ROSTER_PASSPHRASES.txt", `${out}  (${teacher})  passphrase: ${passphrase}\n`, { mode: 0o600 });

console.log(`Sealed ${out} for ${teacher}:`);
for (const c of data.courses) console.log(`  ${c.name}: ${c.students.length} students`);
console.log(`Passphrase saved to ROSTER_PASSPHRASES.txt (not committed). Send it to ${teacher} privately.`);
