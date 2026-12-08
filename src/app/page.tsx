import { headers } from "next/headers";
import { examGate } from "@/lib/gate";
import ExamApp from "@/components/ExamApp";

export const dynamic = "force-dynamic";

export default async function Home() {
  const gate = await examGate(await headers());
  if (!gate.ok) {
    return (
      <main className="center-page">
        <div className="entry stack gap-16">
          <div className="mark">E</div>
          <h1>Not available here</h1>
          <p className="muted">Tests can only be taken from the lab network. Connect this computer to the lab Wi-Fi or Ethernet and reload this page.</p>
          <p className="small muted mono">Your address: {gate.ip || "unknown"}</p>
        </div>
      </main>
    );
  }
  return <ExamApp />;
}
