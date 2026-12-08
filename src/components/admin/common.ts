"use client";

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    headers: isForm ? init?.headers : { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  return data as T;
}

export type Course = { id: number; name: string; code: string; students: number; tests: number; open_tests: number };

export type CourseDetail = {
  id: number;
  name: string;
  code: string;
  students: number;
  tests: { id: number; title: string; count: number; duration_min: number; open: boolean; questions: number; writing: number; submitted: number; home: boolean; home_course: string; shared_with: number }[];
};

export type Test = {
  id: number;
  course_id: number;
  title: string;
  count: number;
  duration_min: number;
  open: boolean;
  max_violations: number;
  instructions: string;
  course: string;
  code: string;
  questions: number;
  packs?: number;
  students: number;
  courses: { id: number; name: string; code: string; home: boolean; students: number }[];
};

export type Attempt = {
  roll: string;
  name: string;
  course: string;
  courses: string[];
  status: "in_progress" | "submitted" | null;
  score: number | null;
  total: number | null;
  reason: string | null;
  started_at: string | null;
  submitted_at: string | null;
  deadline: string | null;
  ip: string | null;
  resume_allowed: boolean | null;
  violations: number;
  answered: number;
  questions: number;
};

export type Question = {
  id: number;
  text: string;
  options: string[];
  correct: number;
  image_id: number | null;
  doc_id: number | null;
  doc_name: string | null;
  doc_mime: string | null;
  image_key?: string | null;
  doc_key?: string | null;
};

export const time = (s: string | null) => (s ? new Date(s).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—");
export type Notify = (m: string) => void;
