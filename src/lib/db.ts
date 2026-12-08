/**
 * The database: PGlite, a complete Postgres compiled to WebAssembly that runs inside this Node process and
 * keeps its files in ./data/db (or $DATA_DIR/db). Nothing to install, no database server, no internet.
 *
 * `sql` mimics the small part of the postgres.js API the app uses:
 *   sql`select … where id = ${id}`             values always go as separate parameters (no SQL injection)
 *   sql`… ${cond ? sql`and x = ${y}` : sql``}`  nested pieces
 *   sql.json(value)                            a jsonb parameter
 *   sql`insert into t ${sql(rows, "a", "b")}`   bulk insert
 *   sql`update t set ${sql(obj, "a", "b")}`     update helper
 *   sql.begin(async (tx) => …)                  a transaction
 *   sql.unsafe("…")                             raw statements (schema only)
 * Results are arrays of rows with a `count` of affected rows.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";

type Runner = PGlite | Transaction;

class Json {
  constructor(readonly value: unknown) {}
}

class Helper {
  constructor(readonly data: Record<string, unknown> | Record<string, unknown>[], readonly cols: string[]) {}
}

export type Rows<T> = T & { count: number };

export class Query<T = Record<string, unknown>[]> implements PromiseLike<Rows<T>> {
  constructor(private runner: Runner, readonly strings: readonly string[], readonly values: unknown[]) {}

  /** Turns the template into "$1, $2…" text, appending values to `params`. */
  compile(params: unknown[]): string {
    let text = this.strings[0];
    this.values.forEach((v, i) => {
      if (v instanceof Query) text += v.compile(params);
      else if (v instanceof Json) text += `$${params.push(JSON.stringify(v.value))}`;
      else if (v instanceof Helper) text += compileHelper(v, params, text);
      else text += `$${params.push(v === undefined ? null : v)}`;
      text += this.strings[i + 1];
    });
    return text;
  }

  async run(): Promise<Rows<T>> {
    const params: unknown[] = [];
    const text = this.compile(params);
    const res = await this.runner.query(text, params);
    const rows = res.rows as unknown as Rows<T>;
    rows.count = res.affectedRows || (res.rows as unknown[]).length;
    return rows;
  }

  then<A = Rows<T>, B = never>(ok?: ((v: Rows<T>) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, no);
  }
}

const ident = (c: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(c)) throw new Error(`Bad column name: ${c}`);
  return `"${c}"`;
};

function compileHelper(h: Helper, params: unknown[], before: string): string {
  // update … set ${sql(obj, …cols)}
  if (/\bset\s*$/i.test(before)) {
    const obj = h.data as Record<string, unknown>;
    return h.cols.map((c) => `${ident(c)} = $${params.push(obj[c] ?? null)}`).join(", ");
  }
  // insert into t ${sql(rows, …cols)}
  const rows = Array.isArray(h.data) ? h.data : [h.data];
  if (!rows.length) throw new Error("Nothing to insert");
  const values = rows.map((r) => `(${h.cols.map((c) => `$${params.push(r[c] ?? null)}`).join(", ")})`).join(", ");
  return `(${h.cols.map(ident).join(", ")}) values ${values}`;
}

export interface Sql {
  <T = Record<string, unknown>[]>(strings: TemplateStringsArray, ...values: unknown[]): Query<T>;
  (data: Record<string, unknown> | Record<string, unknown>[], ...cols: string[]): Helper;
  json(value: unknown): Json;
  unsafe(text: string): Promise<unknown>;
  begin<R>(fn: (tx: Sql) => Promise<R>): Promise<R>;
}

function makeSql(runner: Runner, root: PGlite | null): Sql {
  const sql = ((first: unknown, ...rest: unknown[]) => {
    if (Array.isArray(first) && "raw" in first) return new Query(runner, first as unknown as TemplateStringsArray, rest);
    return new Helper(first as Record<string, unknown>, rest as string[]);
  }) as Sql;
  sql.json = (value) => new Json(value);
  sql.unsafe = (text) => (root ? root.exec(text) : runner.query(text));
  // Inside a transaction, begin() just runs in the same transaction.
  sql.begin = (fn) => (root ? root.transaction((tx) => fn(makeSql(tx, null))) : fn(sql));
  return sql;
}

/* ------------------------------------------------------------------------------------------------ */

const SCHEMA = [
  // Site-wide settings (the allowed lab network).
  `create table if not exists settings (id int primary key, data jsonb not null)`,
  `create table if not exists students (roll text primary key, name text not null, created_at timestamptz not null default now())`,
  `create table if not exists courses (id serial primary key, name text not null, code text not null default '', created_at timestamptz not null default now())`,
  `create table if not exists enrolments (
     course_id int not null references courses(id) on delete cascade,
     roll text not null references students(roll) on delete cascade on update cascade,
     primary key (course_id, roll))`,
  `create table if not exists tests (
     id serial primary key,
     course_id int not null references courses(id) on delete cascade,
     title text not null,
     count int not null default 75,
     duration_min int not null default 90,
     open boolean not null default false,
     max_violations int not null default 0,
     instructions text not null default '',
     created_at timestamptz not null default now())`,
  // Uploaded images and PDFs. `key` is the file's unguessable address: /api/file/<key>.
  `create table if not exists media (
     id serial primary key,
     key text not null unique,
     name text not null,
     mime text not null,
     size int not null,
     data bytea not null,
     created_at timestamptz not null default now())`,
  `create table if not exists questions (
     id serial primary key,
     test_id int not null references tests(id) on delete cascade,
     roll text references students(roll) on delete cascade on update cascade,
     text text not null,
     options jsonb not null,
     correct int not null,
     image_id int references media(id) on delete set null,
     doc_id int references media(id) on delete set null,
     created_at timestamptz not null default now())`,
  `create index if not exists questions_test on questions(test_id)`,
  `create index if not exists questions_test_roll on questions(test_id, roll)`,
  `create table if not exists attempts (
     test_id int not null references tests(id) on delete cascade,
     roll text not null references students(roll) on delete cascade on update cascade,
     token text not null,
     items jsonb not null,
     answers jsonb not null default '{}'::jsonb,
     seq int not null default 0,
     status text not null,
     started_at timestamptz not null default now(),
     deadline timestamptz not null,
     submitted_at timestamptz,
     reason text,
     score int,
     total int,
     closure_answer text not null default '',
     violations jsonb not null default '[]'::jsonb,
     ip text,
     resume_allowed boolean not null default false,
     primary key (test_id, roll))`,
  `create index if not exists attempts_roll on attempts(roll)`,
  // A test can be shared with several courses. tests.course_id is its home course, which is always linked too.
  `create table if not exists test_courses (
     test_id int not null references tests(id) on delete cascade,
     course_id int not null references courses(id) on delete cascade,
     primary key (test_id, course_id))`,
  `create index if not exists test_courses_course on test_courses(course_id)`,
  // Optional per-student material packs (zip uploaded by the teacher). Unused tests simply have no rows.
  `create table if not exists student_packs (
     test_id int not null references tests(id) on delete cascade,
     roll text not null references students(roll) on delete cascade on update cascade,
     zip_name text not null,
     file_count int not null default 0,
     total_bytes int not null default 0,
     closure_token text not null default '',
     uploaded_at timestamptz not null default now(),
     primary key (test_id, roll))`,
  `create table if not exists student_pack_files (
     id serial primary key,
     test_id int not null,
     roll text not null,
     path text not null,
     name text not null,
     mime text not null,
     size int not null,
     key text not null unique,
     foreign key (test_id, roll) references student_packs(test_id, roll) on delete cascade,
     unique (test_id, roll, path))`,
  `create index if not exists student_pack_files_owner on student_pack_files(test_id, roll)`,
];

const g = globalThis as unknown as { __pg?: PGlite; __ready?: Promise<Sql> };

export function dataDir() {
  return path.resolve(process.env.DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "data"));
}

/** Returns the ready database; creates the tables on first use. */
export function db(): Promise<Sql> {
  if (!g.__ready) {
    g.__ready = (async () => {
      fs.mkdirSync(dataDir(), { recursive: true });
      const pg = new PGlite(path.join(dataDir(), "db"));
      await pg.waitReady;
      for (const stmt of SCHEMA) await pg.exec(stmt);
      // Older installs created questions without per-student `roll` (shared pool only).
      await pg.exec(`alter table questions add column if not exists roll text references students(roll) on delete cascade on update cascade`);
      await pg.exec(`create index if not exists questions_test_roll on questions(test_id, roll)`);
      await pg.exec(`alter table student_packs add column if not exists closure_token text not null default ''`);
      await pg.exec(`alter table attempts add column if not exists closure_answer text not null default ''`);
      g.__pg = pg;
      // server.mjs calls this on Ctrl+C so the database closes cleanly.
      (globalThis as { __examShutdown?: () => Promise<void> }).__examShutdown = closeDb;
      return makeSql(pg, pg);
    })().catch((e) => {
      g.__ready = undefined;
      throw e;
    });
  }
  return g.__ready;
}

/** Removes uploaded files that no question uses any more. */
export async function pruneMedia(sql: Sql) {
  await sql`delete from media m where not exists (select 1 from questions q where q.image_id = m.id or q.doc_id = m.id)
            and m.created_at < now() - interval '1 hour'`;
}

/** Folder for automatic and manual database backups (`data/backups`). */
export function backupsDir() {
  return path.join(dataDir(), "backups");
}

/**
 * Writes a compressed snapshot of the live database. Safe while the exam is running.
 * Keeps the newest 12 files so a teacher's hard disk does not fill with old copies.
 */
export async function writeBackup(label = "auto"): Promise<{ file: string; bytes: number }> {
  await db();
  const pg = g.__pg!;
  const dir = backupsDir();
  fs.mkdirSync(dir, { recursive: true });
  const blob = await pg.dumpDataDir("gzip", true);
  const buf = Buffer.from(await blob.arrayBuffer());
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = `${label}-${stamp}.tar.gz`;
  fs.writeFileSync(path.join(dir, file), buf);
  const kept = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".tar.gz"))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const old of kept.slice(12)) fs.unlinkSync(path.join(dir, old.f));
  return { file, bytes: buf.length };
}

/** Returns a fresh gzip dump for download (also keeps a copy under data/backups). */
export async function dumpBackup(): Promise<{ buffer: Buffer; file: string }> {
  const { file } = await writeBackup("manual");
  const buffer = fs.readFileSync(path.join(backupsDir(), file));
  return { buffer, file };
}

/**
 * Replaces the live database with a previously saved dump. Closes every connection first.
 * Used by the admin "Restore" button; the server keeps running afterwards.
 * A copy of the previous database is kept as `data/db-before-restore` if anything goes wrong.
 */
export async function restoreBackup(source: Buffer | string): Promise<void> {
  // Snapshot first while the DB is still open, so restore never leaves the teacher empty-handed.
  try { await writeBackup("pre-restore"); } catch { /* empty brand-new installs have nothing to snapshot */ }
  await closeDb(false);
  const dir = path.join(dataDir(), "db");
  const prev = path.join(dataDir(), "db-before-restore");
  fs.rmSync(prev, { recursive: true, force: true });
  if (fs.existsSync(dir)) fs.renameSync(dir, prev);
  const bytes = typeof source === "string" ? fs.readFileSync(source) : source;
  const blob = new Blob([new Uint8Array(bytes)]);
  try {
    const pg = new PGlite(dir, { loadDataDir: blob });
    await pg.waitReady;
    for (const stmt of SCHEMA) await pg.exec(stmt);
    g.__pg = pg;
    g.__ready = Promise.resolve(makeSql(pg, pg));
    (globalThis as { __examShutdown?: () => Promise<void> }).__examShutdown = closeDb;
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    if (fs.existsSync(prev)) fs.renameSync(prev, dir);
    g.__ready = undefined;
    await db(); // reopen whatever we rolled back to
    throw e;
  }
}

/** Closes the database cleanly (scripts, and server shutdown so no write is cut off). */
export async function closeDb(backup = true) {
  const pg = g.__pg;
  g.__pg = undefined;
  g.__ready = undefined;
  if (pg) {
    if (backup) {
      try {
        const dir = backupsDir();
        fs.mkdirSync(dir, { recursive: true });
        const blob = await pg.dumpDataDir("gzip", true);
        const buf = Buffer.from(await blob.arrayBuffer());
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        fs.writeFileSync(path.join(dir, `shutdown-${stamp}.tar.gz`), buf);
        const kept = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith(".tar.gz"))
          .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
          .sort((a, b) => b.t - a.t);
        for (const old of kept.slice(12)) fs.unlinkSync(path.join(dir, old.f));
      } catch {
        /* a failed shutdown backup must never block stopping the server */
      }
    }
    await pg.close();
  }
}

/** A plain parameterised query ($1, $2…). Used only by the test hook endpoint. */
export async function rawQuery(text: string, params: unknown[] = []) {
  await db();
  const res = await g.__pg!.query(text, params);
  return { rows: res.rows, count: res.affectedRows || res.rows.length };
}
