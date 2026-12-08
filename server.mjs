// The exam server for a lab: run `npm start` on the teacher's computer.
// First-time password + class list happen in the browser at /admin.
// Students on the same network open the address printed below.
import http from "node:http";
import os from "node:os";
import next from "next";

const port = Number(process.env.PORT) || 3000;
const app = next({ dev: false, hostname: "0.0.0.0", port });
const handle = app.getRequestHandler();

/** This computer's addresses on the local network (Wi-Fi / Ethernet), best first. */
export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      if (a.address.startsWith("169.254.")) continue; // no DHCP answer: not a usable network
      const virtual = /vmnet|vbox|virtualbox|docker|veth|br-|utun|tailscale|zerotier|hyper-v|vethernet|wsl/i.test(name);
      out.push({ name, address: a.address, virtual });
    }
  }
  return out.sort((x, y) => Number(x.virtual) - Number(y.virtual));
}

await app.prepare();

const server = http.createServer((req, res) => {
  // The real address of the student's computer, from the connection itself. Anything a browser sends in
  // X-Forwarded-For / X-Real-IP is thrown away, so the lab-network restriction cannot be faked.
  const ip = (req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  delete req.headers["x-forwarded-for"];
  req.headers["x-real-ip"] = ip === "::1" ? "127.0.0.1" : ip;
  handle(req, res);
});
server.keepAliveTimeout = 65_000;

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`\n  Port ${port} is already in use. Is the exam server already running in another window?`);
    console.error(`  To use another port:  PORT=3001 npm start   (Windows: set PORT=3001 && npm start)\n`);
  } else console.error(e);
  process.exit(1);
});

server.listen(port, "0.0.0.0", () => {
  const lan = lanAddresses();
  const line = "─".repeat(64);
  console.log(`\n${line}\n  Exam server is running.\n`);
  if (lan.length) {
    const [best, ...others] = lan;
    console.log(`  Students open:   http://${best.address}:${port}`);
    console.log(`  Teacher (admin): http://${best.address}:${port}/admin   or   http://localhost:${port}/admin`);
    if (others.length) {
      console.log(`\n  This computer is on more than one network. If students cannot connect, try:`);
      for (const o of others) console.log(`                   http://${o.address}:${port}   (${o.name})`);
    }
  } else {
    console.log(`  No network connection found: only this computer can open it.`);
    console.log(`  Admin: http://localhost:${port}/admin`);
  }
  console.log(`\n  First time? Open the admin address above — set the password (and class list) in the browser.`);
  if (process.env.ALLOW_TEST_HOOKS === "1") console.log(`\n  !! Test hooks are ON (ALLOW_TEST_HOOKS=1). Never use this during a real exam.`);
  console.log(`\n  Keep this window open during the exam. Press Ctrl+C to stop.\n${line}\n`);
});

// Stop cleanly so the database finishes its last write.
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    console.log("\n  Stopping the exam server…");
    server.close();
    globalThis.__examShutdown?.().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
