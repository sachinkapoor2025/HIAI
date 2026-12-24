export async function handler(event) {
  return {
    statusCode: 501,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      error: "human_api_phase2",
      message: "Cognito-backed Human API wiring is the next deploy step. Local Governance API is fully functional.",
      path: event.rawPath,
    }),
  };
}
