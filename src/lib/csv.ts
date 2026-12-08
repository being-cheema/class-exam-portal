/** Small RFC 4180 CSV parser (quotes, escaped quotes, commas and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  text = text.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

export function parseStudents(text: string): { roll: string; name: string }[] {
  const rows = parseCsv(text.includes(",") ? text : text.replace(/\t/g, ","));
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  let ri = head.findIndex((h) => h.includes("roll") || h === "id" || h.includes("reg"));
  let ni = head.findIndex((h) => h.includes("name"));
  let body = rows;
  if (ri >= 0 && ni >= 0) body = rows.slice(1);
  else { ri = 0; ni = 1; }
  return body.map((r) => ({ roll: r[ri] ?? "", name: r[ni] ?? "" })).filter((s) => s.roll && s.name);
}

export type ParsedQuestion = { text: string; options: string[]; correct: number };

function answerIndex(answer: string, options: string[]): number {
  const a = answer.trim();
  if (/^[A-Ha-h]$/.test(a)) return a.toUpperCase().charCodeAt(0) - 65;
  if (/^\d+$/.test(a)) return Number(a) - 1;
  return options.findIndex((o) => o.toLowerCase() === a.toLowerCase());
}

/** CSV columns: question, option A, option B, ..., answer (letter A-H, number 1-8, or the option text). */
export function parseQuestionsCsv(text: string): { items: ParsedQuestion[]; errors: string[] } {
  const rows = parseCsv(text);
  const errors: string[] = [];
  const items: ParsedQuestion[] = [];
  const start = rows[0]?.[0]?.toLowerCase().startsWith("question") ? 1 : 0;
  rows.slice(start).forEach((r, i) => {
    const cells = r.slice();
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    const text = cells[0];
    const answer = cells[cells.length - 1];
    const options = cells.slice(1, -1).filter(Boolean);
    const correct = answerIndex(answer ?? "", options);
    if (!text || options.length < 2 || correct < 0 || correct >= options.length) errors.push(`Line ${i + 1 + start}: needs a question, at least 2 options and a valid answer.`);
    else items.push({ text, options, correct });
  });
  return { items, errors };
}

/** JSON: [{ "question" | "text": "...", "options": [...], "answer": "B" | 2 | "option text" }] (answer numbers are 1-based). */
export function parseQuestionsJson(text: string): { items: ParsedQuestion[]; errors: string[] } {
  const errors: string[] = [];
  const items: ParsedQuestion[] = [];
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { items, errors: ["The file is not valid JSON."] }; }
  const list = Array.isArray(data) ? data : (data as { questions?: unknown[] })?.questions;
  if (!Array.isArray(list)) return { items, errors: ["Expected a list of questions."] };
  list.forEach((raw, i) => {
    const q = raw as { question?: string; text?: string; options?: unknown[]; answer?: unknown; correct?: unknown };
    const options = (q.options ?? []).map((o) => String(o).trim()).filter(Boolean);
    const text = String(q.question ?? q.text ?? "").trim();
    const ans = q.answer ?? (typeof q.correct === "number" ? q.correct + 1 : q.correct);
    const correct = answerIndex(String(ans ?? ""), options);
    if (!text || options.length < 2 || correct < 0 || correct >= options.length) errors.push(`Item ${i + 1}: needs a question, at least 2 options and a valid answer.`);
    else items.push({ text, options, correct });
  });
  return { items, errors };
}

export function downloadText(name: string, text: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
