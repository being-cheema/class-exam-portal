// Seal Srijanee's per-student case zips (from tmp-srijanee-packs/) into roster/*.enc
// Same crypto as class lists. Unlock later in /admin with the passphrase.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";
import { newPassphrase, seal } from "./lib/roster-crypto.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, "tmp-srijanee-packs");
const manifestPath = path.join(src, "manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error("Missing tmp-srijanee-packs/manifest.json — build it first.");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const files = {};
files["manifest.json"] = Buffer.from(JSON.stringify(manifest));
for (const sec of manifest.sections) {
  for (const s of sec.students) {
    const p = path.join(src, s.packFile);
    files[s.packFile] = new Uint8Array(fs.readFileSync(p));
  }
}
const archive = zipSync(files, { level: 6 });

/** Embed instructor A–D keys so unlock grades without a loose CSV. */
function loadAnswers() {
  const candidates = [
    process.env.ANSWERS_CSV,
    path.join(root, "roster", "srijanee-cyber-answers.csv"),
    "/Users/cheema/Downloads/Cyber_AB_Separated_Instructor_Mapping.csv",
  ].filter(Boolean);
  const hit = candidates.find((p) => fs.existsSync(p));
  if (!hit) {
    console.warn("No answer-key CSV found — sealed file will rely on roster/srijanee-cyber-answers.csv at unlock.");
    return undefined;
  }
  const text = fs.readFileSync(hit, "utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const headers = lines[0].split(",");
  const iStudent = headers.findIndex((h) => h.trim().toLowerCase() === "student");
  const iSection = headers.findIndex((h) => h.trim().toLowerCase() === "section");
  const iToken = headers.findIndex((h) => h.trim().toLowerCase() === "closure token");
  const qIdx = Array.from({ length: 30 }, (_, i) =>
    headers.findIndex((h) => h.trim() === `Q${String(i + 1).padStart(2, "0")}`),
  );
  const answers = {};
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const student = String(cells[iStudent] ?? "").trim().padStart(3, "0");
    if (!student || student === "000") continue;
    answers[student] = {
      section: String(cells[iSection] ?? "").trim(),
      token: iToken >= 0 ? String(cells[iToken] ?? "").trim() : "",
      answers: qIdx.map((i) => String(cells[i] ?? "").trim().toUpperCase()),
    };
  }
  console.log(`Embedded answer key for ${Object.keys(answers).length} cases from ${hit}`);
  return answers;
}

const payload = {
  kind: "exam-packs/1",
  teacher: manifest.teacher,
  examTitle: manifest.examTitle,
  sections: manifest.sections.map((sec) => ({
    id: sec.id,
    name: sec.name,
    code: sec.code,
    students: sec.students.map(({ roll, reg, name, caseId, zipName }) => ({ roll, reg, name, caseId, zipName })),
  })),
  archive: Buffer.from(archive).toString("base64"),
  answers: loadAnswers(),
};

const pass = newPassphrase();
const outDir = path.join(root, "roster");
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, "srijanee-cyber-packs.enc");
const text = seal(payload, pass);
// tweak note in sealed JSON
const sealed = JSON.parse(text);
sealed.note = "Encrypted per-student exam packs for Srijanee. Open from admin with the packs passphrase.";
fs.writeFileSync(out, JSON.stringify(sealed, null, 2) + "\n");

const passFile = path.join(root, "ROSTER_PASSPHRASES.txt");
fs.appendFileSync(
  passFile,
  `\nroster/srijanee-cyber-packs.enc  (Dr. Srijanee Mookherji — Cyber exam packs)  passphrase: ${pass}\n`,
);
console.log(`Wrote ${out}`);
console.log(`Students: ${payload.sections.reduce((n, s) => n + s.students.length, 0)}`);
console.log(`Archive bytes: ${archive.byteLength}`);
console.log(`Passphrase (also appended to ROSTER_PASSPHRASES.txt):\n  ${pass}`);
