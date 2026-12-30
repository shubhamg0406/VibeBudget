import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type Database from "better-sqlite3";
import { createApp, createDatabase } from "../../server";

const question = { messages: [{ role: "user", content: "How am I doing this month?" }] };

describe("POST /api/chat on the self-hosted server", () => {
  let db: Database.Database;
  let app: Awaited<ReturnType<typeof createApp>>["app"];

  beforeEach(async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    db = createDatabase(":memory:");
    ({ app } = await createApp({
      db,
      includeVite: false,
      authenticate: async () => ({ id: "user-1", email: null }),
      aiChatDeps: {
        enforceQuota: async () => undefined,
        loadUserBudgetData: async () => ({ transactions: [], income: [], categories: [] }),
      },
    }));
  });

  afterEach(() => {
    db.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("explains how to configure AI when no key exists", async () => {
    const response = await request(app).post("/api/chat").send(question);

    expect(response.status).toBe(500);
    expect(response.body.error).toContain("GEMINI_API_KEY");
  });

  it("returns the model's reply and keeps the key out of the URL", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "You are below your groceries target." }] } }],
      choices: [{ message: { content: "You are below your groceries target." } }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await request(app).post("/api/chat").send(question);

    expect(response.body).toEqual({ reply: "You are below your groceries target." });
    expect(response.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain("test-gemini-key");
  });
});
