"use client";

import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { AI, AUDITOR, HI, api, health } from "@/lib/api";

type Status = {
  agents: Array<{ id: string; role: string }>;
  killSwitch: { active: boolean };
};
type Messages = { messages: Array<{ message_id: string; sender_id: string; receiver_id: string; message_type: string; requested_action: string }> };

export default function ActivityPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<Messages | null>(null);
  const [healthMap, setHealthMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    api<Status>("/v1/platform/status").then(setStatus).catch(() => undefined);
    api<Messages>("/v1/platform/messages").then(setMessages).catch(() => undefined);
    Promise.all([
      health(HI).then((ok) => ["hi_agent", ok] as const),
      health(AI).then((ok) => ["ai_agent", ok] as const),
      health("http://localhost:8788").then((ok) => ["governance", ok] as const),
      health(AUDITOR).then((ok) => ["auditor", ok] as const),
    ]).then((entries) => setHealthMap(Object.fromEntries(entries)));
  }, []);

  return (
    <Shell>
      <h1>Agent communication</h1>
      <div className="grid">
        {(status?.agents ?? []).map((agent) => (
          <div className="card" key={agent.id}>
            <div className="muted">{agent.role}</div>
            <div className="stat" style={{ fontSize: 18 }}>{healthMap[agent.id] ? "online" : "offline"}</div>
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Validated messages</h2>
        <table>
          <thead><tr><th>From</th><th>To</th><th>Type</th><th>Action</th></tr></thead>
          <tbody>
            {messages?.messages.map((item) => (
              <tr key={item.message_id}>
                <td>{item.sender_id}</td>
                <td>{item.receiver_id}</td>
                <td>{item.message_type}</td>
                <td>{item.requested_action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Shell>
  );
}
