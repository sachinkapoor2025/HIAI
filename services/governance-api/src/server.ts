import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Secret, TOTP } from "otpauth";
import {
  humanMayDecideApproval,
  JIT_POLICY,
  newId,
  publicGrant,
  publicRequest,
  securityError,
} from "../../../packages/governance-core/src/index.ts";
import type { TaskRecord } from "../../../packages/governance-core/src/types.ts";
import { validateMessage } from "../../../packages/protocol/src/validate.ts";
import type { AgentMessage } from "../../../packages/protocol/src/types.ts";
import { analyzeAudit } from "../../../packages/local-runtime/src/auditor.ts";
import { loadStore, saveStore, type LocalStore } from "./store.ts";
import {
  authenticateAgentRequest,
  audit,
  createJitRequest,
  decideJitRequest,
  ensureAgentCredentials,
  executeWithGrant,
  issueAgentSession,
  migrateAuditChain,
  revokeAllActiveGrants,
  revokeGrantById,
  syncLegacyApproval,
  verifyStoreAudit,
} from "./jit.ts";
import { loadDevStore, saveDevStore } from "./dev-store.ts";
import {
  currentAssignment,
  decideDevApproval,
  pauseDevelopment,
  probeAgentHealth,
  publicDevStatus,
  recordFinding,
  resumeDevelopment,
  stopDevelopment,
  submitImplementation,
  submitReview,
  tickDevelopment,
} from "./dev.ts";

const PORT = Number(process.env.GOVERNANCE_PORT ?? 8788);
const SESSION_KEY = process.env.SESSION_SIGNING_KEY ?? "local-dev-only-change-me";
const ORIGIN = process.env.ALLOWED_ORIGIN ?? "http://localhost:3001";

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": ORIGIN,
    "access-control-allow-headers": "content-type,authorization,x-agent-id,x-sender-id,x-correlation-id",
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
  const expected = createHmac("sha256", SESSION_KEY).update(body).digest();
  const actual = Buffer.from(sig, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
    humanId?: string;
    mfa?: boolean;
    exp?: number;
    kind?: string;
  };
  if (payload.kind === "agent" || !payload.humanId || payload.exp === undefined || payload.mfa === undefined) return null;
  if (payload.exp < Date.now()) return null;
  return { humanId: payload.humanId, mfa: payload.mfa, exp: payload.exp };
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
  const result = await executeWithGrant(store, agentId, body);
  await saveStore(store);
  return result;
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

  const created = await createJitRequest(store, task.agentId, {
    taskId: task.taskId,
    operations: ["document.read"],
    resources: [task.allowedResources[0]],
    args: {},
    nonce: newId("nonce"),
    justification: "Read the human-approved resource",
    requestedTtlMs: JIT_POLICY.defaultReadGrantTtlMs,
    maxUses: 1,
  });
  if (created.status === 202) {
    task.status = "awaiting_approval";
    await saveStore(store);
    return created.body;
  }
  if (created.status !== 201) {
    task.status = "failed";
    await saveStore(store);
    return created.body;
  }
  const grantId = String((created.body as { grant?: { grantId?: string } }).grant?.grantId ?? "");
  const read = await handleAiExecute(store, task.agentId, {
    taskId: task.taskId,
    operation: "document.read",
    resource: task.allowedResources[0],
    args: {},
    nonce: newId("nonce"),
    grantId,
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
    migrateAuditChain(store);
    const credentialCount = store.agentCredentials.length;
    ensureAgentCredentials(store);
    if (store.agentCredentials.length !== credentialCount) await saveStore(store);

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

    if (req.method === "POST" && url.pathname === "/v1/agents/auth/token") {
      const body = await readBody(req);
      const result = issueAgentSession(store, String(body.agentId ?? ""), String(body.secret ?? ""));
      await saveStore(store);
      json(res, result.status, result.body);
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
          jitRequests: store.jitRequests.map(publicRequest),
          grants: store.grants.map(publicGrant),
          audit: store.audit.slice(0, 50),
        });
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/governance/dashboard") {
        json(res, 200, {
          policy: { defaultEffect: "deny", version: "2026-12-25.1" },
          killSwitch: store.killSwitch,
          pendingApprovals: store.approvals.filter((item) => item.status === "pending").length,
          pendingJitRequests: store.jitRequests.filter((item) => item.status === "pending").length,
          activeGrants: store.grants.filter((item) => item.status === "active").length,
          auditChain: verifyStoreAudit(store),
          jitRequests: store.jitRequests.slice(0, 50).map(publicRequest),
          grants: store.grants.slice(0, 50).map(publicGrant),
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
        if (approval.status !== "pending") {
          json(res, 403, securityError("request_not_pending"));
          return;
        }
        if (Date.parse(approval.expiresAt) <= Date.now()) {
          approval.status = "expired";
          await saveStore(store);
          json(res, 403, securityError("request_expired"));
          return;
        }
        const task = store.tasks.find((item) => item.taskId === approval.taskId);
        if (!humanMayDecideApproval("human", session.humanId, task?.agentId ?? "ai_agent")) {
          json(res, 403, securityError("ai_cannot_approve"));
          return;
        }
        approval.status = body.decision === "approve" ? "approved" : "rejected";
        approval.decidedByHumanId = session.humanId;
        syncLegacyApproval(store, approval, session.humanId);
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
        revokeAllActiveGrants(store, session.humanId, String(store.killSwitch.reason ?? "kill_switch_activated"));
        audit(store, {
          eventType: "kill_switch.activated",
          humanId: session.humanId,
          decision: "deny",
          executionStatus: "kill_switch_activated",
          metadata: { reason: store.killSwitch.reason },
        });
        const devStore = await loadDevStore();
        pauseDevelopment(devStore, session.humanId, "runtime_kill_switch");
        await saveDevStore(devStore);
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
        json(res, 200, { events: store.audit, chain: verifyStoreAudit(store) });
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/human/jit/requests") {
        json(res, 200, { requests: store.jitRequests.map(publicRequest) });
        return;
      }

      if (req.method === "POST" && url.pathname.match(/^\/v1\/human\/jit\/requests\/[^/]+\/decide$/)) {
        const requestId = url.pathname.split("/")[5];
        const body = await readBody(req);
        const result = decideJitRequest(store, session.humanId, requestId, body, session.mfa);
        await saveStore(store);
        json(res, result.status, result.body);
        return;
      }

      if (req.method === "POST" && url.pathname.match(/^\/v1\/human\/jit\/grants\/[^/]+\/revoke$/)) {
        const grantId = url.pathname.split("/")[5];
        const body = await readBody(req);
        const result = revokeGrantById(store, grantId, session.humanId, String(body.reason ?? "human_revocation"));
        await saveStore(store);
        json(res, result.status, result.body);
        return;
      }

      if (req.method === "GET" && url.pathname === "/v1/audit/verify") {
        json(res, 200, verifyStoreAudit(store));
        return;
      }

      if (req.method === "GET" && (url.pathname === "/v1/dev/status" || url.pathname === "/v1/human/dev/status")) {
        const devStore = await loadDevStore();
        json(res, 200, publicDevStatus(devStore, store, await probeAgentHealth()));
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/dev/pause") {
        const body = await readBody(req);
        const devStore = await loadDevStore();
        pauseDevelopment(devStore, session.humanId, String(body.reason ?? "human_pause"));
        await saveDevStore(devStore);
        json(res, 200, devStore.cycle);
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/dev/resume") {
        const devStore = await loadDevStore();
        const result = resumeDevelopment(devStore, session.humanId);
        await saveDevStore(devStore);
        json(res, result.ok ? 200 : 403, result.ok ? devStore.cycle : securityError(result.reason));
        return;
      }

      if (req.method === "POST" && url.pathname === "/v1/human/dev/stop") {
        const body = await readBody(req);
        const devStore = await loadDevStore();
        stopDevelopment(devStore, session.humanId, String(body.reason ?? "human_stop"));
        await saveDevStore(devStore);
        json(res, 200, devStore.cycle);
        return;
      }

      if (req.method === "POST" && url.pathname.match(/^\/v1\/human\/dev\/approvals\/[^/]+\/decide$/)) {
        const approvalId = url.pathname.split("/")[5];
        const body = await readBody(req);
        const devStore = await loadDevStore();
        const result = decideDevApproval(devStore, session.humanId, approvalId, body, session.mfa);
        await saveDevStore(devStore);
        json(res, result.status, result.body);
        return;
      }
    }

    if (url.pathname.startsWith("/v1/jit/")) {
      const auth = authenticateAgentRequest(req, store);
      if (!auth.authenticated || !auth.agentId) {
        json(res, 401, securityError(auth.reason ?? "agent_authentication_failed"));
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/jit/requests") {
        const body = await readBody(req);
        const result = await createJitRequest(store, auth.agentId, body);
        await saveStore(store);
        json(res, result.status, result.body);
        return;
      }
      if (req.method === "GET" && url.pathname.match(/^\/v1\/jit\/requests\/[^/]+$/)) {
        const requestId = url.pathname.split("/")[4];
        const request = store.jitRequests.find((item) => item.requestId === requestId && item.agentId === auth.agentId);
        if (!request) {
          json(res, 404, securityError("request_missing", { error: "not_found" }));
          return;
        }
        json(res, 200, { request: publicRequest(request) });
        return;
      }
      if (req.method === "GET" && url.pathname.match(/^\/v1\/jit\/grants\/[^/]+$/)) {
        const grantId = url.pathname.split("/")[4];
        const grant = store.grants.find((item) => item.grantId === grantId && item.agentId === auth.agentId);
        if (!grant) {
          json(res, 404, securityError("grant_missing", { error: "not_found" }));
          return;
        }
        json(res, 200, { grant: publicGrant(grant) });
        return;
      }
    }

    if (url.pathname.startsWith("/v1/ai/")) {
      const auth = authenticateAgentRequest(req, store);
      if (!auth.authenticated || !auth.agentId) {
        json(res, 401, securityError(auth.reason ?? "agent_identity_required"));
        return;
      }
      const agentId = auth.agentId;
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
          allowedOperations: task.allowedOperations,
          allowedResources: task.allowedResources,
          lastResult: (task as TaskRecord & { lastResult?: string }).lastResult ?? null,
        });
        return;
      }
    }

    if (req.method === "POST" && url.pathname === "/v1/protocol/messages") {
      const body = (await readBody(req)) as Partial<AgentMessage>;
      const auth = authenticateAgentRequest(req, store);
      if (!auth.authenticated || !auth.agentId) {
        json(res, 401, securityError(auth.reason ?? "agent_authentication_failed"));
        return;
      }
      if (body.sender_id && auth.agentId !== body.sender_id) {
        json(res, 403, securityError("agent_identity_mismatch"));
        return;
      }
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
      const auth = authenticateAgentRequest(req, store);
      const session = requireHuman(req, store, true);
      if (!(auth.authenticated && auth.agentId === "auditor") && !session) {
        json(res, 401, securityError("auditor_or_human_required"));
        return;
      }
      json(res, 200, { findings: analyzeAudit(store.audit), chain: verifyStoreAudit(store), readOnly: true });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/auditor/jit") {
      const auth = authenticateAgentRequest(req, store);
      const session = requireHuman(req, store, true);
      if (!(auth.authenticated && auth.agentId === "auditor") && !session) {
        json(res, 401, securityError("auditor_or_human_required"));
        return;
      }
      json(res, 200, {
        readOnly: true,
        requests: store.jitRequests.map(publicRequest),
        approvals: store.jitApprovals,
        grants: store.grants.map(publicGrant),
        revocations: store.revocations,
        executions: store.audit.filter((event) =>
          ["jit.grant.used", "jit.grant.denied", "jit.grant.revoked", "jit.grant.expired", "agent.auth.failure"].includes(
            String(event.eventType),
          ),
        ),
        chain: verifyStoreAudit(store),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/audit/verify") {
      const auth = authenticateAgentRequest(req, store);
      const session = requireHuman(req, store, true);
      if (!(auth.authenticated && auth.agentId === "auditor") && !session) {
        json(res, 401, securityError("auditor_or_human_required"));
        return;
      }
      json(res, 200, verifyStoreAudit(store));
      return;
    }

    if (url.pathname.startsWith("/v1/auditor/") && req.method !== "GET") {
      json(res, 403, { error: "auditor_read_only" });
      return;
    }

    if (url.pathname.startsWith("/v1/dev/")) {
      const auth = authenticateAgentRequest(req, store);
      if (!auth.authenticated || !auth.agentId) {
        json(res, 401, securityError(auth.reason ?? "agent_authentication_failed"));
        return;
      }
      const devStore = await loadDevStore();
      if (req.method === "GET" && url.pathname === "/v1/dev/status") {
        if (auth.agentId !== "auditor") {
          json(res, 403, securityError("auditor_or_human_required"));
          return;
        }
        json(res, 200, publicDevStatus(devStore, store, await probeAgentHealth()));
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/dev/findings") {
        const body = await readBody(req);
        const result = recordFinding(devStore, auth.agentId, body);
        await saveDevStore(devStore);
        json(res, result.status, result.body);
        return;
      }
      if (req.method === "GET" && url.pathname === "/v1/dev/assignments/current") {
        json(res, 200, currentAssignment(devStore, auth.agentId).body);
        return;
      }
      if (req.method === "POST" && url.pathname.match(/^\/v1\/dev\/tasks\/[^/]+\/submit$/)) {
        const taskId = url.pathname.split("/")[4];
        const body = await readBody(req);
        const result = await submitImplementation(devStore, auth.agentId, taskId, body);
        await saveDevStore(devStore);
        json(res, result.status, result.body);
        return;
      }
      if (req.method === "POST" && url.pathname.match(/^\/v1\/dev\/tasks\/[^/]+\/review$/)) {
        const taskId = url.pathname.split("/")[4];
        const body = await readBody(req);
        const result = submitReview(devStore, auth.agentId, taskId, body);
        await saveDevStore(devStore);
        json(res, result.status, result.body);
        return;
      }
    }

    json(res, 404, { error: "not_found" });
  } catch (error) {
    json(res, 500, securityError("governance_failure", { error: "governance_failure" }));
  }
});

const HOST = process.env.BIND_HOST ?? "127.0.0.1";
server.listen(PORT, HOST, () => {
  console.log(`HAI Governance API listening on ${HOST}:${PORT}`);
});

const cycleIntervalMs = Number(process.env.DEV_CYCLE_INTERVAL_MS ?? 60_000);
setInterval(() => {
  void (async () => {
    const runtime = await loadStore();
    const devStore = await loadDevStore();
    await tickDevelopment(devStore, runtime, await probeAgentHealth());
    await saveDevStore(devStore);
  })().catch(() => undefined);
}, cycleIntervalMs);
