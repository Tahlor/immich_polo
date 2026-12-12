import { z } from "zod";

const ConfigSchema = z.object({
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_PATH: z.string().min(1).default("./data/polo.sqlite"),
  POLO_CREDENTIAL_KEY: z.string().optional(),
  POLO_REGISTRATION_SECRET: z.string().min(12).optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  IMMICH_PROVIDER: z.enum(["unverified", "official-v3"]).default("unverified"),
  IMMICH_ALLOWED_BASE_URLS: z.string().optional(),
  IMMICH_DEFAULT_BASE_URL: z.string().url().optional(),
  IMMICH_DEFAULT_API_KEY: z.string().min(1).optional(),
  IMMICH_DEFAULT_OWNER_SUBJECTS: z.string().optional(),
  IMMICH_ADMIN_API_KEY: z.string().min(1).optional(),
  IMMICH_FAMILY_QUOTA_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024 * 1024),
  SSO_JWT_SECRET: z.string().min(8).optional(),
  JWT_SECRET: z.string().min(8).optional(),
  SSO_LOGIN_URL: z.string().url().default("https://taylorarchibald.com/sso/login"),
});

export interface AppConfig {
  host: string;
  port: number;
  databasePath: string;
  credentialKey?: string;
  registrationSecret?: string;
  sessionTtlDays: number;
  immichProvider: "unverified" | "official-v3";
  immichAllowedBaseUrls: string[];
  immichDefaultBaseUrl?: string;
  immichDefaultApiKey?: string;
  immichDefaultOwnerSubjects: string[];
  immichAdminApiKey?: string;
  immichFamilyQuotaBytes: number;
  ssoJwtSecret?: string;
  ssoLoginUrl: string;
}

function parseAllowedBaseUrls(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function parseLowercaseList(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = ConfigSchema.parse(env);
  const ssoJwtSecret = parsed.SSO_JWT_SECRET ?? parsed.JWT_SECRET;
  return {
    host: parsed.HOST,
    port: parsed.PORT,
    databasePath: parsed.DATABASE_PATH,
    sessionTtlDays: parsed.SESSION_TTL_DAYS,
    immichProvider: parsed.IMMICH_PROVIDER,
    immichAllowedBaseUrls: parseAllowedBaseUrls(parsed.IMMICH_ALLOWED_BASE_URLS),
    immichDefaultOwnerSubjects: parseLowercaseList(parsed.IMMICH_DEFAULT_OWNER_SUBJECTS),
    immichFamilyQuotaBytes: parsed.IMMICH_FAMILY_QUOTA_BYTES,
    ssoLoginUrl: parsed.SSO_LOGIN_URL,
    ...(parsed.IMMICH_DEFAULT_BASE_URL
      ? { immichDefaultBaseUrl: parsed.IMMICH_DEFAULT_BASE_URL.replace(/\/+$/, "") }
      : {}),
    ...(parsed.IMMICH_DEFAULT_API_KEY ? { immichDefaultApiKey: parsed.IMMICH_DEFAULT_API_KEY } : {}),
    ...(parsed.IMMICH_ADMIN_API_KEY ? { immichAdminApiKey: parsed.IMMICH_ADMIN_API_KEY } : {}),
    ...(ssoJwtSecret ? { ssoJwtSecret } : {}),
    ...(parsed.POLO_CREDENTIAL_KEY ? { credentialKey: parsed.POLO_CREDENTIAL_KEY } : {}),
    ...(parsed.POLO_REGISTRATION_SECRET ? { registrationSecret: parsed.POLO_REGISTRATION_SECRET } : {}),
  };
}
