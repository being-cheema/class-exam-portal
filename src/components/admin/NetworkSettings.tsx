"use client";

import { useEffect, useState } from "react";
import { api, type Notify } from "./common";

type Net = { name: string; address: string; cidr: string };

/**
 * Which computers may open the student page. The server runs on a lab computer, so students reach it over the
 * lab's Wi-Fi or Ethernet; restricting to that network keeps anyone on another network (e.g. a phone hotspot
 * bridged in) out. Shared by every course and test.
 */
export default function NetworkSettings({ ip, notify }: { ip: string; notify: Notify }) {
  const [ips, setIps] = useState("");
  const [loaded, setLoaded] = useState("");
  const [nets, setNets] = useState<Net[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    api<{ allowedIps: string[] }>("/api/admin/settings")
      .then((s) => { setIps(s.allowedIps.join("\n")); setLoaded(s.allowedIps.join("\n")); })
      .catch((e) => setErr((e as Error).message));
    api<{ networks?: Net[] }>("/api/admin/session")
      .then((s) => setNets(s.networks ?? []))
      .catch(() => { /* session already gated by AdminShell */ });
  }, []);

  const list = ips.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

  async function save(next = list) {
    setErr("");
    try {
      const s = await api<{ allowedIps: string[] }>("/api/admin/settings", { method: "PUT", body: JSON.stringify({ allowedIps: next }) });
      setIps(s.allowedIps.join("\n"));
      setLoaded(s.allowedIps.join("\n"));
      notify(s.allowedIps.length ? "Network saved" : "Any network can open the student page");
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <section className="card pad stack gap-16">
      <div className="row between wrap gap-12">
        <h3>Lab network</h3>
        <span className={`pill ${loaded.trim() ? "solid" : ""}`}>{loaded.trim() ? "Restricted to the lab network" : "Any computer that can reach this server"}</span>
      </div>
      <p className="small muted">
        The student page opens only from these addresses or ranges, one per line (for example <span className="mono">192.168.1.0/24</span>).
        Leave empty to allow any computer that can reach this server. This applies to every course. The admin pages are not restricted.
      </p>
      {nets.map((n) => (
        <div key={n.cidr + n.name} className="note row gap-12 wrap">
          <span className="grow">
            This server is on <b className="mono">{n.cidr}</b> <span className="muted">({n.name}, address {n.address})</span>
          </span>
          {!list.includes(n.cidr) && (
            <button className="btn sm" onClick={() => save([n.cidr])}>Allow only this lab network</button>
          )}
        </div>
      ))}
      {ip && <p className="small muted">You are opening this page from <span className="mono">{ip}</span>.</p>}
      <textarea className="textarea mono" rows={4} value={ips} onChange={(e) => setIps(e.target.value)} placeholder="No restriction" />
      {err && <p className="error">{err}</p>}
      <div className="row gap-12" style={{ justifyContent: "flex-end" }}>
        {loaded.trim() && <button className="btn ghost" onClick={() => save([])}>Remove restriction</button>}
        <button className="btn" onClick={() => save()} disabled={ips === loaded}>Save network</button>
      </div>
    </section>
  );
}
