import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { buildApp } from "../app.js";

it("sends and streams local video without Immich, protects access and replays retries", async () => {
  const directory = await mkdtemp(join(tmpdir(), "polo-local-test-"));
  const registrationSecret = "local-test-secret-123";
  const { app, database } = buildApp({ databasePath: ":memory:", mediaDirectory: directory, registrationSecret });
  try {
    const register = async (username: string) => {
      const r = await app.inject({ method: "POST", url: "/auth/register", payload: { registrationSecret, username, displayName: username, password: "correct horse battery staple" } });
      expect(r.statusCode).toBe(201);
      return r.json() as { token: string; user: { id: string } };
    };
    const alice = await register("alice"), bob = await register("bob"), eve = await register("eve");
    const auth = (token: string) => ({ authorization: "Bearer " + token });
    const thread = await app.inject({ method: "POST", url: "/threads", headers: auth(alice.token), payload: { memberUserIds: [bob.user.id] } });
    const threadId = thread.json().thread.id;
    const url = "/threads/" + threadId + "/posts/upload/local?sendId=" + randomUUID() + "&fileId=" + randomUUID();
    const boundary = "polo-test-boundary";
    const payload = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"test.mp4\"\r\nContent-Type: video/mp4\r\n\r\n0123456789\r\n--" + boundary + "--\r\n";
    const upload = () => app.inject({ method: "POST", url, headers: { ...auth(alice.token), "content-type": "multipart/form-data; boundary=" + boundary }, payload });
    const result = await upload();
    expect(result.statusCode).toBe(201);
    const post = result.json().post;
    expect(post.assets[0].mediaType).toBe("video");
    const path = "/posts/" + post.id + "/assets/" + post.assets[0].id + "/media";
    const response = await app.inject({ method: "GET", url: path, headers: { ...auth(bob.token), range: "bytes=2-5" } });
    expect(response.statusCode).toBe(206);
    expect(response.headers["content-range"]).toBe("bytes 2-5/10");
    expect(response.body).toBe("2345");
    expect((await app.inject({ method: "GET", url: path, headers: auth(eve.token) })).statusCode).toBe(404);
    const replay = await upload();
    expect(replay.statusCode).toBe(200);
    expect(replay.json().post.id).toBe(post.id);
    expect(database.sqlite.prepare("SELECT COUNT(*) AS n FROM local_media").get()).toEqual({ n: 1 });
    expect(database.sqlite.prepare("SELECT COUNT(*) AS n FROM immich_connections").get()).toEqual({ n: 0 });
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
