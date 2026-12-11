# Implementation roadmap

See also: [`Two-phone milestone`](M1_TWO_PHONE_VERTICAL_SLICE.md) · [`Next moves`](NEXT_MOVES.md) · [`Issue map`](ISSUE_PLAN.md) · [`Local tests`](LOCAL_TESTS.md)

GitHub issues are the executable backlog. Code existing is not the same as runtime acceptance passing.

## Current priority

**#19 is the controlling milestone:** two standalone Android APK installs exchange real existing/new Immich media through Polo on Archimedes and prove scheduled publication across restart.

Generic Docker/self-host polish in #10 follows that proof rather than preceding it.

The [household MVP audit/finish plan](MVP_FINISH_PLAN.md) adds the user-facing release gate after #19. Basic upload feedback/retry, unread/resume, conversation updates, recovery, invites and push are required before inviting the full group. Generic distribution and unneeded platform parity may follow the household release; broader V1 obligations are not marked complete.

## Implemented in repository

- TypeScript/npm workspace; Fastify API; SQLite migrations/Drizzle schema; Expo universal client.
- Polo accounts, hashed bearer sessions, native SecureStore restoration, user discovery, direct/group-ready threads, membership authorization.
- encrypted per-user Immich credentials and owner-only connection routes.
- opt-in `OfficialImmichV3Provider` for current official v3 version/user/search/metadata/thumbnail/video-playback/upload operations.
- fail-closed `IMMICH_PROVIDER=unverified` default until target-server evidence passes.
- existing Immich picker metadata + authenticated thumbnails.
- existing-asset posting without copying canonical media.
- streamed multipart local/device upload into Immich, canonical asset re-fetch/reference, duplicate-aware result.
- #22 shared review/Send/Schedule draft, local captions/defensive EXIF, per-send states and SQLite-backed retry/reconciliation/cancellation. Source/client/API tests are separate from real-media/physical-device acceptance.
- post-scoped image/video proxy, recipient authorization, HTTP Range forwarding for video.
- durable scheduler, idempotent notification outbox, author reschedule/delete, watch/resume state.
- Android client paths for Immich setup, existing picker, phone gallery, camera video recording, image/video rendering, seeking/watch updates, captions, and simple scheduling.
- **2026-12-01 Marco Polo UX & API pass:**
  - `GET /threads` returns `unreadCount` + `lastPost` summary sorted by latest visible activity; `POST /threads` reuses existing untitled 1:1 threads.
  - `GET /threads/:threadId/posts` sorts by publication time and returns current-user `myView` (`firstSeenAt`, `watchedAt`, `playbackPositionMs`).
  - `PATCH /posts/:postId/schedule` and `DELETE /posts/:postId` enforce current thread membership.
  - Client refactored into dark Marco Polo UI: faces-first Inbox with unread badges, virtualized thumbnail-first Thread feed, single active `MediaPlayerModal` (`1x/1.5x/2x` speed, resume, `Next Unwatched →`, delete confirmation), `ImmichPickerModal` (`All/Videos/Photos`), `ComposeModal` (one-tap schedule presets), `SettingsModal` (visible version + Check for Updates), web+native authenticated media, 401-only session clearing, Android `BackHandler`, safe-area insets, and static Expo web deployment at `https://polo.taylorarchibald.com/`.
- **2026-12-11 Phase 1 household MVP pass (`v0.2.0`):**
  - Single-use SHA-256-hashed invite codes (`POST /invites`, `inviteCode` on `/auth/register`) + shareable `?invite=` links and Settings invite generator (`#21`).
  - Owner-only Immich key rotation (`PUT /immich-connections/:connectionId`) preserving `connectionId` so existing posts recover cleanly (`#3`/`#4`).
  - Push registrations (`POST/DELETE /push-registrations`), `PATCH /auth/me` notification preferences, Expo Push outbox delivery worker with per-device tracking and dead-token invalidation, and `?thread=` deep-link routing (`#9`).
  - Fast `arm64-v8a` standalone APK builds (`scripts/build-android-apk.sh`, `v0.2.0` build 2, ~44.5 MB, 5m build) published to both APK channels.
- stable Android package identity, app icon, in-app `release.json` auto-update checks, local ARM64 build script (`scripts/build-android-apk.sh`), and EAS preview APK profile.
- Archimedes systemd/nginx/env/SQLite backup/restore templates.

## Code-present is not UX-complete

#22 addresses explicit send review, local captions, safe optional EXIF and logical
send retry in source. The audit paragraph below is historical; current evidence
belongs to #22. Broader conversation/session/device gates remain outstanding.

At audited SHA `a83e4919ce97da6cc7ba1f6ae7ff30e848027d7e`, PostView writes do not yet round-trip into client unread/resume; reschedule/delete APIs have no UI; picker selection immediately sends; phone/camera captions are omitted; and transient startup failures clear the session. Conversation summaries/automatic refresh, push delivery and invite onboarding remain unfinished. See the [ranked findings and acceptance checks](MVP_FINISH_PLAN.md#findings-ranked-by-user-impact). These are source findings, not physical-device test results.

## Runtime gates

### #11 — Immich version + minimum API-key permissions

**Code state:** concrete v3 adapter exists.

**Gate:** Archimedes must prove the exact deployed v3 version and least-privilege permissions. Do not broaden permissions to hide a failed operation.

### #12 — existing media / thumbnail / video ranges

**Code state:** search, picker thumbnail, post media proxy, Android playback/seek are implemented against the v3 contract.

**Gate:** prove pagination, thumbnail semantics, middle/repeated Range responses, missing/deleted media, and public nginx behavior on the real server.

### #13 — upload / duplicate / processing readiness

**Code state:** phone/camera bytes stream Polo -> provider -> Immich; Polo stores canonical returned asset reference.

**Gate:** prove exact multipart behavior, duplicate semantics, readiness timing, interrupted upload cleanup/retry, and retrieval of canonical media on Archimedes.

### #14 / #20 — physical standalone Android

**Code state:** native client and APK build profile exist.

**Gate:** build an actual APK, install it on physical Android devices, prove SecureStore persistence, media actions, server outage recovery, and later upgrade behavior. Expo Go does not count.

### #15 / #16 / #17 — bootstrap/auth/scheduler runtime

Fresh clone/install, persistent multi-user authorization, and restart/race scheduling evidence remain explicit runtime gates even though their application code exists.

### #18 — Archimedes deployment

**Code state:** reusable deployment templates exist under `deploy/archimedes/` plus [`DEPLOYMENT_ARCHIMEDES.md`](DEPLOYMENT_ARCHIMEDES.md).

**Gate:** local agent works on **Archimedes**, verifies port/path/Node version, installs systemd/nginx/local SQLite, and uses local Immich origin `http://127.0.0.1:2283`. Pi3 stays storage only.

**Observed 2026-10-04:** API infrastructure is deployed at
`https://polo.taylorarchibald.com` on loopback `13060`, with local SQLite,
bearer auth, restart/crash persistence, protected secrets, and online
backup/restore verified. Provider remains `unverified`; actual Polo-to-Immich
media locality, upload and video Range acceptance are **BLOCKED** pending
#11–#13 and a dedicated scoped test key. See #18 for exact SHA/evidence.
Infrastructure passing does not close this acceptance gate or #19.

### #9 — push notifications

Notification outbox exists; provider/device registration/retry/deep-link delivery remains implementation work.

### #21 — invite onboarding

Manual household bootstrap secret works, but normal invitees should eventually use short-lived single-use invite codes/deep links. This follows the core media loop unless onboarding itself blocks the second tester.

### #10 — generalized self-host V1

Package/document generic deployment only after #19 proves the real behavior. Reuse the same media/auth/scheduling invariants rather than building a second architecture.

## Execution order

```text
#11 version/permissions -----+
#12 search/thumb/range ------+--> enable official-v3 on #18 Archimedes deployment
#13 upload/dedup/readiness --+                         |
                                                       v
#20 standalone APK --> #14 physical Android -------> #19 TWO-PHONE MEDIA LOOP
                                                       |
#16 auth persistence ---------------------------------+
#17 scheduler restart --------------------------------+
                                                       |
                                                       +--> #9 push/deep links
                                                       +--> #21 invite UX
                                                       +--> #10 generic packaging
```

## Verification

Repository CI must be green for the tested SHA, but CI does not substitute for #11–#20 runtime evidence. Every real-server/device failure reports the first failed transition and one of PASS / FAIL / BLOCKED / NOT_DUE / ATTEMPTED_UNVERIFIED / INCOMPLETE_EVIDENCE.

## Household finish order after the first media loop

1. #8: conversation-first inbox/timeline, correct chronology, unread/resume/Next and request isolation.
2. #4–#8: shared preview/Send, local captions, old-media access, upload feedback/retry, media recovery and schedule/delete controls.
3. #21/#9: invites, guided setup/recovery, push and notification navigation.
4. #14/#16–#20: real household acceptance, privacy checks, backup restore and APK upgrade.

Provider-independent client correctness fixes can proceed while #11–#13 runtime evidence is collected. Use existing issues rather than creating a parallel backlog.

## After the household MVP

Finish broader V1 platform/generic deployment obligations as needed. Prioritize further features from observed use: robust background/resumable upload, elaborate autoplay, group UX, semantic Immich search, reactions/replies, transcription, voice-only posts, offline support, migration/import tooling. Basic upload progress/retry and unread/resume are **not** deferred.

Never add separate permanent media storage as a shortcut.
