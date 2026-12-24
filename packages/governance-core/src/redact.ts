const SENSITIVE_KEY = /(secret|token|password|credential|api[_-]?key|authorization|refresh)/i;
const SENSITIVE_VALUE =
  /(AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]+|ghp_[A-Za-z0-9]+|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

export function redactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return SENSITIVE_VALUE.test(value) ? "[REDACTED]" : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactValue(nested);
    }
    return output;
  }
  return value;
}

export function containsSecretMaterial(value: unknown): boolean {
  const serialized = JSON.stringify(value ?? {});
  return SENSITIVE_VALUE.test(serialized) || /"secretArn"|"apiKey"|"refreshToken"/.test(serialized);
}
