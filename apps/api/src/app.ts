import Fastify from "fastify";
import { dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { registerNativeMediaUpload } from "./posts/local-upload.js";
import multipart from "@fastify/multipart";
import {
  OfficialImmichV3Provider,
  UnverifiedImmichProvider,
  type ImmichMediaProvider,
} from "@immich-polo/immich-client";
import { registerAuthRoutes } from "./auth/routes.js";
import { loadConfig } from "./config.js";
import { checkDatabase, createDatabase } from "./db/client.js";
import { registerImmichRoutes } from "./immich/routes.js";
import { registerMediaRoutes } from "./media/routes.js";
import { registerNotificationRoutes } from "./notifications/routes.js";
import { registerExistingImmichPostRoute } from "./posts/from-immich.js";
import { registerPostRoutes } from "./posts/routes.js";
import { registerLocalUploadRoute } from "./posts/upload.js";
import { registerSendStatusRoute } from "./posts/send-requests.js";
import { CredentialCrypto } from "./security/credential-crypto.js";
import { registerThreadRoutes } from "./threads/routes.js";

export interface BuildAppOptions {
  databasePath?: string;
  mediaDirectory?: string;
  logger?: boolean;
  registrationSecret?: string;
  credentialKey?: string;
  immichProvider?: ImmichMediaProvider;
  immichAllowedBaseUrls?: string[];
  ssoJwtSecret?: string;
}

export function buildApp(options: BuildAppOptions = {}) {
  const env = { ...process.env };
  if (options.databasePath) env.DATABASE_PATH = options.databasePath;
  if (options.registrationSecret) env.POLO_REGISTRATION_SECRET = options.registrationSecret;
  if (options.credentialKey) env.POLO_CREDENTIAL_KEY = options.credentialKey;
  if (options.immichAllowedBaseUrls) env.IMMICH_ALLOWED_BASE_URLS = options.immichAllowedBaseUrls.join(",");
  if (options.ssoJwtSecret) env.SSO_JWT_SECRET = options.ssoJwtSecret;
  const config = loadConfig(env);
  const database = createDatabase(config.databasePath);
  const mediaDirectory = resolve(options.mediaDirectory ?? env.POLO_MEDIA_DIRECTORY ?? (config.databasePath === ":memory:" ? resolve(tmpdir(), "polo-" + randomUUID()) : resolve(dirname(config.databasePath), "media")));
  const app = Fastify({ logger: options.logger ?? false });
  const immichProvider = options.immichProvider ?? (
    config.immichProvider === "official-v3"
      ? new OfficialImmichV3Provider()
      : new UnverifiedImmichProvider()
  );
  const credentialCrypto = config.credentialKey ? new CredentialCrypto(config.credentialKey) : null;

  app.register(multipart, {
    limits: { files: 1, fields: 8, parts: 10, fileSize: 8 * 1024 * 1024 * 1024 },
  });

  app.get("/health", async () => ({ ok: true, service: "immich-polo-api" }));

  app.get("/ready", async (_request, reply) => {
    try {
      checkDatabase(database.sqlite);
      return { ok: true, database: "ready", immichProvider: config.immichProvider };
    } catch (error) {
      app.log.error({ err: error }, "readiness check failed");
      return reply.code(503).send({ ok: false, database: "unavailable" });
    }
  });

  registerAuthRoutes(app, database.sqlite, config);
  registerThreadRoutes(app, database.sqlite);
  registerPostRoutes(app, database.sqlite);
  registerSendStatusRoute(app, database.sqlite);
  registerNotificationRoutes(app, database.sqlite);
  registerImmichRoutes(app, database.sqlite, immichProvider, credentialCrypto, config.immichAllowedBaseUrls, config.immichProvider === "official-v3" ? config : undefined);
  registerExistingImmichPostRoute(app, database.sqlite, immichProvider, credentialCrypto);
  registerLocalUploadRoute(app, database.sqlite, immichProvider, credentialCrypto);
  registerNativeMediaUpload(app, database.sqlite, mediaDirectory);
  registerMediaRoutes(app, database.sqlite, immichProvider, credentialCrypto, mediaDirectory);

  app.addHook("onClose", async () => {
    database.sqlite.close();
  });

  return { app, config, database, immichProvider };
}
