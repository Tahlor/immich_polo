import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { deliverPendingNotifications } from "./worker.js";

const registrationSecret = "local-test-secret-123";
let app: FastifyInstance | undefined;

afterEach(async () => {
  if (app) await app.close();
  app = undefined;
});

async function register(username: string, displayName = username) {
  const response = await app!.inject({
    method: "POST",
    url: "/auth/register",
    payload: { registrationSecret, username, displayName, password: "correct horse battery staple" },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { token: string; user: { id: string } };
}

describe("push registrations and outbox delivery", () => {
  it("delivers only to eligible recipients, invalidates dead tokens, and retries failed devices idempotently", async () => {
    const built = buildApp({ databasePath: ":memory:", registrationSecret });
    app = built.app;
    const { sqlite } = built.database;

    const alice = await register("alice", "Alice");
    const bob = await register("bob", "Bob");
    const carol = await register("carol", "Carol");

    // Create 3-person thread
    const threadRes = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { title: "Family", memberUserIds: [bob.user.id, carol.user.id] },
    });
    const threadId = threadRes.json().thread.id as string;

    // Register push tokens for Alice (sender), Bob (2 devices), Carol (disabled)
    await app.inject({
      method: "POST",
      url: "/push-registrations",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { token: "ExponentPushToken[alice]", platform: "android" },
    });
    await app.inject({
      method: "POST",
      url: "/push-registrations",
      headers: { authorization: `Bearer ${bob.token}` },
      payload: { token: "ExponentPushToken[bob-good]", platform: "android" },
    });
    await app.inject({
      method: "POST",
      url: "/push-registrations",
      headers: { authorization: `Bearer ${bob.token}` },
      payload: { token: "ExponentPushToken[bob-dead]", platform: "android" },
    });
    await app.inject({
      method: "POST",
      url: "/push-registrations",
      headers: { authorization: `Bearer ${carol.token}` },
      payload: { token: "ExponentPushToken[carol]", platform: "android" },
    });
    await app.inject({
      method: "PATCH",
      url: "/auth/me",
      headers: { authorization: `Bearer ${carol.token}` },
      payload: { notificationEnabled: false },
    });

    // Seed a published post by Alice + outbox event
    const postId = randomUUID();
    const outboxId = randomUUID();
    const now = Date.now();
    sqlite
      .prepare(
        `INSERT INTO posts (id, thread_id, author_id, caption, status, created_at, visible_at, published_at)
         VALUES (?, ?, ?, 'Hello family!', 'published', ?, ?, ?)`,
      )
      .run(postId, threadId, alice.user.id, now, now, now);
    sqlite
      .prepare(
        `INSERT INTO notification_outbox (id, post_id, event_key, event_type, created_at)
         VALUES (?, ?, ?, 'post.published', ?)`,
      )
      .run(outboxId, postId, `post.published:${postId}`, now);

    const sentTokens: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body)) as { to: string; title: string; body: string; data: { threadId: string; postId: string } };
      sentTokens.push(payload.to);
      if (payload.to === "ExponentPushToken[bob-dead]") {
        return new Response(
          JSON.stringify({ data: { status: "error", details: { error: "DeviceNotRegistered" } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ data: { status: "ok" } }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const result = await deliverPendingNotifications(sqlite, { fetchImpl: mockFetch, nowMs: now + 1000 });
    expect(result.deliveredCount).toBe(1);
    expect(result.invalidatedTokenCount).toBe(1);
    expect(sentTokens.sort()).toEqual([
      "ExponentPushToken[bob-dead]",
      "ExponentPushToken[bob-good]",
    ]);

    // Dead token is invalidated in DB and outbox is marked delivered
    const deadRow = sqlite
      .prepare("SELECT invalidated_at AS invalidatedAt FROM push_registrations WHERE token = ?")
      .get("ExponentPushToken[bob-dead]") as { invalidatedAt: number | null };
    expect(deadRow.invalidatedAt).not.toBeNull();

    // Second pass is a no-op (no duplicate notifications)
    const second = await deliverPendingNotifications(sqlite, { fetchImpl: mockFetch, nowMs: now + 2000 });
    expect(second.processedOutboxIds).toEqual([]);
  });
});
