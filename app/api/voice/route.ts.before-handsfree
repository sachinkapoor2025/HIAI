import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const OLLAMA_URL = (process.env.OLLAMA_URL ?? "http://127.0.0.1:11434").replace(/\/$/, "");
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen2.5:7b";
const WHISPER = process.env.WHISPER_BIN ?? "/opt/homebrew/bin/whisper-cli";
const FFMPEG = process.env.FFMPEG_BIN ?? "/opt/homebrew/bin/ffmpeg";
const WHISPER_MODEL =
  process.env.WHISPER_MODEL ??
  path.join(process.cwd(), "models/whisper/ggml-base.en.bin");

type ChatMessage = { role: "user" | "assistant"; content: string };

export async function POST(request: Request) {
  let directory: string | undefined;

  try {
    const form = await request.formData();
    const audio = form.get("audio");
    const historyText = form.get("messages");

    if (!(audio instanceof File) || audio.size === 0) {
      return Response.json({ error: "audio_required" }, { status: 400 });
    }

    if (audio.size > 25 * 1024 * 1024) {
      return Response.json({ error: "audio_too_large_max_25mb" }, { status: 413 });
    }

    if (!existsSync(WHISPER_MODEL) || !existsSync(WHISPER) || !existsSync(FFMPEG)) {
      return Response.json({ error: "local_voice_tools_or_model_not_found" }, { status: 500 });
    }

    let history: ChatMessage[] = [];
    if (typeof historyText === "string") {
      const parsed: unknown = JSON.parse(historyText);
      if (Array.isArray(parsed)) {
        history = parsed
          .filter(
            (item): item is ChatMessage =>
              item &&
              (item.role === "user" || item.role === "assistant") &&
              typeof item.content === "string",
          )
          .slice(-10)
          .map((item) => ({ role: item.role, content: item.content.slice(0, 4000) }));
      }
    }

    directory = await mkdtemp(path.join(os.tmpdir(), "hiai-voice-"));
    const inputPath = path.join(directory, "recording.webm");
    const wavPath = path.join(directory, "recording.wav");

    await writeFile(inputPath, Buffer.from(await audio.arrayBuffer()));

    await execFileAsync(
      FFMPEG,
      ["-y", "-i", inputPath, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wavPath],
      { timeout: 60000, maxBuffer: 2 * 1024 * 1024 },
    );

    const transcription = await execFileAsync(
      WHISPER,
      ["-m", WHISPER_MODEL, "-f", wavPath, "-l", "en", "-nt"],
      { timeout: 120000, maxBuffer: 5 * 1024 * 1024 },
    );

    const transcript = transcription.stdout.trim();

    if (!transcript) {
      return Response.json({ error: "no_speech_detected" }, { status: 422 });
    }

    const ollamaResponse = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        messages: [
          {
            role: "system",
            content:
              "You are the local HIAI voice assistant. Be helpful, natural and concise. " +
              "You may explain and discuss tasks, but you cannot approve actions, change Governance policy, " +
              "disable the kill switch, or claim to have executed an action. " +
              "If a user requests an operation on the HIAI platform, explain that it must be submitted " +
              "through the authorized HIAI workflow.",
          },
          ...history,
          { role: "user", content: transcript },
        ],
        options: { temperature: 0.6 },
      }),
      signal: AbortSignal.timeout(120000),
    });

    if (!ollamaResponse.ok) {
      throw new Error(`ollama_http_error_${ollamaResponse.status}`);
    }

    const result = (await ollamaResponse.json()) as {
      message?: { content?: string };
    };

    const reply = result.message?.content?.trim();

    if (!reply) {
      throw new Error("ollama_empty_response");
    }

    return Response.json({
      transcript,
      reply,
      provider: "ollama",
      model: OLLAMA_MODEL,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "voice_processing_failed";
    console.error("HIAI voice error:", detail);
    return Response.json({ error: detail }, { status: 500 });
  } finally {
    if (directory) {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
