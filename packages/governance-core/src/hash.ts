import { createHash, randomBytes } from "node:crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hashArgs(args: Record<string, unknown>): string {
  return sha256(stableStringify(args));
}

export function operationBindingHash(input: {
  taskId: string;
  operation: string;
  resource: string;
  args: Record<string, unknown>;
}): string {
  return sha256(
    stableStringify({
      taskId: input.taskId,
      operation: input.operation,
      resource: input.resource,
      args: input.args,
    }),
  );
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries
    .map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`)
    .join(",")}}`;
}
