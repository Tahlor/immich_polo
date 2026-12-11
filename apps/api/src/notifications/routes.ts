import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../auth/routes.js";

const RegisterPushSchema = z.object({
  token: z.string().trim().min(1).max(512),
  platform: z.enum(["android", "ios", "web"]),
  provider: z.enum(["expo"]).default("expo"),
});

const UnregisterPushSchema = z.object({
  token: z.string().trim().min(1).max(512),
});

export function registerNotificationRoutes(app: FastifyInstance, sqlite: Database.Database): void {
  app.post("/push-registrations", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const parsed = RegisterPushSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const now = Date.now();
    const existing = sqlite
      .prepare("SELECT id FROM push_registrations WHERE provider = ? AND token = ?")
      .get(parsed.data.provider, parsed.data.token) as { id: string } | undefined;

    let id: string;
    if (existing) {
      id = existing.id;
      sqlite
        .prepare(
          `UPDATE push_registrations
           SET user_id = ?, platform = ?, updated_at = ?, invalidated_at = NULL
           WHERE id = ?`,
        )
        .run(user.id, parsed.data.platform, now, id);
    } else {
      id = randomUUID();
      sqlite
        .prepare(
          `INSERT INTO push_registrations (id, user_id, provider, token, platform, updated_at, invalidated_at)
           VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(id, user.id, parsed.data.provider, parsed.data.token, parsed.data.platform, now);
    }

    return reply.code(201).send({
      registration: {
        id,
        platform: parsed.data.platform,
        provider: parsed.data.provider,
        updatedAt: new Date(now).toISOString(),
      },
    });
  });

  app.delete("/push-registrations", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const parsed = UnregisterPushSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const now = Date.now();
    sqlite
      .prepare(
        `UPDATE push_registrations
         SET invalidated_at = ?, updated_at = ?
         WHERE user_id = ? AND token = ?`,
      )
      .run(now, now, user.id, parsed.data.token);

    return reply.code(204).send();
  });
}
