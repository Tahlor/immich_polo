# Polo

Self-hosted, asynchronous video conversations. Formerly Immich Polo.

**Product invariant:** Recording, sending and watching ordinary Polos must not depend on an external media service. Polo owns new message media; Immich and other sources are optional integrations.

The existing Immich-first release is preserved at [legacy/immich-v0.4](https://github.com/Tahlor/immich_polo/tree/legacy/immich-v0.4) (cf331f2570e9c518cd755374d73e00e99dce4f0e). Do not overwrite its deployment, database, APK or media.

## New product contract
Read [docs/STANDALONE_POLO.md](docs/STANDALONE_POLO.md) first. Earlier documents about mandatory Immich storage are historical and superseded where inconsistent.

Current first implementation on master:
- Local streamed multipart upload, durable post publication and retry identity, authenticated HTTP byte-range playback.
- Camera capture immediately initiates sending rather than opening the caption/schedule composer.
- Local gallery sends work without Immich.
- Existing Immich references and optional provider remain supported.
- Native in-app recording, live segment streaming, durable on-device queue, video previews and production cutover are not yet verified or complete.

## Development
Node.js 22.14+, npm ci, npm run check. Configure separate DATABASE_PATH and POLO_MEDIA_DIRECTORY for standalone deployment. Never reuse the legacy service's data directory for a staging deployment. Default POLO_MEDIA_DIRECTORY is the media directory next to the SQLite database. Production storage must be private and included with the database in backups. Do not serve raw media directly via nginx.

See [legacy documentation](https://github.com/Tahlor/immich_polo/tree/legacy/immich-v0.4/docs) for the earlier architecture and existing API behavior.
