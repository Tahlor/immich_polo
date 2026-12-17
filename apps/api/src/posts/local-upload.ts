import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseAbsoluteInstant } from "@immich-polo/domain";
import { requireUser } from "../auth/routes.js";
import { isThreadMember } from "../threads/authorization.js";
import { createMediaPost, serializeCreatedMediaPost } from "./create-media-post.js";
import { claimSend, findSend, SendIdSchema, SendRequestError } from "./send-requests.js";
import { getLocalMedia, LOCAL_MEDIA_TYPES, storeLocalMedia } from "../media/local.js";

export function registerNativeMediaUpload(app: FastifyInstance, sqlite: Database.Database, directory: string) {
  app.post("/threads/:threadId/posts/upload/local", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const params = z.object({ threadId: z.string().min(1) }).safeParse(request.params);
    const query = z.object({ sendId: SendIdSchema, fileId: SendIdSchema, caption: z.string().trim().max(2000).optional(),
      capturedAt: z.string().optional(), visibleAt: z.string().optional() }).safeParse(request.query);
    if (!params.success || !query.success) return reply.code(400).send({ error: "invalid_request" });
    const { threadId } = params.data;
    if (!isThreadMember(sqlite, user.id, threadId)) return reply.code(403).send({ error: "not_thread_member" });
    const q = query.data;
    let capturedAt: Date | undefined, visibleAt: Date | undefined;
    try {
      capturedAt = q.capturedAt ? parseAbsoluteInstant(q.capturedAt) : undefined;
      visibleAt = q.visibleAt ? parseAbsoluteInstant(q.visibleAt) : undefined;
    } catch { return reply.code(400).send({ error: "invalid_timestamp" }); }
    if (visibleAt && visibleAt.getTime() <= Date.now() && !findSend(sqlite, user.id, q.sendId)) return reply.code(400).send({ error: "visible_at_must_be_future" });
    let send: ReturnType<typeof claimSend> | undefined;
    try {
      send = claimSend(sqlite, user.id, q.sendId, threadId, { source: "local", fileId: q.fileId, caption: q.caption ?? null,
        capturedAt: capturedAt?.getTime() ?? null, visibleAt: visibleAt?.getTime() ?? null });
      if (send.replay) return reply.code(200).send(send.replay);
      let media = send.assetId ? getLocalMedia(sqlite, send.assetId) : undefined;
      if (!media) {
        const part = await request.file();
        if (!part) return reply.code(400).send({ error: "file_required" });
        if (!LOCAL_MEDIA_TYPES.has(part.mimetype)) {
          part.file.resume();
          return reply.code(415).send({ error: "unsupported_media_type" });
        }
        media = await storeLocalMedia(sqlite, directory, part.file, part.mimetype);
        send.checkpoint?.(media.id, false);
      }
      const stored = media;
      const create = () => ({
        post: serializeCreatedMediaPost(createMediaPost(sqlite, {
          threadId, authorId: user.id, connectionId: null, localMediaId: stored.id,
          asset: { id: stored.id, type: stored.content_type.startsWith("video/") ? "video" : "image",
            width: null, height: null, durationMs: null, capturedAt: capturedAt ?? null },
          ...(q.caption !== undefined ? { caption: q.caption } : {}),
          ...(visibleAt ? { visibleAtMs: visibleAt.getTime() } : {}),
        })),
        upload: { duplicate: false },
      });
      return reply.code(201).send(send.complete!(create));
    } catch (error) {
      if (error instanceof SendRequestError) return reply.code(error.status).send({ error: error.code });
      const status = typeof error === "object" && error && "statusCode" in error ? error.statusCode : undefined;
      if (status === 413) return reply.code(413).send({ error: "upload_too_large" });
      if (status === 400) return reply.code(400).send({ error: "invalid_upload" });
      request.log.error({ err: error }, "native media upload failed");
      return reply.code(500).send({ error: "local_media_upload_failed" });
    } finally { send?.release?.(); }
  });
}
