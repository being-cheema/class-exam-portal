/**
 * Parse MCQs from a Srijanee case brief (e.g. Case-030/030.txt) and map
 * instructor answer keys (A–D) onto option indexes.
 */
import fs from "node:fs";
import path from "node:path";

export type ParsedCaseQuestion = {
  num: number;
  text: string;
  options: string[];
  correct: number;
};

const LETTERS = "ABCD";

/** Split a case brief into Question 01–30 with four options each. */
export function parseCaseBrief(text: string): { num: number; text: string; options: string[] }[] {
  const parts = text.split(/^(?=\d{2}\.\s)/m);
  const out: { num: number; text: string; options: string[] }[] = [];
  for (const part of parts) {
    const m = part.match(/^(\d{2})\.\s*([\s\S]*)$/);
    if (!m) continue;
    const num = Number(m[1]);
    if (!Number.isInteger(num) || num < 1 || num > 30) continue;
    const body = m[2];
    const optMatches = [...body.matchAll(/^[ \t]+([A-D])\.\s+(.*)$/gm)];
    if (optMatches.length < 4) continue;
    const stem = body.slice(0, optMatches[0].index).trim().replace(/\s+/g, " ");
    const options = optMatches.slice(0, 4).map((o) => o[2].trim().replace(/\s+/g, " "));
    if (!stem || options.some((o) => !o)) continue;
    out.push({ num, text: stem, options });
  }
  return out;
}

/** Find the case brief path inside an extracted pack (`Case-NNN/NNN.txt` or `NNN.txt`). */
export function findBriefPath(paths: string[], caseId: string): string | undefined {
  const id = String(caseId).replace(/^Case-/i, "").padStart(3, "0");
  const candidates = [
    `Case-${id}/${id}.txt`,
    `${id}.txt`,
    `Case-${id}/${id}.TXT`,
  ];
  const lower = new Map(paths.map((p) => [p.replace(/\\/g, "/").toLowerCase(), p]));
  for (const c of candidates) {
    const hit = lower.get(c.toLowerCase());
    if (hit) return hit;
  }
  // Fallback: any top-level NNN.txt under Case-*
  const re = new RegExp(`(^|/)${id}\\.txt$`, "i");
  return paths.find((p) => re.test(p.replace(/\\/g, "/")));
}

export type AnswerKeyRow = {
  section: string;
  student: string; // case id "001"
  answers: number[]; // length 30, 0–3
  token: string;
};

/** CSV from instructor mapping: Section,Student,Q01…Q30,Closure token,… */
export function parseAnswerKeyCsv(text: string): Map<string, AnswerKeyRow> {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return new Map();
  const headers = splitCsvLine(lines[0]).map((h) => h.trim());
  const idx = (name: string) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const iSection = idx("Section");
  const iStudent = idx("Student");
  const iToken = idx("Closure token");
  const qIdx = Array.from({ length: 30 }, (_, i) => idx(`Q${String(i + 1).padStart(2, "0")}`));
  if (iStudent < 0 || qIdx.some((i) => i < 0)) throw new Error("Answer key CSV is missing Student or Q01–Q30 columns.");

  const map = new Map<string, AnswerKeyRow>();
  for (let li = 1; li < lines.length; li++) {
    const cells = splitCsvLine(lines[li]);
    const student = String(cells[iStudent] ?? "").trim().padStart(3, "0");
    if (!student || student === "000") continue;
    const answers: number[] = [];
    for (const qi of qIdx) {
      const letter = String(cells[qi] ?? "").trim().toUpperCase();
      const n = LETTERS.indexOf(letter);
      if (n < 0) throw new Error(`Bad answer for student ${student}: ${letter || "(empty)"}`);
      answers.push(n);
    }
    map.set(student, {
      section: String(cells[iSection] ?? "").trim(),
      student,
      answers,
      token: iToken >= 0 ? String(cells[iToken] ?? "").trim() : "",
    });
  }
  return map;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** Load answer key from sealed payload or `roster/srijanee-cyber-answers.csv`. */
export function loadAnswerKey(
  payloadAnswers: Record<string, unknown> | undefined,
  root = process.cwd(),
): Map<string, AnswerKeyRow> {
  if (payloadAnswers && typeof payloadAnswers === "object") {
    const map = new Map<string, AnswerKeyRow>();
    for (const [k, v] of Object.entries(payloadAnswers)) {
      const student = String(k).padStart(3, "0");
      if (!v || typeof v !== "object") continue;
      const row = v as { answers?: string[] | number[]; token?: string; section?: string };
      const raw = row.answers ?? [];
      const answers = raw.map((a) => {
        if (typeof a === "number" && a >= 0 && a <= 3) return a;
        const n = LETTERS.indexOf(String(a).trim().toUpperCase());
        if (n < 0) throw new Error(`Bad sealed answer for case ${student}`);
        return n;
      });
      if (answers.length !== 30) throw new Error(`Case ${student} needs 30 answers, got ${answers.length}`);
      map.set(student, { section: String(row.section ?? ""), student, answers, token: String(row.token ?? "") });
    }
    if (map.size) return map;
  }

  const csvPath = path.join(root, "roster", "srijanee-cyber-answers.csv");
  if (!fs.existsSync(csvPath)) {
    throw new Error("No answer key in the sealed packs and roster/srijanee-cyber-answers.csv is missing.");
  }
  return parseAnswerKeyCsv(fs.readFileSync(csvPath, "utf8"));
}

/** Attach correct indexes from the answer key; throws if a case is missing. */
export function gradeCaseQuestions(
  caseId: string,
  parsed: { num: number; text: string; options: string[] }[],
  key: Map<string, AnswerKeyRow>,
): ParsedCaseQuestion[] {
  const id = String(caseId).replace(/^Case-/i, "").padStart(3, "0");
  const row = key.get(id);
  if (!row) throw new Error(`No answer key for case ${id}`);
  if (parsed.length !== 30) throw new Error(`Case ${id} brief has ${parsed.length} questions, expected 30`);
  return parsed.map((q) => {
    const correct = row.answers[q.num - 1];
    if (correct === undefined) throw new Error(`Case ${id} missing answer for Q${String(q.num).padStart(2, "0")}`);
    return { ...q, correct };
  });
}
