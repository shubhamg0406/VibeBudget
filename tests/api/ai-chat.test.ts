import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type Database from "better-sqlite3";
import { getBearerToken, HttpError } from "../../src/server/http";
import { createApp, createDatabase } from "../../server";

describe("POST /api/chat with injected data", () => {
  let db: Database.Database;
  let app: Awaited<ReturnType<typeof createApp>>["app"];

  const callModel = vi.fn(async (_config: unknown, _messages: Array<{ role: string; content: string }>) => "You spent $140.00 at Costco this month.");
  const loadUserBudgetData = vi.fn(async (_uid: string) => ({
      transactions: [
        {
          date: "2026-04-11",
          vendor: "Costco",
          amount: 140,
          category_id: "groceries",
          category_name: "Groceries",
        },
      ],
      income: [
        {
          date: "2026-04-01",
          source: "Employer",
          amount: 4200,
          category: "Salary",
        },
      ],
      categories: [
        {
          name: "Groceries",
          target_amount: 400,
        },
      ],
  }));

  beforeEach(async () => {
    vi.clearAllMocks();
    db = createDatabase(":memory:");

    ({ app } = await createApp({
      db,
      includeVite: false,
      aiChatDeps: {
        authenticate: async (req) => {
          if (getBearerToken(req) !== "valid-token") throw new HttpError(401, "Missing authorization token.");
          return { id: "user-123", email: null };
        },
        enforceQuota: async () => undefined,
        serverKey: () => ({ apiKey: "test-key" }),
        loadUserBudgetData,
        callModel,
        now: () => new Date("2026-04-15T12:00:00.000Z"),
      },
    }));
  });

  afterEach(() => {
    db.close();
  });

  it("returns 401 when auth token is missing", async () => {
    const response = await request(app)
      .post("/api/chat")
      .send({ messages: [{ role: "user", content: "How am I doing?" }], uid: "user-123" });

    expect(response.status).toBe(401);
    expect(response.body.error).toContain("Missing authorization token");
    expect(loadUserBudgetData).not.toHaveBeenCalled();
    expect(callModel).not.toHaveBeenCalled();
  });

  it("returns an ai reply for a valid request, using only the verified user's data", async () => {
    const response = await request(app)
      .post("/api/chat")
      .set("Authorization", "Bearer valid-token")
      .send({
        uid: "someone-else",
        messages: [
          { role: "user", content: "How is my budget?" },
          { role: "assistant", content: "You are under your targets overall." },
          { role: "user", content: "Did I spend at Costco this month?" },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ reply: "You spent $140.00 at Costco this month." });
    expect(loadUserBudgetData).toHaveBeenCalledWith("user-123");
    const messages = callModel.mock.calls[0][1];
    expect(messages[0].content).toContain("Costco");
    expect(messages.at(-1)).toEqual({ role: "user", content: "Did I spend at Costco this month?" });
  });
});
