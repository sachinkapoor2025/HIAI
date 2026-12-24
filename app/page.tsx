"use client";

import { FormEvent, useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { api } from "@/lib/api";

type Dashboard = {
  killSwitch: { active: boolean; reason?: string };
  agents: Array<{ agentId: string; status: string }>;
  tasks: Array<{ taskId: string; goal: string; status: string; lastResult?: string }>;
  approvals: Array<{ approvalId: string; operation: string; resource: string; status: string; preview: string; risk: string }>;
  connections: Array<{ connectionId: string; displayName: string; provider: string; status: string }>;
  audit: Array<{ eventId: string; ts: string; operation?: string; decision?: string; executionStatus?: string }>;
};

export default function HumanPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [goal, setGoal] = useState("Read the approved brief");
  const [error, setError] = useState("");
  const [provider, setProvider] = useState("google-drive");
  const [secret, setSecret] = useState("");

  async function refresh() {
    try {
      setData(await api<Dashboard>("/v1/human/dashboard"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "load_failed");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function createTask(event: FormEvent) {
    event.preventDefault();
    const task = await api<{ taskId: string }>("/v1/human/tasks", {
      method: "POST",
      body: JSON.stringify({
        goal,
        allowedOperations: ["document.read"],
        allowedResources: ["approved/welcome.txt"],
      }),
    });
    await api(`/v1/human/tasks/${task.taskId}/dispatch`, { method: "POST", body: "{}" });
    await refresh();
  }

  async function stop() {
    await api("/v1/human/kill-switch", { method: "POST", body: JSON.stringify({ reason: "operator_emergency_stop" }) });
    await refresh();
  }

  async function connect(event: FormEvent) {
    event.preventDefault();
    await api("/v1/human/connections", {
      method: "POST",
      body: JSON.stringify({ provider, displayName: provider, secret }),
    });
    setSecret("");
    await refresh();
  }

  async function decide(id: string, decision: "approve" | "reject") {
    await api(`/v1/human/approvals/${id}/decide`, { method: "POST", body: JSON.stringify({ decision }) });
    await refresh();
  }

  return (
    <Shell>
      <div className="top">
        <div>
          <h1>Human Interface</h1>
          <p className="muted">You authorize work. Governance enforces it. AI never receives permanent credentials.</p>
        </div>
        <button className="btn danger" onClick={() => void stop()}>Emergency STOP</button>
      </div>
      {error && <p className="pill bad">{error}</p>}
      {data?.killSwitch.active ? (
        <div className="stopbar">Kill switch is active. New AI operations are blocked. {data.killSwitch.reason}</div>
      ) : (
        <div className="okbar">Governance is enforcing default-deny. Kill switch is clear.</div>
      )}
      <div className="grid">
        <div className="card"><div className="muted">Agents</div><div className="stat">{data?.agents.length ?? 0}</div></div>
        <div className="card"><div className="muted">Tasks</div><div className="stat">{data?.tasks.length ?? 0}</div></div>
        <div className="card"><div className="muted">Pending approvals</div><div className="stat">{data?.approvals.filter((a) => a.status === "pending").length ?? 0}</div></div>
        <div className="card"><div className="muted">Connections</div><div className="stat">{data?.connections.length ?? 0}</div></div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "1.2fr 1fr" }}>
        <form className="card" onSubmit={(e) => void createTask(e)}>
          <h2>Create authorized task</h2>
          <label>Goal</label>
          <input value={goal} onChange={(e) => setGoal(e.target.value)} />
          <p className="muted">Scope locked to document.read on approved/welcome.txt. Dispatch asks Governance to broker the read.</p>
          <button className="btn" type="submit" disabled={data?.killSwitch.active}>Create and dispatch</button>
        </form>
        <form className="card" onSubmit={(e) => void connect(e)}>
          <h2>Connect a service</h2>
          <label>Provider</label>
          <input value={provider} onChange={(e) => setProvider(e.target.value)} />
          <label>Permanent credential</label>
          <input value={secret} onChange={(e) => setSecret(e.target.value)} type="password" />
          <p className="muted">The secret is stored in the vault. Dashboards never show it again.</p>
          <button className="btn secondary" type="submit">Store in vault</button>
        </form>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Tasks</h2>
        <table>
          <thead><tr><th>Task</th><th>Status</th><th>Result returned to AI</th></tr></thead>
          <tbody>
            {data?.tasks.map((task) => (
              <tr key={task.taskId}>
                <td>{task.goal}<div className="muted">{task.taskId}</div></td>
                <td><span className="pill">{task.status}</span></td>
                <td><pre>{task.lastResult ?? "—"}</pre></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Pending approvals</h2>
        {data?.approvals.filter((item) => item.status === "pending").map((item) => (
          <div key={item.approvalId} className="row" style={{ marginBottom: 12 }}>
            <div>
              <strong>{item.operation}</strong> on {item.resource}
              <div className="muted">{item.preview}</div>
            </div>
            <button className="btn" onClick={() => void decide(item.approvalId, "approve")}>Approve</button>
            <button className="btn secondary" onClick={() => void decide(item.approvalId, "reject")}>Reject</button>
          </div>
        ))}
      </div>
    </Shell>
  );
}
