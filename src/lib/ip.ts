/** The student's IP. server.mjs sets x-real-ip from the connection itself and drops anything the browser sent, so it cannot be spoofed. */
export function clientIp(h: Headers): string {
  const real = h.get("x-real-ip");
  if (real) return real.trim();
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim();
}

function parseIp(ip: string): { bits: number; value: bigint } | null {
  ip = ip.trim();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts.some((p) => p > 255)) return null;
    return { bits: 32, value: parts.reduce((acc, p) => (acc << BigInt(8)) + BigInt(p), BigInt(0)) };
  }
  if (!ip.includes(":")) return null;
  const [head, tail] = ip.split("::");
  if (ip.split("::").length > 2) return null;
  const h = head ? head.split(":") : [];
  const t = tail !== undefined ? (tail ? tail.split(":") : []) : [];
  const groups = tail !== undefined ? [...h, ...Array(8 - h.length - t.length).fill("0"), ...t] : h;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null;
  return { bits: 128, value: groups.reduce((acc, g) => (acc << BigInt(16)) + BigInt(parseInt(g, 16)), BigInt(0)) };
}

/** Entry forms: "1.2.3.4", "1.2.3.0/24", "2001:db8::/48", or "*" for anywhere. */
export function ipMatches(ip: string, entry: string): boolean {
  entry = entry.trim();
  if (!entry) return false;
  if (entry === "*") return true;
  const [addr, prefixStr] = entry.split("/");
  const a = parseIp(ip);
  const b = parseIp(addr);
  if (!a || !b || a.bits !== b.bits) return false;
  const prefix = prefixStr === undefined ? b.bits : Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > b.bits) return false;
  const shift = BigInt(b.bits - prefix);
  return a.value >> shift === b.value >> shift;
}

export function isValidEntry(entry: string): boolean {
  entry = entry.trim();
  if (entry === "*") return true;
  const [addr, prefixStr] = entry.split("/");
  const p = parseIp(addr);
  if (!p) return false;
  if (prefixStr === undefined) return true;
  const n = Number(prefixStr);
  return Number.isInteger(n) && n >= 0 && n <= p.bits;
}

/** An empty list means "no restriction". */
export function ipAllowed(ip: string, list: string[]): boolean {
  if (list.length === 0) return true;
  return list.some((e) => ipMatches(ip, e));
}
