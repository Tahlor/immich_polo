import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../auth/routes.js";
import { isThreadMember } from "./authorization.js";

const CreateThreadSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  memberUserIds: z.array(z.string().min(1)).max(20).default([]),
});

type ThreadRow = {
  id: string;
  title: string | null;
  createdAt: number;
};

type LastPostRow = {
  id: string;
  authorId: string;
  authorDisplayName: string;
  mediaType: "image" | "video" | null;
  caption: string | null;
  publishedAt: number;
};

function threadMembers(sqlite: Database.Database, threadId: string) {
  return sqlite
    .prepare(
      `SELECT u.id, u.display_name AS displayName, u.auth_subject AS username
       FROM thread_members tm
       JOIN users u ON u.id = tm.user_id
       WHERE tm.thread_id = ?
       ORDER BY tm.joined_at, u.id`,
    )
    .all(threadId) as Array<{ id: string; displayName: string; username: string }>;
}

function threadLastPost(sqlite: Database.Database, threadId: string) {
  const row = sqlite
    .prepare(
      `SELECT p.id,
              p.author_id AS authorId,
              u.display_name AS authorDisplayName,
              (
                SELECT pa.media_type
                FROM post_assets pa
                WHERE pa.post_id = p.id
                ORDER BY pa.position ASC
                LIMIT 1
              ) AS mediaType,
              p.caption,
              COALESCE(p.published_at, p.visible_at, p.created_at) AS publishedAt
       FROM posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.thread_id = ? AND p.status = 'published'
       ORDER BY COALESCE(p.published_at, p.visible_at, p.created_at) DESC, p.created_at DESC, p.id DESC
       LIMIT 1`,
    )
    .get(threadId) as LastPostRow | undefined;

  if (!row) return null;
  return {
    id: row.id,
    authorId: row.authorId,
    authorDisplayName: row.authorDisplayName,
    mediaType: row.mediaType,
    caption: row.caption,
    publishedAt: new Date(row.publishedAt).toISOString(),
  };
}

function threadUnreadCount(sqlite: Database.Database, threadId: string, currentUserId: string): number {
  const row = sqlite
    .prepare(
      `SELECT COUNT(*) AS count
       FROM posts p
       LEFT JOIN post_views pv ON pv.post_id = p.id AND pv.user_id = ?
       WHERE p.thread_id = ?
         AND p.status = 'published'
         AND p.author_id != ?
         AND pv.watched_at IS NULL`,
    )
    .get(currentUserId, threadId, currentUserId) as { count: number };
  return row.count;
}

function formatThreadSummary(sqlite: Database.Database, row: ThreadRow, currentUserId: string) {
  return {
    id: row.id,
    title: row.title,
    createdAt: new Date(row.createdAt).toISOString(),
    members: threadMembers(sqlite, row.id),
    unreadCount: threadUnreadCount(sqlite, row.id, currentUserId),
    lastPost: threadLastPost(sqlite, row.id),
  };
}

export function registerThreadRoutes(app: FastifyInstance, sqlite: Database.Database): void {
  app.get("/threads", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;

    const rows = sqlite
      .prepare(
        `SELECT t.id, t.title, t.created_at AS createdAt,
                (
                  SELECT COALESCE(p.published_at, p.visible_at, p.created_at)
                  FROM posts p
                  WHERE p.thread_id = t.id AND p.status = 'published'
                  ORDER BY COALESCE(p.published_at, p.visible_at, p.created_at) DESC, p.created_at DESC, p.id DESC
                  LIMIT 1
                ) AS lastPostTimestamp
         FROM threads t
         JOIN thread_members tm ON tm.thread_id = t.id
         WHERE tm.user_id = ?
         ORDER BY COALESCE(lastPostTimestamp, t.created_at) DESC, t.id DESC`,
      )
      .all(user.id) as Array<ThreadRow & { lastPostTimestamp: number | null }>;

    return {
      threads: rows.map((row) => formatThreadSummary(sqlite, row, user.id)),
    };
  });

  app.post("/threads", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const parsed = CreateThreadSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const memberIds = [...new Set([user.id, ...parsed.data.memberUserIds])];
    const placeholders = memberIds.map(() => "?").join(",");
    const found = sqlite
      .prepare(`SELECT id FROM users WHERE id IN (${placeholders})`)
      .all(...memberIds) as Array<{ id: string }>;
    if (found.length !== memberIds.length) {
      return reply.code(400).send({ error: "unknown_member" });
    }

    if (parsed.data.title === undefined && memberIds.length === 2) {
      const existing = sqlite
        .prepare(
          `SELECT t.id, t.title, t.created_at AS createdAt
           FROM threads t
           WHERE t.title IS NULL
             AND (SELECT COUNT(*) FROM thread_members tm WHERE tm.thread_id = t.id) = 2
             AND EXISTS (SELECT 1 FROM thread_members tm WHERE tm.thread_id = t.id AND tm.user_id = ?)
             AND EXISTS (SELECT 1 FROM thread_members tm WHERE tm.thread_id = t.id AND tm.user_id = ?)
           ORDER BY t.created_at ASC, t.id ASC
           LIMIT 1`,
        )
        .get(memberIds[0], memberIds[1]) as ThreadRow | undefined;

      if (existing) {
        return reply.code(200).send({
          thread: formatThreadSummary(sqlite, existing, user.id),
        });
      }
    }

    const threadId = randomUUID();
    const now = Date.now();
    const create = sqlite.transaction(() => {
      sqlite.prepare("INSERT INTO threads (id, title, created_at) VALUES (?, ?, ?)").run(
        threadId,
        parsed.data.title ?? null,
        now,
      );
      const insertMember = sqlite.prepare(
        "INSERT INTO thread_members (thread_id, user_id, joined_at, last_read_at) VALUES (?, ?, ?, NULL)",
      );
      for (const memberId of memberIds) insertMember.run(threadId, memberId, now);
    });
    create();

    return reply.code(201).send({
      thread: {
        id: threadId,
        title: parsed.data.title ?? null,
        createdAt: new Date(now).toISOString(),
        members: threadMembers(sqlite, threadId),
        unreadCount: 0,
        lastPost: null,
      },
    });
  });

  app.get("/threads/:threadId/posts", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const params = z.object({ threadId: z.string().min(1) }).safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: "invalid_request" });
    if (!isThreadMember(sqlite, user.id, params.data.threadId)) {
      return reply.code(403).send({ error: "not_thread_member" });
    }

    const posts = sqlite
      .prepare(
        `SELECT p.id, p.author_id AS authorId, u.display_name AS authorDisplayName,
                p.caption, p.status, p.created_at AS createdAt, p.visible_at AS visibleAt,
                p.published_at AS publishedAt,
                pv.first_seen_at AS myFirstSeenAt,
                pv.watched_at AS myWatchedAt,
                pv.playback_position_ms AS myPlaybackPositionMs
         FROM posts p
         JOIN users u ON u.id = p.author_id
         LEFT JOIN post_views pv ON pv.post_id = p.id AND pv.user_id = ?
         WHERE p.thread_id = ?
           AND (p.status = 'published' OR (p.author_id = ? AND p.status = 'scheduled'))
         ORDER BY COALESCE(p.published_at, p.visible_at, p.created_at) ASC, p.created_at ASC, p.id ASC`,
      )
      .all(user.id, params.data.threadId, user.id) as Array<{
        id: string;
        authorId: string;
        authorDisplayName: string;
        caption: string | null;
        status: string;
        createdAt: number;
        visibleAt: number;
        publishedAt: number | null;
        myFirstSeenAt: number | null;
        myWatchedAt: number | null;
        myPlaybackPositionMs: number | null;
      }>;

    const assetStatement = sqlite.prepare(
      `SELECT id, position, media_type AS mediaType, width, height, duration_ms AS durationMs, captured_at AS capturedAt
       FROM post_assets WHERE post_id = ? ORDER BY position`,
    );

    return {
      posts: posts.map((post) => ({
        id: post.id,
        authorId: post.authorId,
        authorDisplayName: post.authorDisplayName,
        caption: post.caption,
        status: post.status,
        createdAt: new Date(post.createdAt).toISOString(),
        visibleAt: new Date(post.visibleAt).toISOString(),
        publishedAt: post.publishedAt === null ? null : new Date(post.publishedAt).toISOString(),
        myView:
          post.myFirstSeenAt !== null
            ? {
                firstSeenAt: new Date(post.myFirstSeenAt).toISOString(),
                watchedAt: post.myWatchedAt === null ? null : new Date(post.myWatchedAt).toISOString(),
                playbackPositionMs: post.myPlaybackPositionMs,
              }
            : null,
        assets: (assetStatement.all(post.id) as Array<Record<string, unknown>>).map((asset) => ({
          ...asset,
          capturedAt:
            typeof asset.capturedAt === "number" ? new Date(asset.capturedAt).toISOString() : null,
        })),
      })),
    };
  });
}
