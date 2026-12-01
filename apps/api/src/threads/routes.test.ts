import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { buildApp } from "../app.js";

const registrationSecret = "local-test-secret-123";
let app: FastifyInstance | undefined;
let sqlite: Database.Database | undefined;

afterEach(async () => {
  if (app) await app.close();
  app = undefined;
  sqlite = undefined;
});

async function register(username: string) {
  const response = await app!.inject({
    method: "POST",
    url: "/auth/register",
    payload: { registrationSecret, username, displayName: username.toUpperCase(), password: "correct horse battery staple" },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { token: string; user: { id: string } };
}

function seedConnection(userId: string): string {
  const id = randomUUID();
  const now = Date.now();
  sqlite!
    .prepare(
      "INSERT INTO immich_connections (id,user_id,base_url,credential_ciphertext,created_at,updated_at) VALUES (?,?, 'https://example.invalid','sealed',?,?)",
    )
    .run(id, userId, now, now);
  return id;
}

function seedPost(input: {
  id: string;
  threadId: string;
  authorId: string;
  connectionId: string;
  status: "published" | "scheduled";
  caption?: string | null;
  createdAt: number;
  visibleAt?: number;
  publishedAt?: number | null;
  mediaType?: "image" | "video";
  durationMs?: number | null;
}) {
  const visibleAt = input.visibleAt ?? input.createdAt;
  const publishedAt = input.publishedAt === undefined ? (input.status === "published" ? visibleAt : null) : input.publishedAt;
  sqlite!
    .prepare(
      "INSERT INTO posts (id,thread_id,author_id,caption,status,created_at,visible_at,published_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(input.id, input.threadId, input.authorId, input.caption ?? null, input.status, input.createdAt, visibleAt, publishedAt);
  sqlite!
    .prepare(
      "INSERT INTO post_assets (id,post_id,position,immich_connection_id,immich_asset_id,media_type,duration_ms) VALUES (?,?,0,?,'asset-1',?,?)",
    )
    .run(randomUUID(), input.id, input.connectionId, input.mediaType ?? "image", input.durationMs ?? null);
}

describe("thread authorization", () => {
  it("allows members and rejects a third user", async () => {
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret }));
    const alice = await register("alice");
    const bob = await register("bob");
    const mallory = await register("mallory");

    const created = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { title: "Alice + Bob", memberUserIds: [bob.user.id] },
    });
    expect(created.statusCode).toBe(201);
    const threadId = created.json().thread.id as string;

    const bobPosts = await app.inject({ method: "GET", url: `/threads/${threadId}/posts`, headers: { authorization: `Bearer ${bob.token}` } });
    expect(bobPosts.statusCode).toBe(200);
    expect(bobPosts.json()).toEqual({ posts: [] });

    const malloryPosts = await app.inject({ method: "GET", url: `/threads/${threadId}/posts`, headers: { authorization: `Bearer ${mallory.token}` } });
    expect(malloryPosts.statusCode).toBe(403);
  });

  it("does not expose threads to non-members in the list", async () => {
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret }));
    const alice = await register("alice");
    const bob = await register("bob");
    const mallory = await register("mallory");

    await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { memberUserIds: [bob.user.id] },
    });

    const list = await app.inject({ method: "GET", url: "/threads", headers: { authorization: `Bearer ${mallory.token}` } });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ threads: [] });
  });

  it("computes unreadCount and lastPost, and sorts GET /threads by latest visible activity", async () => {
    const built = buildApp({ databasePath: ":memory:", registrationSecret });
    app = built.app;
    sqlite = built.database.sqlite;
    const alice = await register("alice");
    const bob = await register("bob");
    const charlie = await register("charlie");

    const t1Res = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { title: "Older Thread", memberUserIds: [bob.user.id] },
    });
    expect(t1Res.statusCode).toBe(201);
    expect(t1Res.json().thread.unreadCount).toBe(0);
    expect(t1Res.json().thread.lastPost).toBeNull();
    const thread1 = t1Res.json().thread.id as string;

    const t2Res = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { title: "Newer Thread", memberUserIds: [charlie.user.id] },
    });
    expect(t2Res.statusCode).toBe(201);
    const thread2 = t2Res.json().thread.id as string;

    // Make thread1 older than thread2 by created_at
    const base = Date.now() - 100_000;
    sqlite.prepare("UPDATE threads SET created_at = ? WHERE id = ?").run(base, thread1);
    sqlite.prepare("UPDATE threads SET created_at = ? WHERE id = ?").run(base + 10_000, thread2);

    const aliceConn = seedConnection(alice.user.id);
    const bobConn = seedConnection(bob.user.id);

    // Seed posts in thread1:
    // - one published by alice (bob's unread, not alice's unread)
    // - one published by bob (alice's unread, not bob's unread)
    // - one scheduled by alice (should NOT count as unread or lastPost for bob or alice)
    seedPost({
      id: "p1",
      threadId: thread1,
      authorId: alice.user.id,
      connectionId: aliceConn,
      status: "published",
      caption: "From Alice",
      createdAt: base + 20_000,
      publishedAt: base + 20_000,
      mediaType: "image",
    });
    seedPost({
      id: "p2",
      threadId: thread1,
      authorId: bob.user.id,
      connectionId: bobConn,
      status: "published",
      caption: "From Bob",
      createdAt: base + 30_000,
      publishedAt: base + 30_000,
      mediaType: "video",
      durationMs: 60_000,
    });
    seedPost({
      id: "p3-scheduled",
      threadId: thread1,
      authorId: alice.user.id,
      connectionId: aliceConn,
      status: "scheduled",
      caption: "Future post",
      createdAt: base + 40_000,
      visibleAt: Date.now() + 60_000,
      publishedAt: null,
      mediaType: "image",
    });

    // Thread1 has newer published activity (base + 30_000) than thread2 (created_at base + 10_000)
    const aliceList = await app.inject({
      method: "GET",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(aliceList.statusCode).toBe(200);
    const aliceThreads = aliceList.json().threads as Array<{
      id: string;
      unreadCount: number;
      lastPost: { id: string; authorId: string; authorDisplayName: string; mediaType: string | null; caption: string | null; publishedAt: string } | null;
    }>;
    expect(aliceThreads.map((t) => t.id)).toEqual([thread1, thread2]);
    expect(aliceThreads[0].unreadCount).toBe(1);
    expect(aliceThreads[0].lastPost).toEqual({
      id: "p2",
      authorId: bob.user.id,
      authorDisplayName: "BOB",
      mediaType: "video",
      caption: "From Bob",
      publishedAt: new Date(base + 30_000).toISOString(),
    });
    expect(aliceThreads[1].unreadCount).toBe(0);
    expect(aliceThreads[1].lastPost).toBeNull();

    // Partial watch on video p2 should NOT decrement unreadCount
    await app.inject({
      method: "PUT",
      url: "/posts/p2/view",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { playbackPositionMs: 10_000 },
    });
    const aliceAfterPartial = await app.inject({
      method: "GET",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(aliceAfterPartial.json().threads[0].unreadCount).toBe(1);

    // Completing watch on video p2 decrements unreadCount to 0
    await app.inject({
      method: "PUT",
      url: "/posts/p2/view",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { playbackPositionMs: 58_000 },
    });
    const aliceAfterWatched = await app.inject({
      method: "GET",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(aliceAfterWatched.json().threads[0].unreadCount).toBe(0);
  });

  it("reuses an existing untitled 1:1 thread on POST /threads instead of creating duplicates", async () => {
    const built = buildApp({ databasePath: ":memory:", registrationSecret });
    app = built.app;
    sqlite = built.database.sqlite;
    const alice = await register("alice");
    const bob = await register("bob");
    const charlie = await register("charlie");

    const first = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { memberUserIds: [bob.user.id] },
    });
    expect(first.statusCode).toBe(201);
    const threadId = first.json().thread.id as string;

    const aliceConn = seedConnection(alice.user.id);
    seedPost({
      id: "dm-post-1",
      threadId,
      authorId: alice.user.id,
      connectionId: aliceConn,
      status: "published",
      caption: "Hey Bob",
      createdAt: Date.now() - 5_000,
      mediaType: "image",
    });

    // Bob creates an untitled 1:1 thread with Alice -> should reuse existing thread with 200
    const reused = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${bob.token}` },
      payload: { memberUserIds: [alice.user.id] },
    });
    expect(reused.statusCode).toBe(200);
    expect(reused.json().thread.id).toBe(threadId);
    expect(reused.json().thread.unreadCount).toBe(1);
    expect(reused.json().thread.lastPost?.id).toBe("dm-post-1");

    // A titled 1:1 thread with the same members still creates a new thread (201)
    const titled = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { title: "Vacation", memberUserIds: [bob.user.id] },
    });
    expect(titled.statusCode).toBe(201);
    expect(titled.json().thread.id).not.toBe(threadId);

    // An untitled group thread (3 members) still creates a new thread (201)
    const group = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { memberUserIds: [bob.user.id, charlie.user.id] },
    });
    expect(group.statusCode).toBe(201);
    expect(group.json().thread.id).not.toBe(threadId);
  });

  it("orders GET /threads/:threadId/posts by publication time and includes myView", async () => {
    const built = buildApp({ databasePath: ":memory:", registrationSecret });
    app = built.app;
    sqlite = built.database.sqlite;
    const alice = await register("alice");
    const bob = await register("bob");

    const created = await app.inject({
      method: "POST",
      url: "/threads",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { memberUserIds: [bob.user.id] },
    });
    const threadId = created.json().thread.id as string;
    const aliceConn = seedConnection(alice.user.id);

    const base = Date.now() - 60_000;
    // Created earlier, published later
    seedPost({
      id: "published-later",
      threadId,
      authorId: alice.user.id,
      connectionId: aliceConn,
      status: "published",
      createdAt: base,
      visibleAt: base + 20_000,
      publishedAt: base + 20_000,
      mediaType: "video",
      durationMs: 60_000,
    });
    // Created later, published earlier
    seedPost({
      id: "published-earlier",
      threadId,
      authorId: alice.user.id,
      connectionId: aliceConn,
      status: "published",
      createdAt: base + 10_000,
      visibleAt: base + 10_000,
      publishedAt: base + 10_000,
      mediaType: "image",
    });

    // Bob views published-later partially
    const viewRes = await app.inject({
      method: "PUT",
      url: "/posts/published-later/view",
      headers: { authorization: `Bearer ${bob.token}` },
      payload: { playbackPositionMs: 12_345 },
    });
    expect(viewRes.statusCode).toBe(200);

    const bobPosts = await app.inject({
      method: "GET",
      url: `/threads/${threadId}/posts`,
      headers: { authorization: `Bearer ${bob.token}` },
    });
    expect(bobPosts.statusCode).toBe(200);
    const posts = bobPosts.json().posts as Array<{
      id: string;
      myView: { firstSeenAt: string; watchedAt: string | null; playbackPositionMs: number | null } | null;
    }>;
    expect(posts.map((p) => p.id)).toEqual(["published-earlier", "published-later"]);
    expect(posts[0].myView).toBeNull();
    expect(posts[1].myView).toEqual({
      firstSeenAt: viewRes.json().firstSeenAt,
      watchedAt: null,
      playbackPositionMs: 12_345,
    });
  });
});
