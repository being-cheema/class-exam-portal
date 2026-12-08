// One-time setup for a lab computer:  npm run setup
// 1. installs the packages  2. asks for an admin password  3. builds the app
// 4. optionally opens your sealed class list (roster/*.enc) with your passphrase and loads it.
// Run it again any time: it keeps what is there and asks before changing anything.
// Only Node's own modules are used here, so it runs before `npm install` has.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const win = process.platform === "win32";

const bold = (s) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s);
const say = (s = "") => console.log(s);
const step = (n, s) => say(`\n${bold(`[${n}/4] ${s}`)}`);
function die(msg) {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
}

/* ---------- prompts (Node only; hidden input for secrets) ---------- */

let piped = null;
function pipedLine() {
  if (!piped) {
    piped = { buf: "", ended: false, waiters: [] };
    const flush = () => {
      while (piped.waiters.length) {
        const i = piped.buf.indexOf("\n");
        if (i < 0 && !piped.ended) return;
        if (i < 0 && !piped.buf) die("Setup needs answers, but the input ended. Run `npm run setup` in a terminal.");
        const line = i < 0 ? piped.buf : piped.buf.slice(0, i);
        piped.buf = i < 0 ? "" : piped.buf.slice(i + 1);
        piped.waiters.shift()(line.replace(/\r$/, ""));
      }
    };
    piped.flush = flush;
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { piped.buf += d; flush(); });
    process.stdin.on("end", () => { piped.ended = true; flush(); });
  }
  return new Promise((r) => { piped.waiters.push(r); piped.flush(); });
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    if (!stdin.isTTY) {
      // Piped input (scripts, CI): one answer per line.
      pipedLine().then((l) => { process.stdout.write("\n"); resolve(l); });
      return;
    }
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") { process.stdout.write("\n"); process.exit(130); } // Ctrl+C
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u007f" || ch === "\b") {
          if (value) { value = value.slice(0, -1); process.stdout.write("\b \b"); }
          continue;
        }
        if (ch < " ") continue;
        value += ch;
        process.stdout.write(hidden ? "•" : ch);
      }
    };
    stdin.on("data", onData);
  });
}

async function yes(question, def = true) {
  const a = (await ask(`${question} ${def ? "[Y/n]" : "[y/N]"} `)).trim().toLowerCase();
  return a ? a.startsWith("y") : def;
}

/* ---------- running things ---------- */

function run(cmd, args, env = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "inherit", "inherit"], shell: win, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env } });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} failed (exit ${code})`))));
    p.on("error", reject);
  });
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

/* ---------- .env.local ---------- */

function readEnv() {
  if (!fs.existsSync(".env.local")) return {};
  const out = {};
  for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^'(.*)'$/, "$1").replace(/^"(.*)"$/, "$1");
  }
  return out;
}

function writeEnv(env) {
  const lines = [
    "# Made by `npm run setup`. Keep this file private: it holds the admin password.",
    ...Object.entries(env).map(([k, v]) => `${k}='${v}'`),
    "",
  ];
  fs.writeFileSync(".env.local", lines.join("\n"), { mode: 0o600 });
}

async function askPassword() {
  for (;;) {
    const a = await ask("  New admin password (at least 8 characters): ", { hidden: true });
    if (a.length < 8) { say("  Too short. Try again."); continue; }
    if (/['"$`\\]|^\s|\s$/.test(a)) { say("  Please avoid quotes, $, ` and \\, and spaces at the ends."); continue; }
    const b = await ask("  Type it again: ", { hidden: true });
    if (a !== b) { say("  They don't match. Try again."); continue; }
    return a;
  }
}

/* ---------- loading a sealed class list through the app itself ---------- */

async function loadRoster(env) {
  const files = fs.existsSync("roster") ? fs.readdirSync("roster").filter((f) => f.endsWith(".enc")).sort() : [];
  if (!files.length) { say("  No sealed class lists in roster/. Add students later on the admin page."); return; }
  say("  Sealed class lists in this copy:");
  files.forEach((f, i) => say(`    ${i + 1}. ${f.replace(/\.enc$/, "")}`));
  say(`    0. Skip (add students later on the admin page)`);
  const pick = Number((await ask(`  Which one is yours? [0-${files.length}] `)).trim());
  if (!pick || !files[pick - 1]) { say("  Skipped."); return; }
  const text = fs.readFileSync(path.join("roster", files[pick - 1]), "utf8");

  const { unseal } = await import("./lib/roster-crypto.mjs");
  let data;
  for (let tries = 0; !data; tries++) {
    if (tries === 3) { say("  Three wrong tries. Run `npm run setup` again when you have the passphrase."); return; }
    const pass = (await ask("  Passphrase for this list: ", { hidden: true })).trim().toLowerCase();
    try { data = unseal(text, pass); } catch { say("  That passphrase doesn't open it."); }
  }
  say(`  Opened: ${data.teacher}, ${data.courses.length} course(s).`);

  // Start the built app privately for a moment and load the list through its admin API, so the same
  // checks run as when a teacher adds students by hand. Nothing is written to disk in plain text.
  const port = await freePort();
  const child = spawn(process.execPath, ["server.mjs"], {
    env: { ...process.env, ...env, PORT: String(port), NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    let cookie = "";
    for (let i = 0; i < 120 && !cookie; i++) {
      await new Promise((r) => setTimeout(r, 500));
      if (child.exitCode !== null) throw new Error(`The app stopped while starting:\n${stderr}`);
      const r = await fetch(base + "/api/admin/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: env.ADMIN_PASSWORD }) }).catch(() => null);
      if (r?.ok) cookie = r.headers.get("set-cookie").split(";")[0];
      else if (r && r.status !== 503) throw new Error(`Could not sign in to the app (${r.status}).`);
    }
    if (!cookie) throw new Error("The app did not start within a minute.");
    const call = async (p, method, body) => {
      const r = await fetch(base + p, { method, headers: { "content-type": "application/json", cookie }, body: body && JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `${method} ${p} failed (${r.status})`);
      return j;
    };
    const existing = await call("/api/admin/courses", "GET");
    for (const c of data.courses) {
      let id = existing.find((e) => e.name === c.name)?.id;
      if (!id) id = (await call("/api/admin/courses", "POST", { name: c.name, code: c.code })).id;
      await call(`/api/admin/courses/${id}/students`, "POST", { students: c.students });
      say(`  ✓ ${c.name}: ${c.students.length} students`);
    }
  } finally {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once("exit", r)));
  }
}

/* ---------- main ---------- */

say(bold("\nExam server setup\n"));
const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 20 || (maj === 20 && min < 11)) die(`Node.js ${process.versions.node} is too old. Install Node.js 20.11 or newer (the LTS from nodejs.org) and run this again.`);

step(1, "Installing packages (first time takes a few minutes)");
if (fs.existsSync("node_modules/next") && !(await yes("  Packages are already installed. Reinstall?", false))) say("  Kept.");
else await run(win ? "npm.cmd" : "npm", [fs.existsSync("package-lock.json") ? "ci" : "install", "--no-audit", "--no-fund"]).catch((e) => die(`${e.message}\n    Check the internet connection and try again.`));

step(2, "Admin password");
const env = readEnv();
if (env.ADMIN_PASSWORD && !(await yes("  An admin password is already set. Change it?", false))) say("  Kept.");
else env.ADMIN_PASSWORD = await askPassword();
if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) env.SESSION_SECRET = crypto.randomBytes(32).toString("base64url");
writeEnv(env);
say("  Saved in .env.local (private to this computer).");

step(3, "Building the app (a minute or two)");
await run(process.execPath, ["node_modules/next/dist/bin/next", "build"]).catch((e) => die(e.message));

step(4, "Your class list");
await loadRoster(env).catch((e) => die(e.message));

say(`
${bold("All set.")}

  Start the exam server:   npm start
     or double-click:      start-windows.bat  (Windows)   ·   start-linux.sh  (Linux)   ·   start-mac.command  (Mac)

  It prints the address students type into Chrome, like http://192.168.1.20:3000
  Admin page:              http://localhost:3000/admin
`);
process.exit(0);
