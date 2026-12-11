import type Database from "better-sqlite3";
import type { FastifyBaseLogger } from "fastify";
import { deliverPendingNotifications } from "../notifications/worker.js";
import { publishDuePosts } from "./publish-due.js";

export interface PublicationScheduler {
  stop(): void;
  runNow(nowMs?: number): void;
}

export function startPublicationScheduler(
  sqlite: Database.Database,
  logger: FastifyBaseLogger,
  intervalMs = 5_000,
): PublicationScheduler {
  let delivering = false;

  const runNow = (nowMs = Date.now()) => {
    try {
      const result = publishDuePosts(sqlite, nowMs);
      if (result.publishedPostIds.length > 0) {
        logger.info({ postCount: result.publishedPostIds.length }, "published due Polo posts");
      }
    } catch (error) {
      logger.error({ err: error }, "scheduled publication pass failed");
    }

    if (!delivering) {
      delivering = true;
      void deliverPendingNotifications(sqlite, { logger, nowMs })
        .catch((error) => {
          logger.error({ err: error }, "notification delivery pass failed");
        })
        .finally(() => {
          delivering = false;
        });
    }
  };

  runNow();
  const timer = setInterval(runNow, intervalMs);
  timer.unref();

  return {
    stop: () => clearInterval(timer),
    runNow,
  };
}
