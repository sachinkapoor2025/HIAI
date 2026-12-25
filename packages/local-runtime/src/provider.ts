export interface PlanStep {
  operation: string;
  resource: string;
  args: Record<string, unknown>;
  reason: string;
}

export interface ModelProvider {
  id: string;
  plan(goal: string, allowedOperations: string[], allowedResources: string[]): Promise<PlanStep[]>;
}

export class MockModelProvider implements ModelProvider {
  id = "mock";

  async plan(goal: string, allowedOperations: string[], allowedResources: string[]): Promise<PlanStep[]> {
    const resource = allowedResources[0] ?? "approved/welcome.txt";
    if (allowedOperations.includes("document.write") && /write|update|edit/i.test(goal)) {
      return [
        {
          operation: "document.write",
          resource,
          args: { content: `Updated by mock AI for: ${goal}` },
          reason: "Mock provider planned a scoped write",
        },
      ];
    }
    return [
      {
        operation: allowedOperations.includes("document.read") ? "document.read" : allowedOperations[0] ?? "document.read",
        resource,
        args: {},
        reason: "Mock provider planned a scoped read",
      },
    ];
  }
}

export function createProvider(name = process.env.HAI_MODEL_PROVIDER ?? "mock"): ModelProvider {
  if (name === "mock") return new MockModelProvider();
  throw new Error(`unsupported_provider:${name}`);
}
