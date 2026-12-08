import { NextResponse } from "next/server";
import { isAdmin } from "./auth";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function fail(message: string, status = 400) {
  return json({ error: message }, status);
}

/** Returns a 401 response when the caller is not an admin, otherwise null. */
export async function guardAdmin() {
  return (await isAdmin()) ? null : fail("Not signed in", 401);
}
