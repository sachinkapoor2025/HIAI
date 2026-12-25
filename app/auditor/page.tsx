"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { auditorApi } from "@/lib/api";

type Findings = {
  findings: Array<{ findingId: string; severity: string; title: string; evidence: string }>;
};

export default function AuditorPage() {
  const [data, setData] = useState<Findings | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    auditorApi<Findings>("/v1/auditor/findings")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "auditor_failed"));
  }, []);

  return (
    <Shell>
      <h1>Independent Auditor</h1>
      <p className="muted">Read-only findings. This agent cannot approve, grant permissions, or change policy.</p>
      {error && <p className="pill bad">{error}</p>}
      <div className="card">
        <table>
          <thead><tr><th>Severity</th><th>Finding</th><th>Evidence</th></tr></thead>
          <tbody>
            {data?.findings.map((item) => (
              <tr key={item.findingId}>
                <td>{item.severity}</td>
                <td>{item.title}</td>
                <td>{item.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
