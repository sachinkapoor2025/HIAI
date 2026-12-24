export async function handler() {
  return {
    statusCode: 403,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      decision: "deny",
      reason: "ai_runtime_has_no_direct_resource_access",
    }),
  };
}
