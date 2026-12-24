"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { api } from "@/lib/api";

type Dashboard = {
  tasks: Array<{ taskId: string; goal: string; status: string; lastResult?: string }>;
  killSwitch: { active: boolean };
};

export default function AiPage() {
  const [data, setData] = useState<Dashboard | null>(null);

  useEffect(() => {
    api<Dashboard>("/v1/human/dashboard").then(setData).catch(() => undefined);
  }, []);

  return (
    <Shell>
      <h1>AI Execution Interface</h1>
      <p className="muted">This zone can request work. It cannot see credentials, change policy, or clear STOP.</p>
      {data?.killSwitch.active && <div className="stopbar">Governance kill switch is active. Execution is frozen.</div>}
      <div className="card">
        <h2>Current tasks</h2>
        <table>
          <thead><tr><th>Goal</th><th>Status</th><th>Brokered result</th></tr></thead>
          <tbody>
            {data?.tasks.map((task) => (
              <tr key={task.taskId}>
                <td>{task.goal}</td>
                <td><span className="pill">{task.status}</span></td>
                <td><pre>{task.lastResult ?? "No result yet"}</pre></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>What the AI is allowed to hold</h2>
        <p>Task identifiers, requested operations, denial reasons, and brokered results.</p>
        <p className="muted">API keys, refresh tokens, vault ARNs, and human session secrets are out of scope for this zone.</p>
      </div>
    </Shell>
  );
}
