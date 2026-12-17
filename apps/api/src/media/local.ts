import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Readable } from "node:stream";
import type Database from "better-sqlite3";
import type { FastifyReply } from "fastify";

export const LOCAL_MEDIA_TYPES = new Set(["image/jpeg","image/png","image/webp","image/gif","image/heic","image/heif","video/mp4","video/quicktime","video/webm","video/3gpp","video/x-m4v","video/mpeg"]);
export type LocalMedia = { id: string; content_type: string; byte_size: number };
function mediaPath(directory: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Invalid stored media ID");
  return resolve(directory, id);
}
export function getLocalMedia(sqlite: Database.Database, id: string): LocalMedia | undefined {
  return sqlite.prepare("SELECT id, content_type, byte_size FROM local_media WHERE id=?").get(id) as LocalMedia | undefined;
}
export async function storeLocalMedia(sqlite: Database.Database, directory: string, file: Readable & { truncated?: boolean }, contentType: string): Promise<LocalMedia> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const id = randomUUID(), final = mediaPath(directory, id), temporary = final + ".partial";
  try {
    await pipeline(file, createWriteStream(temporary, { flags: "wx", mode: 0o600 }));
    if (file.truncated) throw Object.assign(new Error("upload_too_large"), { statusCode: 413 });
    const size = (await stat(temporary)).size;
    if (!size) throw Object.assign(new Error("empty_upload"), { statusCode: 400 });
    await rename(temporary, final);
    sqlite.prepare("INSERT INTO local_media (id,content_type,byte_size,created_at) VALUES (?,?,?,?)").run(id, contentType, size, Date.now());
    return { id, content_type: contentType, byte_size: size };
  } catch (error) {
    await rm(temporary, { force: true });
    await rm(final, { force: true });
    throw error;
  }
}
export async function sendLocalMedia(reply: FastifyReply, directory: string, media: LocalMedia, range: string | undefined, thumbnail: boolean) {
  if (thumbnail && media.content_type.startsWith("video/")) return reply.code(404).send({ error: "video_preview_not_generated" });
  const path = mediaPath(directory, media.id);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile() || info.size !== media.byte_size) return reply.code(410).send({ error: "media_missing" });
  const size = info.size;
  reply.header("Content-Type", media.content_type).header("X-Content-Type-Options", "nosniff")
    .header("Cache-Control", "private, no-store").header("Accept-Ranges", "bytes");
  let start = 0, end = size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    const invalid = () => reply.header("Content-Range", "bytes */" + size).code(416).send();
    if (!match || (!match[1] && !match[2])) return invalid();
    if (!match[1]) {
      const suffix = Number(match[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) return invalid();
      start = Math.max(0, size - suffix);
    } else {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start) return invalid();
    reply.code(206).header("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  return reply.header("Content-Length", end - start + 1).send(createReadStream(path, { start, end }));
}
