import { describe, expect, it } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleAuditorRequest } from "./handler.ts";

function mockRes() {
  const result: { status?: number; body?: unknown } = {};
  const res = {
    writeHead(status: number) {
      result.status = status;
    },
    end(payload: string) {
      result.body = JSON.parse(payload);
    },
  } as unknown as ServerResponse;
  return { res, result };
}

describe("auditor read-only enforcement", () => {
  it("denies non-GET auditor operations", async () => {
    const { res, result } = mockRes();
    await handleAuditorRequest(
      { method: "POST", url: "/v1/auditor/findings", headers: {} } as IncomingMessage,
      res,
      8792,
    );
    expect(result.status).toBe(403);
    expect(result.body).toEqual({ error: "auditor_read_only" });
  });
});
