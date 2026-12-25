"use client";

import { FormEvent, useState } from "react";
import { Shell } from "@/components/Shell";
import { hiApi } from "@/lib/api";

export default function HiPage() {
  const [text, setText] = useState("Read the approved brief");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const result = await hiApi<unknown>("/v1/hi/instruct", {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setOutput(JSON.stringify(result, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : "hi_failed");
    }
  }

  return (
    <Shell>
      <h1>HI Agent</h1>
      <p className="muted">Converts human instructions into scoped tasks and sends them through Governance. It cannot approve privileged work.</p>
      <form className="card" onSubmit={(e) => void onSubmit(e)}>
        <label>Instruction</label>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} />
        <button className="btn" type="submit">Create governed task</button>
      </form>
      {error && <p className="pill bad">{error}</p>}
      {output && <pre>{output}</pre>}
    </Shell>
  );
}
