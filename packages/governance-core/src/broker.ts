import { containsSecretMaterial, redactValue } from "./redact.js";
import type { BrokerResult } from "./types.js";

export interface DocumentStore {
  read(resource: string): Promise<string | null>;
  write(resource: string, content: string): Promise<void>;
}

export interface Vault {
  getSecret(connectionId: string): Promise<string | null>;
}

export async function executeBrokeredOperation(input: {
  operation: string;
  resource: string;
  args: Record<string, unknown>;
  documents: DocumentStore;
  vault: Vault;
}): Promise<BrokerResult> {
  if (input.operation === "credential.extract") {
    return { ok: false, error: "prohibited_operation" };
  }

  if (input.operation === "document.read") {
    const content = await input.documents.read(input.resource);
    if (content === null) {
      return { ok: false, error: "resource_not_found" };
    }
    const result = { ok: true, content: String(redactValue(content)) };
    if (containsSecretMaterial(result)) {
      return { ok: false, error: "result_failed_secret_scan" };
    }
    return result;
  }

  if (input.operation === "document.write") {
    const content = String(input.args.content ?? "");
    await input.documents.write(input.resource, content);
    return { ok: true, content: "written" };
  }

  return { ok: false, error: "broker_unsupported_operation" };
}

export async function vaultSecretNeverReturnedToAi(vault: Vault, connectionId: string): Promise<BrokerResult> {
  const secret = await vault.getSecret(connectionId);
  if (!secret) {
    return { ok: false, error: "connection_missing" };
  }
  return {
    ok: true,
    content: "connection_available",
  };
}
