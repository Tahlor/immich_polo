# Hosted Polo v1 — controlling product direction (2026-12-16)

Polo is a private Marco Polo-style video messenger. The host supplies all storage on Archimedes/Immich; participants never configure Immich, see server URLs, enter API keys, or need the Immich app. This supersedes earlier product/architecture/MVP instructions requiring participant-managed connections.

## Invariants
- Host-managed isolated Immich accounts/libraries; the owner's personal library must never become a global picker. Existing connections stay valid; do not migrate/delete original media or databases.
- Permanent media lives in Immich, conversations/authorization/watch state in Polo. Temporary recording fragments are explicitly bounded, access-controlled staging, not a permanent duplicate library.
- Every media request is scoped to an authorized conversation or the caller's own library. Never return raw Immich credentials. Invite links and session recovery must work without technical help.
- Source, CI, deployed runtime, and physical-device acceptance are distinct.

## Product acceptance
1. Invite -> SSO or simple Polo registration -> conversation; no storage setup. Unavailable storage never blocks viewing; retry and host repair are automatic/clear.
2. Inbox has search, direct/group conversations, unread counts. Conversation defaults to prominent video/camera stage, horizontal chronological filmstrip, accessible record and gallery actions; retain scheduled-post management. One tap Start/Stop with no extra send confirmation for ordinary recording; review existing media before sharing.
3. Gallery supports phone photos/videos and accessible existing library assets. Exact SHA-1 preflight against current user's accessible library avoids transmitting file bytes if duplicate; canonical asset reused across distinct posts. Existing post idempotency, upload progress, retry, authorization, no cross-user hash oracle.
4. Watch while recording, from beginning or catch up to live. On stop, permanent streams finalize into Immich; interrupted streams recover, no second canonical copy. Live and retention are independent. Temporary messages optionally expire after configured time; expire permissions and temporary bytes, never delete unrelated existing Immich originals. Explicitly describe limits of expiry for recipient copies/backups.
5. Playback speed through 3x where supported, automatic next unwatched, resume, reactions/replies, read receipts, push and deep links. Android primary, mobile web supported; physical devices must prove behavior.

## Delivery order
- P0 hosted provisioning: confirm owner key + admin provisioning on target host; recover partially created isolated users safely; keep owner personal library private, enforce server-managed setup, host alert on failure. No secrets in Git. Existing client now hides settings setup and retries provisioning.
- P0 UI: source now has featured Polo, filmstrip, full history toggle, search, basic group creation, automatic video playback/next unwatched and speed choices. Need screenshot/physical tests, camera-first native surface and group name/membership UX. Do not call the native picker a live stream.
- P0 media reuse: #13 real v3.4.2 preflight endpoint/permission/encoding validation; calculate streaming checksum on device, ownership-scoped lookup, create ordinary idempotent post without uploading matched bytes. For hash failures fall back to normal upload, not a false duplicate.
- P1 live/temporary: spike native camera streaming vs segmented recorder, authenticated upload fragments with resumable sequence, authorized playback manifest/segments, durable finalization, retention cleanup. Prove target phone compatibility before widening rollout.
- P0 reliability: #9 push/deep links, #21 invite flow, #24 authorization/privacy, #19 two phones, #18 deployment and #20 signed APK upgrade.
- Do not expand infrastructure without measured need; no fake UI for unsupported server behavior.

## Release gate
Fresh participant joins and exchanges camera/photo/video Polos with host and group, no API key; host shares personal existing asset without exposing gallery; matching local video produces no upload body; outsider cannot read or infer private asset; interrupted recording/send recovers; live and temporary semantics tested; restart/expiry/backup tests; Android physical and mobile browser tests; deploy exact verified master SHA and publish APK upgrade. 
