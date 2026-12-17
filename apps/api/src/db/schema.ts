import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    displayName: text("display_name").notNull(),
    authSubject: text("auth_subject").notNull(),
    passwordHash: text("password_hash"),
    notificationEnabled: integer("notification_enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [uniqueIndex("users_auth_subject_uq").on(table.authSubject)],
);

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    createdAt: timestamp("created_at").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    lastUsedAt: timestamp("last_used_at").notNull(),
  },
  (table) => [
    uniqueIndex("auth_sessions_token_hash_uq").on(table.tokenHash),
    index("auth_sessions_user_idx").on(table.userId),
    index("auth_sessions_expiry_idx").on(table.expiresAt),
  ],
);

export const immichConnections = sqliteTable(
  "immich_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    baseUrl: text("base_url").notNull(),
    credentialCiphertext: text("credential_ciphertext").notNull(),
    immichUserId: text("immich_user_id"),
    serverVersion: text("server_version"),
    lastVerifiedAt: timestamp("last_verified_at"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [index("immich_connections_user_idx").on(table.userId)],
);

export const threads = sqliteTable("threads", {
  id: text("id").primaryKey(),
  title: text("title"),
  createdAt: timestamp("created_at").notNull(),
});

export const threadMembers = sqliteTable(
  "thread_members",
  {
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at").notNull(),
    lastReadAt: timestamp("last_read_at"),
  },
  (table) => [
    primaryKey({ columns: [table.threadId, table.userId] }),
    index("thread_members_user_idx").on(table.userId),
  ],
);

export const posts = sqliteTable(
  "posts",
  {
    id: text("id").primaryKey(),
    threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull().references(() => users.id, { onDelete: "restrict" }),
    replyToPostId: text("reply_to_post_id"),
    caption: text("caption"),
    status: text("status", { enum: ["scheduled", "published", "cancelled", "failed"] }).notNull(),
    createdAt: timestamp("created_at").notNull(),
    visibleAt: timestamp("visible_at").notNull(),
    publishedAt: timestamp("published_at"),
  },
  (table) => [
    index("posts_thread_visible_idx").on(table.threadId, table.status, table.visibleAt),
    index("posts_author_idx").on(table.authorId),
  ],
);

export const sendRequests = sqliteTable("send_requests", {
  authorId: text("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sendId: text("send_id").notNull(),
  threadId: text("thread_id").notNull().references(() => threads.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  state: text("state", { enum: ["processing", "failed", "completed", "cancelled"] }).notNull(),
  leaseToken: text("lease_token"),
  leaseUntil: timestamp("lease_until"),
  assetId: text("asset_id"),
  uploadDuplicate: integer("upload_duplicate", { mode: "boolean" }),
  postId: text("post_id").references(() => posts.id, { onDelete: "set null" }),
  responseJson: text("response_json"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
}, (table) => [primaryKey({ columns: [table.authorId, table.sendId] })]);

export const localMedia = sqliteTable("local_media", {
  id: text("id").primaryKey(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  createdAt: timestamp("created_at").notNull(),
});
export const postAssets = sqliteTable(
  "post_assets",
  {
    id: text("id").primaryKey(),
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    immichConnectionId: text("immich_connection_id").references(() => immichConnections.id, { onDelete: "restrict" }),
    immichAssetId: text("immich_asset_id"),
    localMediaId: text("local_media_id").references(() => localMedia.id, { onDelete: "restrict" }),
    mediaType: text("media_type", { enum: ["image", "video"] }).notNull(),
    width: integer("width"),
    height: integer("height"),
    durationMs: integer("duration_ms"),
    capturedAt: timestamp("captured_at"),
  },
  (table) => [
    uniqueIndex("post_assets_position_uq").on(table.postId, table.position),
    index("post_assets_immich_idx").on(table.immichConnectionId, table.immichAssetId),
  ],
);

export const postViews = sqliteTable(
  "post_views",
  {
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    firstSeenAt: timestamp("first_seen_at").notNull(),
    watchedAt: timestamp("watched_at"),
    playbackPositionMs: integer("playback_position_ms"),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })],
);

export const notificationOutbox = sqliteTable(
  "notification_outbox",
  {
    id: text("id").primaryKey(),
    postId: text("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    eventType: text("event_type").notNull(),
    createdAt: timestamp("created_at").notNull(),
    deliveredAt: timestamp("delivered_at"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (table) => [
    uniqueIndex("notification_outbox_post_uq").on(table.postId),
    uniqueIndex("notification_outbox_event_key_uq").on(table.eventKey),
    index("notification_outbox_pending_idx").on(table.deliveredAt, table.createdAt),
  ],
);

export const pushRegistrations = sqliteTable(
  "push_registrations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    token: text("token").notNull(),
    platform: text("platform").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
    invalidatedAt: timestamp("invalidated_at"),
  },
  (table) => [
    uniqueIndex("push_registrations_token_uq").on(table.provider, table.token),
    index("push_registrations_user_idx").on(table.userId),
  ],
);

export const invites = sqliteTable(
  "invites",
  {
    id: text("id").primaryKey(),
    codeHash: text("code_hash").notNull(),
    createdByUserId: text("created_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    usedByUserId: text("used_by_user_id").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("invites_code_hash_uq").on(table.codeHash),
    index("invites_created_by_idx").on(table.createdByUserId),
  ],
);

export const notificationDeliveries = sqliteTable(
  "notification_deliveries",
  {
    outboxId: text("outbox_id").notNull().references(() => notificationOutbox.id, { onDelete: "cascade" }),
    registrationId: text("registration_id").notNull().references(() => pushRegistrations.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["sent", "failed"] }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    deliveredAt: timestamp("delivered_at"),
  },
  (table) => [primaryKey({ columns: [table.outboxId, table.registrationId] })],
);
