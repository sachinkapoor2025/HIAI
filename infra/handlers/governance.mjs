export async function handler() {
  return {
    statusCode: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      policy: { defaultEffect: "deny", version: "2026-12-25.1" },
      zone: "governance",
    }),
  };
}
