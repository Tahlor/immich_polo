import { randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyBaseLogger } from "fastify";
import type { ImmichMediaProvider } from "@immich-polo/immich-client";
import type { AuthenticatedUser } from "../auth/context.js";
import type { AppConfig } from "../config.js";
import type { CredentialCrypto } from "../security/credential-crypto.js";

const inFlightProvisioning = new Map<string, Promise<void>>();

const FAMILY_SCOPED_PERMISSIONS = [
  "user.read",
  "asset.read",
  "asset.view",
  "asset.upload",
];

function apiUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  const apiBase = base.endsWith("/api") ? base : `${base}/api`;
  return `${apiBase}${path}`;
}

function deriveImmichEmail(username: string): string {
  const trimmed = username.trim().toLowerCase();
  if (trimmed.includes("@")) return trimmed;
  const safe = trimmed.replace(/[^a-z0-9._-]/g, "");
  return `${safe || "member"}@polo.local`;
}

async function provisionFamilyImmichKey(
  baseUrl: string,
  adminApiKey: string,
  user: Pick<AuthenticatedUser, "username" | "displayName">,
  quotaSizeInBytes: number,
  fetchImpl: typeof fetch,
): Promise<string> {
  const email = deriveImmichEmail(user.username);
  const tempPassword = `${randomBytes(18).toString("base64url")}A1!`;

  // 1. Create the 5 GB-capped Immich user via Admin API
  const createRes = await fetchImpl(apiUrl(baseUrl, "/admin/users"), {
    method: "POST",
    headers: {
      "x-api-key": adminApiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      email,
      name: user.displayName,
      password: tempPassword,
      quotaSizeInBytes,
      shouldChangePassword: false,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`immich_admin_create_user_http_${createRes.status}`);
  }

  // 2. Log in once as the new user to mint a scoped per-user API key
  const loginRes = await fetchImpl(apiUrl(baseUrl, "/auth/login"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ email, password: tempPassword }),
  });
  if (!loginRes.ok) {
    throw new Error(`immich_user_login_http_${loginRes.status}`);
  }
  const loginJson = (await loginRes.json()) as { accessToken?: string };
  if (!loginJson.accessToken) {
    throw new Error("immich_user_login_missing_token");
  }

  // 3. Create a least-privilege API key for Polo
  const keyRes = await fetchImpl(apiUrl(baseUrl, "/api-keys"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${loginJson.accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      name: "Immich Polo (Auto)",
      permissions: FAMILY_SCOPED_PERMISSIONS,
    }),
  });
  if (!keyRes.ok) {
    throw new Error(`immich_create_api_key_http_${keyRes.status}`);
  }
  const keyJson = (await keyRes.json()) as { secret?: string };
  if (!keyJson.secret) {
    throw new Error("immich_create_api_key_missing_secret");
  }
  return keyJson.secret;
}

/**
 * Automatically links an Immich connection on first use if the user has none:
 * - For configured owner subjects (e.g. tahlor@gmail.com): seals IMMICH_DEFAULT_API_KEY.
 * - For other family members (when IMMICH_ADMIN_API_KEY is configured): creates an isolated
 *   5 GB-capped Immich account and seals a scoped per-user API key.
 *
 * Failures are logged and swallowed so login/viewing received Polos is never blocked.
 */
export async function ensureUserImmichConnection(
  sqlite: Database.Database,
  user: Pick<AuthenticatedUser, "id" | "username" | "displayName">,
  provider: ImmichMediaProvider,
  crypto: CredentialCrypto | null,
  config: Pick<
    AppConfig,
    | "immichDefaultBaseUrl"
    | "immichDefaultApiKey"
    | "immichDefaultOwnerSubjects"
    | "immichAdminApiKey"
    | "immichFamilyQuotaBytes"
  >,
  logger?: FastifyBaseLogger,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!crypto || !config.immichDefaultBaseUrl) return;

  const existing = sqlite
    .prepare("SELECT id FROM immich_connections WHERE user_id = ? LIMIT 1")
    .get(user.id) as { id: string } | undefined;
  if (existing) return;

  const inflight = inFlightProvisioning.get(user.id);
  if (inflight) {
    await inflight;
    return;
  }

  const task = (async () => {
    try {
      const stillMissing = !sqlite
        .prepare("SELECT id FROM immich_connections WHERE user_id = ? LIMIT 1")
        .get(user.id);
      if (!stillMissing) return;

      const normalizedSubject = user.username.trim().toLowerCase();
      const isDefaultOwner = config.immichDefaultOwnerSubjects.includes(normalizedSubject);
      const baseUrl = config.immichDefaultBaseUrl!;

      let apiKey: string | null = null;
      if (isDefaultOwner && config.immichDefaultApiKey) {
        apiKey = config.immichDefaultApiKey;
      } else if (!isDefaultOwner && config.immichAdminApiKey) {
        apiKey = await provisionFamilyImmichKey(
          baseUrl,
          config.immichAdminApiKey,
          user,
          config.immichFamilyQuotaBytes,
          fetchImpl,
        );
      }

      if (!apiKey) return;

      const info = await provider.verifyConnection({ baseUrl, apiKey });
      const id = randomUUID();
      const now = Date.now();
      sqlite
        .prepare(
          `INSERT INTO immich_connections
           (id, user_id, base_url, credential_ciphertext, immich_user_id, server_version, last_verified_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          user.id,
          baseUrl,
          crypto.seal(apiKey),
          info.immichUserId ?? null,
          info.serverVersion,
          now,
          now,
          now,
        );
      logger?.info(
        { userId: user.id, mode: isDefaultOwner ? "owner-default" : "family-provisioned" },
        "auto-linked Immich connection for user",
      );
    } catch (error) {
      logger?.warn({ err: error, userId: user.id }, "auto-provisioning Immich connection failed");
    } finally {
      inFlightProvisioning.delete(user.id);
    }
  })();

  inFlightProvisioning.set(user.id, task);
  await task;
}
