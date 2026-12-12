import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { signSsoJwtForTest } from "../security/sso-jwt.js";

const registrationSecret = "local-test-secret-123";
let app: FastifyInstance | undefined;

afterEach(async () => {
  if (app) await app.close();
  app = undefined;
});

async function register(username: string, displayName = username) {
  const response = await app!.inject({
    method: "POST",
    url: "/auth/register",
    payload: { registrationSecret, username, displayName, password: "correct horse battery staple" },
  });
  expect(response.statusCode).toBe(201);
  return response.json() as { token: string; user: { id: string; displayName: string; username: string } };
}

describe("Polo authentication", () => {
  it("registers, authenticates, logs in, and logs out", async () => {
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret }));
    const created = await register("alice", "Alice");

    const me = await app.inject({ method: "GET", url: "/auth/me", headers: { authorization: `Bearer ${created.token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.username).toBe("alice");

    const login = await app.inject({ method: "POST", url: "/auth/login", payload: { username: "Alice", password: "correct horse battery staple" } });
    expect(login.statusCode).toBe(200);
    const loginToken = login.json().token as string;

    const logout = await app.inject({ method: "POST", url: "/auth/logout", headers: { authorization: `Bearer ${loginToken}` } });
    expect(logout.statusCode).toBe(204);

    const afterLogout = await app.inject({ method: "GET", url: "/auth/me", headers: { authorization: `Bearer ${loginToken}` } });
    expect(afterLogout.statusCode).toBe(401);
  });

  it("rejects registration without the configured secret", async () => {
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret }));
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: { registrationSecret: "wrong-secret-value", username: "mallory", displayName: "Mallory", password: "correct horse battery staple" },
    });
    expect(response.statusCode).toBe(403);
  });

  it("creates single-use invite codes and updates notification preferences", async () => {
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret }));
    const alice = await register("alice", "Alice");

    const inviteRes = await app.inject({
      method: "POST",
      url: "/invites",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { expiresInHours: 24 },
    });
    expect(inviteRes.statusCode).toBe(201);
    const code = inviteRes.json().invite.code as string;
    expect(code.length).toBeGreaterThan(8);

    const bobRes = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: {
        inviteCode: code,
        username: "bob",
        displayName: "Bob",
        password: "correct horse battery staple",
      },
    });
    expect(bobRes.statusCode).toBe(201);
    expect(bobRes.json().user.notificationEnabled).toBe(true);

    // Reusing the same invite code is rejected
    const reuseRes = await app.inject({
      method: "POST",
      url: "/auth/register",
      payload: {
        inviteCode: code,
        username: "charlie",
        displayName: "Charlie",
        password: "correct horse battery staple",
      },
    });
    expect(reuseRes.statusCode).toBe(403);
    expect(reuseRes.json().error).toBe("invalid_invite_code");

    // Toggle notification preferences via PATCH /auth/me
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/auth/me",
      headers: { authorization: `Bearer ${alice.token}` },
      payload: { notificationEnabled: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().user.notificationEnabled).toBe(false);

    const meRes = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${alice.token}` },
    });
    expect(meRes.json().user.notificationEnabled).toBe(false);
  });

  it("authenticates via Universal SSO JWT cookie and mobile exchange code", async () => {
    const ssoJwtSecret = "test-sso-jwt-secret-123456";
    ({ app } = buildApp({ databasePath: ":memory:", registrationSecret, ssoJwtSecret }));
    const jwt = signSsoJwtForTest(
      { sub: "taylor.archibald@gmail.com", uid: 1, exp: Math.floor(Date.now() / 1000) + 3600 },
      ssoJwtSecret,
    );

    const ssoRes = await app.inject({
      method: "POST",
      url: "/auth/sso",
      headers: { cookie: `universal_sso_token=${jwt}` },
    });
    expect(ssoRes.statusCode).toBe(200);
    expect(ssoRes.json().user.username).toBe("taylor.archibald@gmail.com");
    expect(ssoRes.json().user.displayName).toBe("Taylor Archibald");

    const badRes = await app.inject({
      method: "POST",
      url: "/auth/sso",
      headers: { cookie: "universal_sso_token=bad.token.value" },
    });
    expect(badRes.statusCode).toBe(401);

    // Mobile callback redirects with one-time sso_code -> exchange mints Polo session
    const cbRes = await app.inject({
      method: "GET",
      url: "/auth/sso/mobile-callback",
      headers: { cookie: `universal_sso_token=${jwt}` },
    });
    expect(cbRes.statusCode).toBe(302);
    const location = cbRes.headers.location as string;
    expect(location.startsWith("immichpolo://?sso_code=")).toBe(true);
    const code = new URL(location).searchParams.get("sso_code")!;

    const exRes = await app.inject({
      method: "POST",
      url: "/auth/sso/exchange",
      payload: { code },
    });
    expect(exRes.statusCode).toBe(200);
    expect(exRes.json().user.id).toBe(ssoRes.json().user.id);

    // Code is single-use
    const replayRes = await app.inject({
      method: "POST",
      url: "/auth/sso/exchange",
      payload: { code },
    });
    expect(replayRes.statusCode).toBe(401);
  });
});
