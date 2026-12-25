"use client";

import { useEffect, useRef, useState } from "react";
import { Shell } from "@/components/Shell";
import { api, getToken } from "@/lib/api";

type Dashboard = {
  tasks: Array<{ taskId: string; goal: string; status: string; lastResult?: string }>;
  killSwitch: { active: boolean };
};

type Message = {
  role: "user" | "assistant";
  content: string;
};

export default function AiPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [error, setError] = useState("");

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    api<Dashboard>("/v1/human/dashboard").then(setData).catch(() => undefined);
  }, []);

  async function processAudio(blob: Blob) {
    setBusy(true);
    setError("");
    setStatus("Transcribing with local Whisper...");

    try {
      const form = new FormData();
      form.append("audio", blob, "recording.webm");
      form.append("messages", JSON.stringify(messages.slice(-10)));

      const headers = new Headers();
      const token = getToken();
      if (token) headers.set("authorization", `Bearer ${token}`);

      setStatus("Sending transcript to local Qwen...");

      const response = await fetch("/api/voice", {
        method: "POST",
        headers,
        body: form,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error ?? `voice_request_failed_${response.status}`);
      }

      setMessages((current) => [
        ...current,
        { role: "user", content: result.transcript },
        { role: "assistant", content: result.reply },
      ]);

      setStatus(`Answered locally using ${result.model}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "voice_processing_failed";
      setError(message);
      setStatus("Voice request failed");
    } finally {
      setBusy(false);
    }
  }

  async function startRecording() {
    setError("");

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is not supported by this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "";

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size > 0) void processAudio(blob);
        else setStatus("No audio was recorded");
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setStatus("Listening... Speak now, then press Stop.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "microphone_access_failed");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
      setRecording(false);
      setStatus("Processing your recording...");
    }
  }

  function clearConversation() {
    setMessages([]);
    setError("");
    setStatus("Conversation cleared");
  }

  return (
    <Shell>
      <h1>Local AI Voice Assistant</h1>
      <p className="muted">
        Speak naturally. Whisper transcribes locally and Qwen responds through Ollama.
        No OpenAI API is used.
      </p>

      {data?.killSwitch.active && (
        <div className="stopbar">
          Governance kill switch is active. Platform execution is frozen.
          Voice conversation remains separate from governed execution.
        </div>
      )}

      <div className="card voice-card">
        <div className="voice-heading">
          <div>
            <h2>Voice conversation</h2>
            <p className="muted">Local microphone → Whisper → Qwen 2.5 7B</p>
          </div>
          <span className="pill good">LOCAL</span>
        </div>

        <div className="voice-controls">
          {!recording ? (
            <button
              className="btn voice-button"
              onClick={() => void startRecording()}
              disabled={busy}
            >
              🎙 Start speaking
            </button>
          ) : (
            <button className="btn danger voice-button" onClick={stopRecording}>
              ■ Stop recording
            </button>
          )}

          <button
            className="btn secondary"
            onClick={clearConversation}
            disabled={busy || recording}
          >
            Clear conversation
          </button>
        </div>

        <p className="muted voice-status">{status}</p>

        {error && <p className="pill bad">{error}</p>}

        <div className="conversation">
          {messages.length === 0 ? (
            <p className="muted">
              Your conversation will appear here. Press Start speaking and ask your
              local assistant something.
            </p>
          ) : (
            messages.map((message, index) => (
              <div className={`message ${message.role}`} key={index}>
                <strong>{message.role === "user" ? "You" : "HIAI Assistant"}</strong>
                <p>{message.content}</p>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>Current platform tasks</h2>
        <table>
          <thead>
            <tr><th>Goal</th><th>Status</th><th>Brokered result</th></tr>
          </thead>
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
        <h2>Security boundary</h2>
        <p>
          Voice chat is for conversation only. It cannot approve operations,
          change Governance policy, or clear the emergency kill switch.
        </p>
        <p className="muted">
          Platform actions must continue through the authorized HIAI workflow.
          Credentials and vault secrets are not sent to the local chat model.
        </p>
      </div>
    </Shell>
  );
}
