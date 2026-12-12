import type { FastifyReply } from "fastify";
import { ImmichHttpError, ImmichIntegrationNotVerifiedError } from "@immich-polo/immich-client";

export function sendImmichError(reply: FastifyReply, error: unknown) {
  if (error instanceof ImmichIntegrationNotVerifiedError) {
    return reply.code(503).send({ error: "immich_integration_unverified" });
  }
  if (error instanceof ImmichHttpError) {
    if (error.status === 404) {
      return reply.code(404).send({ error: "immich_media_not_found" });
    }
    if (error.status === 401 || error.status === 403) {
      return reply.code(502).send({ error: "immich_auth_failed" });
    }
  }
  reply.log.error({ err: error }, "Immich provider operation failed");
  return reply.code(502).send({ error: "immich_upstream_error" });
}
