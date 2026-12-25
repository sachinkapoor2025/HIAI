"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { api } from "@/lib/api";

type DevStatus = {
  cycle: { state: string; reason?: string; consecutiveFailures: number };
  budget: { modelUsed: number; modelLimit: number; testsUsed: number; testLimit: number };
  health: Record<string, boolean>;
  tasks: Array<{ taskId: string; title: string; status: string; assignee: string; sensitive: boolean }>;
  approvals: Array<{ approvalId: string; taskId: string; requestHash: string; reason: string }>;
  pullRequests: Array<{ prId: string; title: string; branch: string; status: string }>;
  findings: Array<{ findingId: string; title: string; severity: string }>;
};

export default function DevelopmentPage() {
  const [data, setData] = useState<DevStatus | null>(null);
  const [error, setError] = useState("");

  async function refresh() {
    try {
      setData(await api<DevStatus>("/v1/human/dev/status"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "development_status_failed");
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function control(path: string) {
    try {
      await api(path, { method: "POST", body: JSON.stringify({ reason: "human_dashboard" }) });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "development_control_failed");
    }
  }

  async function decide(approvalId: string, requestHash: string, decision: "approve" | "reject") {
    try {
      await api(`/v1/human/dev/approvals/${approvalId}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, requestHash, reason: "human_dashboard" }),
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "development_approval_failed");
    }
  }

  return (
    <Shell>
      <h1>Development Orchestrator</h1>
      <p className="muted">
        Controlled improvement cycle. Starts paused. Governance assigns work, Auditor reviews, and sensitive changes wait for MFA human approval.
        Pull requests are proposals only. Nothing is merged or deployed automatically.
      </p>
      {error && <p className="pill bad">{error}</p>}
      <div className="grid">
        <div className="card"><div className="muted">Cycle</div><div className="stat" style={{ fontSize: 18 }}>{data?.cycle.state ?? "—"}</div></div>
        <div className="card"><div className="muted">Failures</div><div className="stat">{data?.cycle.consecutiveFailures ?? 0}</div></div>
        <div className="card"><div className="muted">Model budget</div><div className="stat" style={{ fontSize: 18 }}>{data ? `${data.budget.modelUsed}/${data.budget.modelLimit}` : "—"}</div></div>
        <div className="card"><div className="muted">Test budget</div><div className="stat" style={{ fontSize: 18 }}>{data ? `${data.budget.testsUsed}/${data.budget.testLimit}` : "—"}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <button className="btn secondary" onClick={() => void control("/v1/human/dev/pause")}>Pause</button>
        <button className="btn" onClick={() => void control("/v1/human/dev/resume")}>Resume</button>
        <button className="btn danger" onClick={() => void control("/v1/human/dev/stop")}>Stop</button>
      </div>
      <div className="card">
        <h2>Agent health</h2>
        <p className="muted">
          HI {data?.health.hi_agent ? "online" : "offline"} · AI {data?.health.ai_agent ? "online" : "offline"} · Governance {data?.health.governance ? "online" : "offline"} · Auditor {data?.health.auditor ? "online" : "offline"}
        </p>
      </div>
      <div className="card">
        <h2>Pending human approvals</h2>
        <table>
          <thead><tr><th>Task</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            {data?.approvals.map((item) => (
              <tr key={item.approvalId}>
                <td>{item.taskId}</td>
                <td>{item.reason}</td>
                <td className="row">
                  <button className="btn" onClick={() => void decide(item.approvalId, item.requestHash, "approve")}>Approve</button>
                  <button className="btn secondary" onClick={() => void decide(item.approvalId, item.requestHash, "reject")}>Reject</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Improvement tasks</h2>
        <table>
          <thead><tr><th>Title</th><th>Assignee</th><th>Status</th><th>Sensitive</th></tr></thead>
          <tbody>
            {data?.tasks.map((task) => (
              <tr key={task.taskId}>
                <td>{task.title}</td>
                <td>{task.assignee}</td>
                <td>{task.status}</td>
                <td>{task.sensitive ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h2>Findings and PR proposals</h2>
        <table>
          <thead><tr><th>Finding</th><th>Severity</th></tr></thead>
          <tbody>
            {data?.findings.map((item) => (
              <tr key={item.findingId}><td>{item.title}</td><td>{item.severity}</td></tr>
            ))}
          </tbody>
        </table>
        <table>
          <thead><tr><th>PR proposal</th><th>Branch</th><th>Status</th></tr></thead>
          <tbody>
            {data?.pullRequests.map((item) => (
              <tr key={item.prId}><td>{item.title}</td><td>{item.branch}</td><td>{item.status}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
