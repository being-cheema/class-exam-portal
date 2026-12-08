// One command for teachers: install (if needed) → build (if needed) → start the server.
// Password, class list, everything else happens in the browser at /admin.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
process.chdir(root);
const win = process.platform === "win32";
const say = (s = "") => console.log(s);

function die(msg) {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, {
      stdio: "inherit",
      shell: win,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    });
    p.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(" ")} failed (exit ${code})`))));
    p.on("error", reject);
  });
}

const [maj, min] = process.versions.node.split(".").map(Number);
if (maj < 20 || (maj === 20 && min < 11)) {
  die(`Node.js ${process.versions.node} is too old. Install Node.js 20.11 or newer from nodejs.org`);
}

say("\n  Exam server");
if (!fs.existsSync("node_modules/next")) {
  say("  Installing packages (first time only)…");
  await run(win ? "npm.cmd" : "npm", [fs.existsSync("package-lock.json") ? "ci" : "install", "--no-audit", "--no-fund"]).catch((e) =>
    die(`${e.message}\n    Check the internet connection and try again.`),
  );
}

if (!fs.existsSync(path.join(".next", "BUILD_ID"))) {
  say("  Building the app (first time only)…");
  await run(process.execPath, ["node_modules/next/dist/bin/next", "build"]).catch((e) => die(e.message));
}

say("  Starting…\n");
const child = spawn(process.execPath, ["server.mjs"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
child.on("exit", (code) => process.exit(code ?? 0));
