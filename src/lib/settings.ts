import { db } from "./db";

/** Site-wide settings shared by every course. */
export type Settings = { allowedIps: string[] };
export const DEFAULT_SETTINGS: Settings = { allowedIps: [] };

export async function getSettings(): Promise<Settings> {
  const sql = await db();
  const rows = await sql<{ data: Partial<Settings> }[]>`select data from settings where id = 1`;
  return { allowedIps: rows[0]?.data?.allowedIps ?? [] };
}

export async function saveSettings(s: Settings): Promise<void> {
  const sql = await db();
  await sql`insert into settings (id, data) values (1, ${sql.json(s)})
            on conflict (id) do update set data = excluded.data`;
}
