import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export async function handler(event) {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (!claims?.sub) {
    return { statusCode: 401, body: JSON.stringify({ error: "human_identity_required" }) };
  }

  await PutCommand && db.send(new PutCommand({
    TableName: process.env.KILL_SWITCH_TABLE,
    Item: {
      scope: "global",
      active: true,
      activatedByHumanId: claims.sub,
      activatedAt: new Date().toISOString(),
      reason: "human_emergency_stop",
    },
  }));

  return {
    statusCode: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ active: true, independentOfAi: true }),
  };
}
