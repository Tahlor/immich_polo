CREATE TABLE local_media (id TEXT PRIMARY KEY NOT NULL, content_type TEXT NOT NULL, byte_size INTEGER NOT NULL CHECK(byte_size > 0), created_at INTEGER NOT NULL);
ALTER TABLE post_assets RENAME TO post_assets_legacy;
DROP INDEX post_assets_position_uq;
DROP INDEX post_assets_immich_idx;
CREATE TABLE `post_assets` (
  `id` text PRIMARY KEY NOT NULL,
  `post_id` text NOT NULL,
  `position` integer NOT NULL,
  `immich_connection_id` text,
  `immich_asset_id` text,
  `local_media_id` text,
  `media_type` text NOT NULL,
  `width` integer,
  `height` integer,
  `duration_ms` integer,
  `captured_at` integer,
  CHECK ((local_media_id IS NOT NULL AND immich_connection_id IS NULL AND immich_asset_id IS NULL) OR (local_media_id IS NULL AND immich_connection_id IS NOT NULL AND immich_asset_id IS NOT NULL)),
  FOREIGN KEY (`local_media_id`) REFERENCES `local_media`(`id`) ON DELETE restrict,
  FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`immich_connection_id`) REFERENCES `immich_connections`(`id`) ON UPDATE no action ON DELETE restrict
);
CREATE UNIQUE INDEX `post_assets_position_uq` ON `post_assets` (`post_id`, `position`);
CREATE INDEX `post_assets_immich_idx` ON `post_assets` (`immich_connection_id`, `immich_asset_id`);
INSERT INTO post_assets (id,post_id,position,immich_connection_id,immich_asset_id,media_type,width,height,duration_ms,captured_at)
SELECT id,post_id,position,immich_connection_id,immich_asset_id,media_type,width,height,duration_ms,captured_at FROM post_assets_legacy;
DROP TABLE post_assets_legacy;
CREATE INDEX post_assets_local_idx ON post_assets(local_media_id);
