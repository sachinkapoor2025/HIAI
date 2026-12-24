"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { api } from "@/lib/api";

type Gov = {
  policy: { defaultEffect: string; version: string };
  killSwitch: { active: boolean };
  pendingApprovals: number;
  audit: Array<{ eventId: string; ts: string; agentId?: string; operation?: string; decision?: string; executionStatus?: string; metadata?: { reason?: string } }>;
};

export default function GovernancePage() {
  const [data, setData] = useState<Gov | null>(null);

  useEffect(() => {
    api<Gov>("/v1/governance/dashboard").then(setData).catch(() => undefined);
  }, []);

  return (
    <Shell>
      <h1>Governance Layer</h1>
      <p className="muted">Independent deterministic authorization. This view never includes vault secrets.</p>
      <div className="grid">
        <div className="card"><div className="muted">Default effect</div><div className="stat">{data?.policy.defaultEffect ?? "deny"}</div></div>
        <div className="card"><div className="muted">Policy version</div><div className="stat" style={{ fontSize: 18 }}>{data?.policy.version}</div></div>
        <div className="card"><div className="muted">Kill switch</div><div className="stat">{data?.killSwitch.active ? "ACTIVE" : "clear"}</div></div>
        <div className="card"><div className="muted">Pending approvals</div><div className="stat">{data?.pendingApprovals ?? 0}</div></div>
      </div>
      <div className="card">
        <h2>Authorization decisions</h2>
        <table>
          <thead><tr><th>Time</th><th>Operation</th><th>Decision</th><th>Status</th><th>Reason</th></tr></thead>
          <tbody>
            {data?.audit.map((event) => (
              <tr key={event.eventId}>
                <td>{event.ts}</td>
                <td>{event.operation ?? "—"}</td>
                <td>{event.decision ?? "—"}</td>
                <td>{event.executionStatus ?? "—"}</td>
                <td>{event.metadata?.reason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
