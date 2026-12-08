import os from "node:os";

/** The server's own networks (Wi-Fi / Ethernet) as CIDR ranges, e.g. 192.168.1.0/24. */
export function serverNetworks(): { name: string; address: string; cidr: string }[] {
  const out: { name: string; address: string; cidr: string }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal || a.address.startsWith("169.254.") || !a.cidr) continue;
      const [addr, bits] = a.cidr.split("/");
      const n = Number(bits);
      const ip = addr.split(".").reduce((acc, p) => (acc << 8) + Number(p), 0) >>> 0;
      const mask = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0;
      const base = ip & mask;
      const net = [24, 16, 8, 0].map((s) => (base >>> s) & 255).join(".");
      out.push({ name, address: a.address, cidr: `${net}/${n}` });
    }
  }
  return out;
}
