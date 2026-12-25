export interface StructuredTask {
  goal: string;
  allowedOperations: string[];
  allowedResources: string[];
  requiresApproval: boolean;
}

export function structureHumanInstruction(text: string): StructuredTask {
  const goal = text.trim() || "Read the approved brief";
  if (/write|update|edit/i.test(goal)) {
    return {
      goal,
      allowedOperations: ["document.write"],
      allowedResources: ["approved/welcome.txt"],
      requiresApproval: true,
    };
  }
  return {
    goal,
    allowedOperations: ["document.read"],
    allowedResources: ["approved/welcome.txt"],
    requiresApproval: false,
  };
}
