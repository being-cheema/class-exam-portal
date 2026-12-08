export type QuestionInput = { text: string; options: string[]; correct: number; image_id?: number | null; doc_id?: number | null };

export function validateQuestion(raw: unknown): QuestionInput | string {
  const q = raw as Partial<QuestionInput>;
  const text = String(q?.text ?? "").trim();
  const options = Array.isArray(q?.options) ? q!.options.map((o) => String(o ?? "").trim()) : [];
  const correct = Number(q?.correct);
  if (!text) return "Question text is empty.";
  if (options.length < 2 || options.length > 8) return "A question needs 2 to 8 options.";
  if (options.some((o) => !o)) return "An option is empty.";
  if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) return "Pick the correct option.";
  const id = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number.isInteger(Number(v)) ? Number(v) : null);
  return { text, options, correct, image_id: id(q.image_id), doc_id: id(q.doc_id) };
}
