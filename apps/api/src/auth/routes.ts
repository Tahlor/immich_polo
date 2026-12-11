import { createHash, randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { hashPassword, secretMatches, verifyPassword } from "../security/password.js";
import { issueSession } from "../security/session-token.js";
import { authenticateRequest, type AuthenticatedUser } from "./context.js";

const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9._-]+$/);

const RegisterSchema = z.object({
  registrationSecret: z.string().min(1).optional(),
  inviteCode: z.string().trim().min(1).max(128).optional(),
  username: UsernameSchema,
  displayName: z.string().trim().min(1).max(80),
  password: z.string().min(10).max(256),
});

const LoginSchema = z.object({
  username: UsernameSchema,
  password: z.string().min(1).max(256),
});

const UpdateMeSchema = z.object({
  notificationEnabled: z.boolean(),
});

const CreateInviteSchema = z.object({
  expiresInHours: z.number().int().min(1).max(168).default(168),
});

function hashInviteCode(code: string): string {
  return createHash("sha256").update(code.trim()).digest("hex");
}

function publicUser(user: Pick<AuthenticatedUser, "id" | "displayName" | "username" | "notificationEnabled">) {
  return {
    id: user.id,
    displayName: user.displayName,
    username: user.username,
    notificationEnabled: user.notificationEnabled,
  };
}

export function requireUser(
  request: FastifyRequest,
  reply: FastifyReply,
  sqlite: Database.Database,
): AuthenticatedUser | null {
  const user = authenticateRequest(request, sqlite);
  if (!user) {
    void reply.code(401).send({ error: "unauthenticated" });
    return null;
  }
  return user;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  sqlite: Database.Database,
  config: AppConfig,
): void {
  app.post("/invites", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const parsed = CreateInviteSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const id = randomUUID();
    const code = randomBytes(9).toString("base64url");
    const now = Date.now();
    const expiresAt = now + parsed.data.expiresInHours * 3_600_000;
    sqlite
      .prepare(
        `INSERT INTO invites (id, code_hash, created_by_user_id, used_by_user_id, expires_at, used_at, created_at)
         VALUES (?, ?, ?, NULL, ?, NULL, ?)`,
      )
      .run(id, hashInviteCode(code), user.id, expiresAt, now);

    return reply.code(201).send({
      invite: { id, code, expiresAt: new Date(expiresAt).toISOString() },
    });
  });

  app.post("/auth/register", async (request, reply) => {
    const parsed = RegisterSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
    if (!parsed.data.inviteCode && !parsed.data.registrationSecret) {
      return reply.code(400).send({ error: "invalid_request" });
    }

    const now = Date.now();
    let inviteId: string | null = null;

    if (parsed.data.inviteCode) {
      const inviteRow = sqlite
        .prepare(
          `SELECT id, expires_at AS expiresAt, used_at AS usedAt
           FROM invites WHERE code_hash = ?`,
        )
        .get(hashInviteCode(parsed.data.inviteCode)) as
        | { id: string; expiresAt: number; usedAt: number | null }
        | undefined;
      if (!inviteRow || inviteRow.usedAt !== null || inviteRow.expiresAt <= now) {
        return reply.code(403).send({ error: "invalid_invite_code" });
      }
      inviteId = inviteRow.id;
    } else if (parsed.data.registrationSecret) {
      if (!config.registrationSecret) {
        return reply.code(503).send({ error: "registration_disabled" });
      }
      if (!secretMatches(config.registrationSecret, parsed.data.registrationSecret)) {
        return reply.code(403).send({ error: "invalid_registration_secret" });
      }
    }

    const existing = sqlite
      .prepare("SELECT id FROM users WHERE auth_subject = ?")
      .get(parsed.data.username) as { id: string } | undefined;
    if (existing) return reply.code(409).send({ error: "username_taken" });

    const userId = randomUUID();
    const passwordHash = await hashPassword(parsed.data.password);
    const createdAt = Date.now();

    const commitRegistration = sqlite.transaction(() => {
      sqlite
        .prepare(
          `INSERT INTO users (id, display_name, auth_subject, password_hash, notification_enabled, created_at)
           VALUES (?, ?, ?, ?, 1, ?)`,
        )
        .run(userId, parsed.data.displayName, parsed.data.username, passwordHash, createdAt);

      if (inviteId) {
        const result = sqlite
          .prepare(
            `UPDATE invites SET used_by_user_id = ?, used_at = ?
             WHERE id = ? AND used_at IS NULL AND expires_at > ?`,
          )
          .run(userId, createdAt, inviteId, createdAt);
        if (result.changes !== 1) {
          throw new Error("invite_already_consumed");
        }
      }
    });

    try {
      commitRegistration.immediate();
    } catch (error) {
      if (error instanceof Error && error.message === "invite_already_consumed") {
        return reply.code(403).send({ error: "invalid_invite_code" });
      }
      throw error;
    }

    const session = issueSession(sqlite, userId, config.sessionTtlDays);
    return reply.code(201).send({
      token: session.token,
      expiresAt: new Date(session.expiresAt).toISOString(),
      user: {
        id: userId,
        displayName: parsed.data.displayName,
        username: parsed.data.username,
        notificationEnabled: true,
      },
    });
  });

  app.post("/auth/login", async (request, reply) => {
    const parsed = LoginSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    const row = sqlite
      .prepare(
        `SELECT id, display_name AS displayName, auth_subject AS username,
                password_hash AS passwordHash, notification_enabled AS notificationEnabled
         FROM users WHERE auth_subject = ?`,
      )
      .get(parsed.data.username) as
      | { id: string; displayName: string; username: string; passwordHash: string | null; notificationEnabled: number }
      | undefined;

    if (!row?.passwordHash || !(await verifyPassword(parsed.data.password, row.passwordHash))) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }

    const session = issueSession(sqlite, row.id, config.sessionTtlDays);
    return {
      token: session.token,
      expiresAt: new Date(session.expiresAt).toISOString(),
      user: {
        id: row.id,
        displayName: row.displayName,
        username: row.username,
        notificationEnabled: Boolean(row.notificationEnabled),
      },
    };
  });

  app.get("/auth/me", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    return { user: publicUser(user) };
  });

  app.patch("/auth/me", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const parsed = UpdateMeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });

    sqlite
      .prepare("UPDATE users SET notification_enabled = ? WHERE id = ?")
      .run(parsed.data.notificationEnabled ? 1 : 0, user.id);

    return {
      user: publicUser({ ...user, notificationEnabled: parsed.data.notificationEnabled }),
    };
  });

  app.post("/auth/logout", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    sqlite.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").run(user.sessionTokenHash);
    return reply.code(204).send();
  });

  app.get("/users", async (request, reply) => {
    const user = requireUser(request, reply, sqlite);
    if (!user) return;
    const rows = sqlite
      .prepare("SELECT id, display_name AS displayName, auth_subject AS username FROM users ORDER BY display_name, id")
      .all() as Array<{ id: string; displayName: string; username: string }>;
    return { users: rows };
  });
}
