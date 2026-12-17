# Standalone Polo — controlling product specification (2026-12-17)

## Direction
Same repository, master is standalone Polo, legacy/immich-v0.4 preserves original Immich-first app. Target canonical URL https://polo.taylorarchibald.com; legacy URL https://polo-legacy.taylorarchibald.com. Keep both live, separate state and artifacts. Legacy URL/name is proposed operational naming; confirm actual DNS/TLS before cutover.

Ordinary camera recording and phone uploads use Polo-owned storage. The recipient does not need Immich, a Google account or provider credentials. External media may be referenced only when stable, authorized and revocable, otherwise import a copy with consent. The original Immich integration may be reused, but automatic provisioning is not a dependency.

## UX
Open conversation, camera ready. One tap starts recording; one tap stops and automatically sends. No mandatory review or caption. The first slice uses OS image-picker camera result and skips the Polo composer; replace it with in-app camera for the final flow. Keep gallery/media-picker and optional caption/schedule features off the critical path. Show sending/queued/sent/failed accurately, allow cancel while recording, preserve retries across app restarts. Do not imply a recording was sent until the server confirms.

## Implementation / acceptance
1. Native store: streaming writes to private disk, persistent asset metadata, authorization on every read, HTTP ranges, idempotent sends. Initial implementation supports the existing multipart client; metadata/thumbnail generation, MIME validation, quotas, orphan reconciliation, backups and disk monitoring remain release gates.
2. Camera: native preview, camera/mic permissions, start/stop, cancel, switch cameras; persist pending file before queueing. Add resilient offline queue and retry without duplicates. Real devices must not require OS review screen.
3. Playback: real thumbnails, duration, watch progress, compatible video codecs, fast-start MP4 and measured time to first frame. Build progressive recording segments and live playback next; don't claim it until two-phone verified.
4. Sharing: gallery, Android share target; optional Immich and Google Photos media picker/import, stable authorized references when provider supports them. Never store long-lived public tokens in messages.
5. Deployment: preserve immutable legacy baseline and existing APK; publish legacy release/tag if authorized tooling available. Clone/configure separate service, database, media root, port and backup target for standalone. Keep legacy service running. Verify new legacy hostname DNS/TLS, login, existing history, media playback, native APK compatibility. Old APKs may hard-code canonical URL: provide a separate legacy APK pointing to legacy URL and a compatible update/migration path. Do not silently send users to an empty database. Decide explicitly whether to copy accounts/history (never destructive; do not duplicate notification delivery or share live database).
6. Stage new app, build APK and test two actual phones with Immich disconnected. Verify ordinary camera/gallery posts, seek/range, denied access by unrelated user, restart persistence, retries, disk/quota, nginx limits and HTTPS. Only then switch canonical host; keep rollback config and legacy URL. Report exact deployed SHA, health, test evidence and APK download URL.

## First implementation limits
No native embedded camera yet; OS capture may have its own confirmation. No live segment upload, automatic persistent client queue, native video thumbnail generation or complete metadata, quota/garbage-collection and backup integration yet. These are release gates, not completed features. No production URL or DNS change has been performed by this source commit.
