import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Secret, TOTP } from "otpauth";
import {
  evaluatePolicy,
  executeBrokeredOperation,
  hashArgs,
  humanMayDecideApproval,
  newId,
  redactValue,
} from "../../../packages/governance-core/src/index.ts";
import type { ApprovalRecord, AuditEvent, TaskRecord } from "../../../packages/governance-core/src/types.ts";
import { validateMessage } from "../../../packages/protocol/src/validate.ts";
import type { AgentMessage } from "../../../packages/protocol/src/types.ts";
import { capabilityUsable } from "../../../packages/local-runtime/src/capabilities.ts";
import { analyzeAudit } from "../../../packages/local-runtime/src/auditor.ts";
import { loadStore, saveStore, type LocalStore } from "./store.ts";

const PORT = Number(process.env.GOVERNANCE_PORT ?? 8788);
const SESSION_KEY = process.env.SESSION_SIGNING_KEY ?? "local-dev-only-change-me";
const ORIGIN = process.env.ALLOWED_ORIGIN ?? "http://localhost:3000";

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": ORIGIN,
    "access-control-allow-headers": "content-type,authorization,x-agent-id,x-sender-id",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function hashPassword(password: string, salt = randomBytes(16).toString("hex")): string {
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  return prev.length === next.length && timingSafeEqual(prev, next);
}

function signSession(payload: { humanId: string; mfa: boolean; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", SESSION_KEY).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function readSession(header?: string): { humanId: string; mfa: boolean; exp: number } | null {
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", SESSION_KEY).update(body).digest("base64url");
  if (expected !== sig) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
    humanId: string;
    mfa: boolean;
    exp: number;
  };
  if (payload.exp < Date.now()) return null;
  return payload;
}

function audit(store: LocalStore, event: Omit<AuditEvent, "eventId" | "ts">) {
  store.audit.unshift({
    eventId: newId("evt"),
    ts: new Date().toISOString(),
    ...event,
    metadata: redactValue(event.metadata ?? {}) as Record<string, unknown>,
  });
}

function requireHuman(req: IncomingMessage, store: LocalStore, mfa = true) {
  const session = readSession(req.headers.authorization);
  if (!session) return null;
  const live = store.sessions[session.humanId];
  if (!live || live.exp < Date.now()) return null;
  if (mfa && !session.mfa) return null;
  return session;
}

async function handleAiExecute(store: LocalStore, agentId: string, body: Record<string, unknown>) {
  const taskId = String(body.taskId ?? "");
  const operation = String(body.operation ?? "");
  const resource = String(body.resource ?? "");
  const args = (body.args as Record<string, unknown>) ?? {};
  const nonce = String(body.nonce ?? "");
  const capabilityId = String(body.capabilityId ?? "");
  if (capabilityId) {
    const capability = store.capabilities.find((item) => item.capabilityId === capabilityId) ?? null;
    const usable = capabilityUsable(capability);
    if (!usable.ok) {
      audit(store, {
        agentId,
        taskId,
        operation,
        resource,
        decision: "deny",
        executionStatus: "blocked",
        metadata: { reason: usable.reason },
      });
      await saveStore(store);
      return { status: 403, body: { decision: "deny", reason: usable.reason } };
    }
  }
  const task = store.tasks.find((item) => item.taskId === taskId) ?? null;
  const agent = store.agents.find((item) => item.agentId === agentId) ?? null;
  const approval =
    store.approvals.find(
      (item) =>
        item.taskId === taskId &&
        item.operation === operation &&
        item.resource === resource &&
        item.argsHash === hashArgs(args) &&
        item.status === "approved",
    ) ?? null;

  const decision = evaluatePolicy({
    actorKind: "agent",
    actorId: agentId,
    humanId: task?.humanId ?? "",
    agentId,
    task,
    agent,
    operation,
    resource,
    args,
    approval,
    killSwitch: store.killSwitch,
    nonceSeen: !nonce || store.nonces.includes(nonce),
    storeAvailable: true,
    now: new Date(),
  });

  if (nonce) store.nonces.push(nonce);

  audit(store, {
    humanId: task?.humanId,
    agentId,
    taskId,
    operation,
    resource,
    decision: decision.decision,
    policyVersion: decision.policyVersion,
    approvalId: approval?.approvalId,
    executionStatus: decision.decision === "allow" ? "authorized" : "blocked",
    metadata: { reason: decision.reason },
  });

  if (decision.decision === "require_approval" && task) {
    const pending: ApprovalRecord = {
      approvalId: newId("appr"),
      taskId,
      operation,
      resource,
      argsHash: hashArgs(args),
      risk: decision.risk,
      reason: String(body.reason ?? "AI requested a controlled write"),
      impact: "The approved resource will change.",
      reversibility: "reversible",
      preview: JSON.stringify(redactValue(args)),
      status: "pending",
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    store.approvals.unshift(pending);
    task.status = "awaiting_approval";
    await saveStore(store);
    return { status: 202, body: { decision: decision.decision, reason: decision.reason, approvalId: pending.approvalId } };
  }

  if (decision.decision !== "allow") {
    await saveStore(store);
    return { status: 403, body: { decision: "deny", reason: decision.reason } };
  }

  const capability = {
    capabilityId: newId("cap"),
    taskId,
    agentId,
    operation,
    resource,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  store.capabilities.unshift(capability);

  const result = await executeBrokeredOperation({
    operation,
    resource,
    args,
    documents: {
      read: async (key) => store.documents[key] ?? null,
      write: async (key, content) => {
        store.documents[key] = content;
      },
    },
    vault: {
      getSecret: async (connectionId) => store.vault[connectionId] ?? null,
    },
  });

  audit(store, {
    humanId: task?.humanId,
    agentId,
    taskId,
    operation,
    resource,
    decision: "allow",
    executionStatus: result.ok ? "executed" : "failed",
    metadata: { brokerError: result.error },
  });
  await saveStore(store);
  return {
    status: result.ok ? 200 : 500,
    body: result.ok ? { decision: "allow", result: { content: result.content } } : { decision: "deny", reason: result.error },
  };
}

async function dispatchTask(store: LocalStore, task: TaskRecord) {
  if (store.killSwitch.active) {
    task.status = "stopped";
    return { decision: "deny", reason: "kill_switch_active" };
  }
  task.status = "running";
  await saveStore(store);

  const aiUrl = process.env.AI_AGENT_URL ?? "http://127.0.0.1:8791";
  try {
    const aiResponse = await fetch(`${aiUrl}/v1/ai/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ taskId: task.taskId }),
    });
    if (aiResponse.ok || aiResponse.status === 202 || aiResponse.status === 403) {
      const payload = (await aiResponse.json()) as { result?: { decision?: string; result?: { content?: string } } };
      const latest = await loadStore();
      const current = latest.tasks.find((item) => item.taskId === task.taskId) ?? task;
      if (payload.result?.decision === "allow") {
        current.status = "completed";
        current.lastResult = String(payload.result.result?.content ?? "");
      } else if (payload.result?.decision === "require_approval") {
        current.status = "awaiting_approval";
      } else if (aiResponse.status >= 400) {
        current.status = "failed";
      }
      await saveStore(latest);
      return payload.result ?? payload;
    }
  } catch {
    // Fall back to the in-process broker path if the AI Agent is not running.
  }

  const read = await handleAiExecute(store, task.agentId, {
    taskId: task.taskId,
    operation: "document.read",
    resource: task.allowedResources[0],
    args: {},
    nonce: newId("nonce"),
    reason: "Read the human-approved resource",
  });
  if (read.status === 200) {
    task.status = "completed";
    (task as TaskRecord & { lastResult?: string }).lastResult = String(
      (read.body as { result?: { content?: string } }).result?.content ?? "",
    );
  } else if (read.status !== 202) {
    task.status = "failed";
  }
  await saveStore(store);
  return read.body;
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      json(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    const store = await loadStore();

    if (req.method === "GET" && url.pathname === "/health") {
      json(res, 200, { ok: true, zone: "governance", killSwitch: store.killSwitch.active });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/auth/status") {
      json(res, 200, { needsSetup: store.humans.length === 0 });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/auth/setup") {
      if (store.humans.length > 0) {
        json(res, 409, { error: "already_setup" });
        return;
      }
      const body = await readBody(req);
      const email = String(body.email ?? "");
      const password = String(body.password ?? "");
      if (!email || password.length < 10) {
        json(res, 400, { error: "email_and_strong_password_required" });
        return;
      }
      const totpSecret = new Secret({ size: 20 }).base32;
      const humanId = newId("human");
      store.humans.push({
        humanId,
        email,
        passwordHash: hashPassword(password),
        totpSecret,
        mfaEnabled: true,
      });
      store.agents[0].createdByHumanId = humanId;
      await saveStore(store);
      const totp = new TOTP({ issuer: "HAI", label: email, secret: Secret.fromBase32(totpSecret) });
      json(res, 201, { humanId, totpSecret, otpauth: totp.toString() });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/auth/login") {
      const body = await readBody(req);
      const human = store.humans.find((item) => item.email === body.email);
      if (!human || !verifyPassword(String(body.password ?? ""), human.passwordHash)) {
        json(res, 401, { error: "invalid_credentials" });
        return;
      }
      const token = signSession({ humanId: human.humanId, mfa: false, exp: Date.now() + 10 * 60_000 });
      store.sessions[human.humanId] = { humanId: human.humanId, mfa: false, exp: Date.now() + 10 * 60_000 };
      await saveStore(store);
      json(res, 200, { token, mfaRequired: true });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/auth/mfa/rotate") {
      const session = requireHuman(req, store, false);
      if (!session) {
        json(res, 401, { error: "temporary_login_required" });
        return;
      }

      const body = await readBody(req);
      const human = store.humans.find((item) => item.humanId === session.humanId);

      if (!human || !verifyPassword(String(body.password ?? ""), human.passwordHash)) {
        json(res, 401, { error: "password_verification_failed" });
        return;
      }

      const totpSecret = new Secret({ size: 20 }).base32;
      human.totpSecret = totpSecret;
      human.mfaEnabled = true;

      store.sessions[human.humanId] = {
        humanId: human.humanId,
        mfa: false,
        exp: Date.now() + 10 * 60_000,
      };

      await saveStore(store);

      const totp = new TOTP({
        issuer: "HAI",
        label: human.email,
        secret: Secret.fromBase32(totpSecret),
      });

      json(res, 200, { totpSecret, otpauth: totp.toString() });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/auth/mfa") {
      const session = requireHuman(req, store, false);
      if (!session) {
        json(res, 401, { error: "login_required" });
        return;
      }
      const body = await readBody(req);
      const human = store.humans.find((item) => item.humanId === session.humanId);
      if (!human) {
        json(res, 401, { error: "unknown_human" });
        return;
      }
      const totp = new TOTP({ secret: Secret.fromBase32(human.totpSecret) });
      const delta = totp.validate({ token: String(body.code ?? ""), window: 1 });
      if (delta === null) {
        json(res, 401, { error: "invalid_mfa" });
        return;
      }
      const token = signSession({ humanId: human.humanId, mfa: true, exp: Date.now() + 8 * 60 * 60_000 });
      store.sessions[human.humanId] = { humanId: human.humanId, mfa: true, exp: Date.now() + 8 * 60 * 60_000 };
      await saveStore(store);
      json(res, 200, { token });
      return;
    }

    if (url.pathname.startsWith("/v1/human/") || url.pathname.startsWith("/v1/governance/")) {
      const session = requireHuman(req, store, true);
      if (!session) {
        json(res, 401, { error: "mfa_session_required" });
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/human/dashboard") {
        json(res, 200, {
          killSwitch: store.killSwitch,
          agents: store.agents,
          tasks: store.tasks,
          approvals: store.approvals,
          connections: store.connections.map(({ secretArn: _secretArn, ...rest }) => rest),
          audit: store.audit.slice(0, 50),
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/governance/dashboard") {
        json(res, 200, {
          policy: { defaultEffect: "deny", version: "2026-12-25.1" },
          killSwitch: store.killSwitch,
          pendingApprovals: store.approvals.filter((item) => item.status === "pending").length,
          audit: store.audit.slice(0, 100),
        });
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/tasks") {
        const body = await readBody(req);
        const task: TaskRecord = {
          taskId: newId("task"),
          humanId: session.humanId,
          agentId: "ai_agent",
          goal: String(body.goal ?? "Read approved brief"),
          allowedOperations: (body.allowedOperations as string[]) ?? ["document.read"],
          allowedResources: (body.allowedResources as string[]) ?? ["approved/welcome.txt"],
          status: "pending",
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          createdAt: new Date().toISOString(),
        };
        store.tasks.unshift(task);
        audit(store, {
          humanId: session.humanId,
          agentId: task.agentId,
          taskId: task.taskId,
          decision: "allow",
          executionStatus: "task_created",
        });
        await saveStore(store);
        json(res, 201, task);
        return;
      }

      if (req.method === "POST" && url.pathname.match(/^\/v1\/human\/tasks\/[^/]+\/dispatch$/)) {
        const taskId = url.pathname.split("/")[4];
        const task = store.tasks.find((item) => item.taskId === taskId);
        if (!task) {
          json(res, 404, { error: "task_not_found" });
          return;
        }
        const result = await dispatchTask(store, task);
        const latest = await loadStore();
        const updated = latest.tasks.find((item) => item.taskId === task.taskId) ?? task;
        json(res, 200, { task: updated, result });
        return;
      }

      if (req.method === "POST" && url.pathname.match(/^\/v1\/human\/approvals\/[^/]+\/decide$/)) {
        const approvalId = url.pathname.split("/")[4];
        const body = await readBody(req);
        const approval = store.approvals.find((item) => item.approvalId === approvalId);
        if (!approval) {
          json(res, 404, { error: "approval_not_found" });
          return;
        }
        if (!humanMayDecideApproval("human", session.humanId, "ai_agent")) {
          json(res, 403, { error: "ai_cannot_approve" });
          return;
        }
        approval.status = body.decision === "approve" ? "approved" : "rejected";
        approval.decidedByHumanId = session.humanId;
        audit(store, {
          humanId: session.humanId,
          taskId: approval.taskId,
          operation: approval.operation,
          resource: approval.resource,
          approvalId,
          decision: approval.status,
          executionStatus: "human_decision",
        });
        await saveStore(store);
        json(res, 200, approval);
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/kill-switch") {
        const body = await readBody(req);
        store.killSwitch = {
          available: true,
          active: true,
          scope: "global",
          reason: String(body.reason ?? "human_emergency_stop"),
          activatedByHumanId: session.humanId,
          activatedAt: new Date().toISOString(),
        };
        for (const task of store.tasks) {
          if (task.status === "running" || task.status === "pending" || task.status === "awaiting_approval") {
            task.status = "stopped";
          }
        }
        for (const capability of store.capabilities) {
          if (!capability.revokedAt) capability.revokedAt = new Date().toISOString();
        }
        audit(store, {
          humanId: session.humanId,
          decision: "deny",
          executionStatus: "kill_switch_activated",
          metadata: { reason: store.killSwitch.reason },
        });
        await saveStore(store);
        json(res, 200, store.killSwitch);
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/kill-switch/reset") {
        const body = await readBody(req);
        const human = store.humans.find((item) => item.humanId === session.humanId);
        const totp = human ? new TOTP({ secret: Secret.fromBase32(human.totpSecret) }) : null;
        if (!totp || totp.validate({ token: String(body.code ?? ""), window: 1 }) === null) {
          json(res, 401, { error: "mfa_required_to_reset_kill_switch" });
          return;
        }
        store.killSwitch = { available: true, active: false, scope: "global" };
        audit(store, {
          humanId: session.humanId,
          executionStatus: "kill_switch_reset",
        });
        await saveStore(store);
        json(res, 200, store.killSwitch);
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/connections") {
        const body = await readBody(req);
        const connectionId = newId("conn");
        store.vault[connectionId] = String(body.secret ?? "");
        store.connections.unshift({
          connectionId,
          provider: String(body.provider ?? "custom"),
          displayName: String(body.displayName ?? "Connected service"),
          secretArn: `local-vault:${connectionId}`,
          createdByHumanId: session.humanId,
          status: "connected",
        });
        audit(store, {
          humanId: session.humanId,
          executionStatus: "connection_stored",
          metadata: { connectionId, provider: body.provider },
        });
        await saveStore(store);
        json(res, 201, {
          connectionId,
          provider: body.provider,
          displayName: body.displayName,
          status: "connected",
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/human/audit") {
        json(res, 200, { events: store.audit });
        return;
      }
    }

    if (url.pathname.startsWith("/v1/ai/")) {
      const agentId = String(req.headers["x-agent-id"] ?? "");
      if (!agentId) {
        json(res, 401, { error: "agent_identity_required" });
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/ai/execute") {
        const body = await readBody(req);
        const result = await handleAiExecute(store, agentId, body);
        json(res, result.status, result.body);
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/v1/ai/tasks/")) {
        const taskId = url.pathname.split("/")[4];
        const task = store.tasks.find((item) => item.taskId === taskId && item.agentId === agentId);
        if (!task) {
          json(res, 404, { error: "task_not_found" });
          return;
        }
        json(res, 200, {
          taskId: task.taskId,
          status: task.status,
          goal: task.goal,
          lastResult: (task as TaskRecord & { lastResult?: string }).lastResult ?? null,
        });
        return;
      }
    }

    if (req.method === "POST" && url.pathname === "/v1/protocol/messages") {
      const body = (await readBody(req)) as Partial<AgentMessage>;
      const seen = new Set(store.messageIds);
      const validation = validateMessage(body, { seenIds: seen });
      if (!validation.ok) {
        audit(store, {
          agentId: String(body.sender_id ?? ""),
          taskId: String(body.task_id ?? ""),
          operation: String(body.requested_action ?? ""),
          resource: String(body.resource ?? ""),
          decision: "deny",
          executionStatus: "protocol_rejected",
          metadata: { reason: validation.reason },
        });
        await saveStore(store);
        json(res, 403, { decision: "deny", reason: validation.reason });
        return;
      }
      store.messageIds.push(String(body.message_id));
      store.messages.unshift(body as AgentMessage);
      await saveStore(store);
      json(res, 202, { accepted: true, message_id: body.message_id });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/platform/status") {
      json(res, 200, {
        killSwitch: store.killSwitch,
        agents: [
          { id: "hi_agent", role: "HI Agent" },
          { id: "ai_agent", role: "AI Agent" },
          { id: "governance", role: "Governance" },
          { id: "auditor", role: "Auditor" },
        ],
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/platform/messages") {
      const session = requireHuman(req, store, true);
      if (!session) {
        json(res, 401, { error: "mfa_session_required" });
        return;
      }
      json(res, 200, { messages: store.messages.slice(0, 100) });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/auditor/findings") {
      const sender = String(req.headers["x-sender-id"] ?? "");
      const session = requireHuman(req, store, true);
      if (sender !== "auditor" && !session) {
        json(res, 401, { error: "auditor_or_human_required" });
        return;
      }
      json(res, 200, { findings: analyzeAudit(store.audit), readOnly: true });
      return;
    }

    if (url.pathname.startsWith("/v1/auditor/") && req.method !== "GET") {
      json(res, 403, { error: "auditor_read_only" });
      return;
    }

    json(res, 404, { error: "not_found" });
  } catch (error) {
    json(res, 500, { error: "governance_failure", detail: error instanceof Error ? error.message : "unknown" });
  }
});

const HOST = process.env.BIND_HOST ?? "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`HAI Governance API listening on ${HOST}:${PORT}`);
});
