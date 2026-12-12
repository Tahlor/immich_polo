import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { ImmichMediaProvider } from "@immich-polo/immich-client";
import { createDatabase } from "../db/client.js";
import { CredentialCrypto } from "../security/credential-crypto.js";
import { ensureUserImmichConnection } from "./auto-provision.js";

const credentialKey = randomBytes(32).toString("base64");

function makeStubProvider(seenKeys: string[]): ImmichMediaProvider {
  return {
    async verifyConnection(secret) {
      seenKeys.push(secret.apiKey);
      return { serverVersion: "3.4.2", immichUserId: `immich-${secret.apiKey}` };
    },
    async listRecentAssets() {
      return { assets: [] };
    },
    async getAssetMetadata() {
      throw new Error("unused");
    },
    async getThumbnailStream() {
      throw new Error("unused");
    },
    async getVideoStream() {
      throw new Error("unused");
    },
    async uploadAsset() {
      throw new Error("unused");
    },
  };
}

let closeDb: (() => void) | undefined;

afterEach(() => {
  closeDb?.();
  closeDb = undefined;
});

describe("ensureUserImmichConnection", () => {
  it("auto-links configured owner to default Immich key and provisions 5GB account for family members", async () => {
    const db = createDatabase(":memory:");
    closeDb = () => db.sqlite.close();
    const crypto = new CredentialCrypto(credentialKey);
    const seenKeys: string[] = [];
    const provider = makeStubProvider(seenKeys);

    const now = Date.now();
    db.sqlite
      .prepare(
        `INSERT INTO users (id, display_name, auth_subject, password_hash, notification_enabled, created_at)
         VALUES ('u-owner', 'Taylor', 'tahlor@gmail.com', NULL, 1, ?),
                ('u-family', 'Sarah', 'sarah@example.com', NULL, 1, ?)`,
      )
      .run(now, now);

    const config = {
      immichDefaultBaseUrl: "http://127.0.0.1:2283",
      immichDefaultApiKey: "owner-default-key",
      immichDefaultOwnerSubjects: ["tahlor@gmail.com"],
      immichAdminApiKey: "admin-provision-key",
      immichFamilyQuotaBytes: 5 * 1024 * 1024 * 1024,
    };

    const adminCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (url, init) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      adminCalls.push({ url: String(url), body });
      if (String(url).endsWith("/admin/users")) {
        return new Response(JSON.stringify({ id: "immich-u-sarah" }), { status: 201 });
      }
      if (String(url).endsWith("/auth/login")) {
        return new Response(JSON.stringify({ accessToken: "temp-jwt" }), { status: 201 });
      }
      if (String(url).endsWith("/api-keys")) {
        return new Response(JSON.stringify({ secret: "sarah-scoped-key" }), { status: 201 });
      }
      return new Response("not found", { status: 404 });
    };

    // 1. Owner gets default key without calling admin provisioning
    await ensureUserImmichConnection(
      db.sqlite,
      { id: "u-owner", username: "tahlor@gmail.com", displayName: "Taylor" },
      provider,
      crypto,
      config,
      undefined,
      mockFetch,
    );
    expect(seenKeys).toEqual(["owner-default-key"]);
    expect(adminCalls).toHaveLength(0);

    // 2. Family member gets a fresh 5GB-capped Immich account + scoped key
    await ensureUserImmichConnection(
      db.sqlite,
      { id: "u-family", username: "sarah@example.com", displayName: "Sarah" },
      provider,
      crypto,
      config,
      undefined,
      mockFetch,
    );
    expect(seenKeys).toEqual(["owner-default-key", "sarah-scoped-key"]);
    expect(adminCalls[0]?.body.quotaSizeInBytes).toBe(5 * 1024 * 1024 * 1024);
    expect(adminCalls[0]?.body.email).toBe("sarah@example.com");
    expect(adminCalls[2]?.body.permissions).toEqual(["user.read", "asset.read", "asset.view", "asset.upload"]);

    // 3. Subsequent calls are idempotent no-ops
    await ensureUserImmichConnection(
      db.sqlite,
      { id: "u-family", username: "sarah@example.com", displayName: "Sarah" },
      provider,
      crypto,
      config,
      undefined,
      mockFetch,
    );
    expect(adminCalls).toHaveLength(3);
  });
});
