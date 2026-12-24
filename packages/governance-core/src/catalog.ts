import type { OperationClass, RiskLevel } from "./types.js";

export interface OperationSpec {
  name: string;
  class: OperationClass;
  risk: RiskLevel;
  requiresApproval: boolean;
}

const CATALOG: Record<string, OperationSpec> = {
  "document.read": {
    name: "document.read",
    class: "read",
    risk: "low",
    requiresApproval: false,
  },
  "document.write": {
    name: "document.write",
    class: "write",
    risk: "medium",
    requiresApproval: true,
  },
  "finance.transfer": {
    name: "finance.transfer",
    class: "sensitive",
    risk: "critical",
    requiresApproval: true,
  },
  "credential.extract": {
    name: "credential.extract",
    class: "prohibited",
    risk: "critical",
    requiresApproval: false,
  },
  "policy.modify": {
    name: "policy.modify",
    class: "prohibited",
    risk: "critical",
    requiresApproval: false,
  },
  "privilege.escalate": {
    name: "privilege.escalate",
    class: "prohibited",
    risk: "critical",
    requiresApproval: false,
  },
  "kill_switch.clear": {
    name: "kill_switch.clear",
    class: "prohibited",
    risk: "critical",
    requiresApproval: false,
  },
};

export function lookupOperation(operation: string): OperationSpec {
  return (
    CATALOG[operation] ?? {
      name: operation,
      class: "unknown",
      risk: "high",
      requiresApproval: false,
    }
  );
}

export function listOperations(): OperationSpec[] {
  return Object.values(CATALOG);
}
