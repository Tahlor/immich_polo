# Agent instructions

Build Polo as a fast, self-hosted asynchronous video messenger. Read README.md and docs/STANDALONE_POLO.md before work. The new product specification supersedes older mandatory Immich architecture documents.

- Preserve legacy/immich-v0.4, legacy service, database, APK and media; do not deploy master over its state.
- master is the canonical standalone branch; use small verified changes, coordinate concurrent work and document actual test results.
- Never require an Immich connection, provisioning, external API call or metadata-processing pipeline to record, send or watch a native Polo.
- Default record flow: start, talk, stop (automatically sends); no obligatory preview, caption, tag, schedule or send confirmation.
- Retain existing authorization, scheduling, idempotency and watch-state behavior. Every media read checks thread membership and post visibility; do not expose credentials or filesystem paths.
- Stream uploads/playback, avoid buffering whole files, bound resource usage, maintain storage quotas and backups; validate media safely.
- Explicitly distinguish code present, CI passing, deployment verified and real two-phone acceptance.
- Do not switch production hostname until legacy URL and standalone staging pass the gates in docs/STANDALONE_POLO.md.
