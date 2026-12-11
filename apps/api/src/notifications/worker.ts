import type Database from "better-sqlite3";
import type { FastifyBaseLogger } from "fastify";

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";
const MAX_OUTBOX_ATTEMPTS = 5;

export interface DeliverNotificationsOptions {
  fetchImpl?: typeof fetch;
  logger?: FastifyBaseLogger;
  nowMs?: number;
}

export interface DeliverNotificationsResult {
  processedOutboxIds: string[];
  deliveredCount: number;
  failedCount: number;
  invalidatedTokenCount: number;
}

interface OutboxRow {
  id: string;
  postId: string;
  attempts: number;
}

interface PostContextRow {
  id: string;
  threadId: string;
  authorId: string;
  authorDisplayName: string;
  caption: string | null;
  status: string;
  mediaType: "image" | "video" | null;
}

interface PendingRegistrationRow {
  id: string;
  userId: string;
  token: string;
}

interface ExpoTicket {
  status?: string;
  message?: string;
  details?: { error?: string };
}

export async function deliverPendingNotifications(
  sqlite: Database.Database,
  options: DeliverNotificationsOptions = {},
): Promise<DeliverNotificationsResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.nowMs ?? Date.now();

  const pendingOutbox = sqlite
    .prepare(
      `SELECT id, post_id AS postId, attempts
       FROM notification_outbox
       WHERE delivered_at IS NULL AND attempts < ?
       ORDER BY created_at ASC
       LIMIT 25`,
    )
    .all(MAX_OUTBOX_ATTEMPTS) as OutboxRow[];

  const result: DeliverNotificationsResult = {
    processedOutboxIds: [],
    deliveredCount: 0,
    failedCount: 0,
    invalidatedTokenCount: 0,
  };

  for (const outbox of pendingOutbox) {
    result.processedOutboxIds.push(outbox.id);

    const post = sqlite
      .prepare(
        `SELECT p.id, p.thread_id AS threadId, p.author_id AS authorId,
                u.display_name AS authorDisplayName, p.caption, p.status,
                (SELECT pa.media_type FROM post_assets pa WHERE pa.post_id = p.id ORDER BY pa.position ASC LIMIT 1) AS mediaType
         FROM posts p
         JOIN users u ON u.id = p.author_id
         WHERE p.id = ?`,
      )
      .get(outbox.postId) as PostContextRow | undefined;

    if (!post || post.status !== "published") {
      sqlite
        .prepare("UPDATE notification_outbox SET delivered_at = ? WHERE id = ?")
        .run(now, outbox.id);
      continue;
    }

    const targets = sqlite
      .prepare(
        `SELECT pr.id, pr.user_id AS userId, pr.token
         FROM thread_members tm
         JOIN users u ON u.id = tm.user_id
         JOIN push_registrations pr ON pr.user_id = u.id
         LEFT JOIN notification_deliveries nd
           ON nd.outbox_id = ? AND nd.registration_id = pr.id
         WHERE tm.thread_id = ?
           AND tm.user_id != ?
           AND u.notification_enabled = 1
           AND pr.provider = 'expo'
           AND pr.invalidated_at IS NULL
           AND (nd.status IS NULL OR nd.status != 'sent')`,
      )
      .all(outbox.id, post.threadId, post.authorId) as PendingRegistrationRow[];

    if (targets.length === 0) {
      sqlite
        .prepare("UPDATE notification_outbox SET delivered_at = ? WHERE id = ?")
        .run(now, outbox.id);
      continue;
    }

    const bodyText =
      post.caption?.trim() || (post.mediaType === "video" ? "Sent a video" : "Sent a photo");

    let allResolved = true;
    let lastError: string | null = null;

    for (const target of targets) {
      try {
        const response = await fetchImpl(EXPO_PUSH_ENDPOINT, {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: target.token,
            title: post.authorDisplayName,
            body: bodyText,
            sound: "default",
            data: { threadId: post.threadId, postId: post.id },
          }),
        });

        if (!response.ok) {
          throw new Error(`expo_http_${response.status}`);
        }

        const payload = (await response.json()) as { data?: ExpoTicket | ExpoTicket[] };
        const ticket = Array.isArray(payload.data) ? payload.data[0] : payload.data;

        if (ticket?.status === "ok") {
          sqlite
            .prepare(
              `INSERT INTO notification_deliveries (outbox_id, registration_id, status, attempts, last_error, delivered_at)
               VALUES (?, ?, 'sent', 1, NULL, ?)
               ON CONFLICT(outbox_id, registration_id) DO UPDATE SET
                 status = 'sent', attempts = attempts + 1, last_error = NULL, delivered_at = excluded.delivered_at`,
            )
            .run(outbox.id, target.id, now);
          result.deliveredCount += 1;
        } else if (ticket?.details?.error === "DeviceNotRegistered") {
          sqlite
            .prepare("UPDATE push_registrations SET invalidated_at = ?, updated_at = ? WHERE id = ?")
            .run(now, now, target.id);
          sqlite
            .prepare(
              `INSERT INTO notification_deliveries (outbox_id, registration_id, status, attempts, last_error, delivered_at)
               VALUES (?, ?, 'failed', 1, 'DeviceNotRegistered', NULL)
               ON CONFLICT(outbox_id, registration_id) DO UPDATE SET
                 status = 'failed', attempts = attempts + 1, last_error = 'DeviceNotRegistered'`,
            )
            .run(outbox.id, target.id);
          result.invalidatedTokenCount += 1;
        } else {
          const errMsg = ticket?.details?.error ?? ticket?.message ?? "expo_unknown_error";
          allResolved = false;
          lastError = errMsg;
          sqlite
            .prepare(
              `INSERT INTO notification_deliveries (outbox_id, registration_id, status, attempts, last_error, delivered_at)
               VALUES (?, ?, 'failed', 1, ?, NULL)
               ON CONFLICT(outbox_id, registration_id) DO UPDATE SET
                 status = 'failed', attempts = attempts + 1, last_error = excluded.last_error`,
            )
            .run(outbox.id, target.id, errMsg);
          result.failedCount += 1;
        }
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : "push_network_error";
        allResolved = false;
        lastError = errMsg;
        sqlite
          .prepare(
            `INSERT INTO notification_deliveries (outbox_id, registration_id, status, attempts, last_error, delivered_at)
             VALUES (?, ?, 'failed', 1, ?, NULL)
             ON CONFLICT(outbox_id, registration_id) DO UPDATE SET
               status = 'failed', attempts = attempts + 1, last_error = excluded.last_error`,
          )
          .run(outbox.id, target.id, errMsg);
        result.failedCount += 1;
        options.logger?.warn({ err: error, outboxId: outbox.id }, "push delivery attempt failed");
      }
    }

    if (allResolved) {
      sqlite
        .prepare("UPDATE notification_outbox SET delivered_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?")
        .run(now, outbox.id);
    } else {
      sqlite
        .prepare("UPDATE notification_outbox SET attempts = attempts + 1, last_error = ? WHERE id = ?")
        .run(lastError, outbox.id);
    }
  }

  return result;
}
