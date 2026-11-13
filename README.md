# Fish2Dish admin and backend

Next.js/Tailwind and Express share **one Node server and one application container** on port **4555**. There is no Nginx. MySQL 8.4 runs in its own persistent container, as requested separately. The requested phpMyAdmin service is also included on port 9909: three services total (`admin`, `mysql`, `phpmyadmin`), while Next.js/Express still share one application container.

## Run with Docker

From `admin-side/`:

```powershell
node tool/configure-local.mjs
docker compose up -d --build --remove-orphans --wait --wait-timeout 240
docker compose ps
```

Open **http://localhost:4555** for the admin login (`/admin`). API base: **http://localhost:4555/api**; health: `/api/v1/health`. MySQL host access is `127.0.0.1:3307`, database/user `fish2dish`; containers connect to `mysql:3306`.

Configuration is in the ignored `.env`. The helper creates credentials only when missing; existing credentials are retained. Read `ADMIN_EMAIL` and `ADMIN_PASSWORD` there to log in. Changing a MySQL environment password does not rotate an initialized database password. Keep existing credentials and volumes during upgrades.

The unified server is `server/src/unified.ts`. `/api/*` goes directly to Express; other requests go to Next.js. The container runs migrations/seed before starting. Ordinary restart/down/up retains MySQL and model storage; do not use `down -v` unless intentionally deleting this project's data. Existing API/web/gateway containers from the old layout are removed by `--remove-orphans`; named data volumes remain.

The shared seed uses five fish and 40 recipes from `../app-side/assets/data/catalog.json`. Startup does not overwrite administrator edits. To reconcile an older local catalog and explicitly publish it:

```powershell
node --env-file-if-exists=.env --import tsx tool/sync-catalog.mjs --publish
```

This backs up drafts, refuses conflicting edits and verifies the published checksum. The current local database has the shared 40 recipes; no experimental model was automatically published.

## Flutter connection

Chrome debug preview:

```bash
flutter run -d chrome --web-port=9099 --dart-define=API_ORIGIN=http://localhost:4555/api
```

Run that from `app-side/`. Android emulator uses `http://10.0.2.2:4555/api`; a phone uses the laptop LAN IP. Local HTTP is for debug builds; release builds require HTTPS. The app's default remote placeholder remains `https://fishdish.project-domain.site/api` and has not been deployed.

`MOBILE_WEB_ORIGINS` is an exact comma-separated browser allowlist, initially localhost ports 9099/9098 and 127.0.0.1:9099. Update it for a different preview origin. Admin requests use the configured `WEB_ORIGIN`; native clients do not need browser CORS. Public HTTPS deployment needs matching origins and appropriate secure session configuration.

## Accounts and photos

Mobile registration is queued locally, then submitted with its stable operation ID. Login requires the online account. Profile photos use authenticated `GET/PUT /api/v1/me/avatar`; users can access only their own photo. PUT accepts JSON `imageBase64` (decoded limit 512 KiB), checks actual image contents with Pillow, strips metadata and normalizes to JPEG at most 512 pixels. The normalized bytes/hash/revision are stored in MySQL `user_avatars`. GET supports ETag/304. This is separate from fish identification photos, which stay local.

Migration `002_profile_photos.sql` is additive; it preserves existing accounts/catalogs. Photos are persistent database BLOBs; temporary validation files are deleted. Back up MySQL and model storage together.

## Host development and verification

Node.js 24 and a healthy dedicated MySQL are required. From this folder:

```powershell
npm ci
node tool/configure-local.mjs
docker compose up -d --wait mysql
npm run db:migrate
npm run db:seed
npm run dev
```

Stop the Docker `admin` service before binding the same host port. Host commands use `server/.env`; Compose uses root `.env`. Existing files are not overwritten. `npm run dev` starts the same unified server in development mode. For host production, run `npm run build`, then set `NODE_ENV=production` and run `npm start`. No separate Next.js/Express listeners or proxy are required.

```powershell
npm run check
npm test
node tool/verify-docker.mjs
```

Eleven integration tests use only the separately named `fish2dish_test` database, including private avatar ownership, content validation, idempotent updates and ETags. Run a single test process at a time. The Docker smoke check logs in without printing secrets, checks root/UI/API, browser CORS, catalog counts and the three expected services and matching shared image bytes. Evidence: `reports/unified-docker-verification.json`. It does not upload or publish a model.

## Models and contracts

Train/evaluate/export under `model-side/`, upload TFLite plus manifest in the admin, validate, then explicitly publish a compatible catalog/model pair. Docker includes the CPU TensorFlow/Pillow Python validator. Host development needs `MODEL_PYTHON`. Structural validation does not certify recognition accuracy; bundled model 0.1.0 remains experimental. Training does not run inside API upload requests.

Runtime schemas: `contracts/src/index.ts`; generated routes: `contracts/openapi.json`. Regenerate with `npm run contracts:generate`. Draft changes stay private until publication. Profile PATCH supports display-name revision checks; email changes/recovery are still pending. Production backup/restore, email verification, validator isolation and broader device/load testing remain follow-up work.

## Catalog pictures and phpMyAdmin

Open **http://localhost:9909**. Log in as `fish2dish` using `MYSQL_PASSWORD` from the ignored root `.env` (not the admin web password). The server is preconfigured to the existing `mysql` service; phpMyAdmin has no separate database. Port 9909 binds to localhost. Database edits made directly in phpMyAdmin bypass application validation/release history; use the admin editor to publish app content.

Fish, recipe and Overview cards now display the catalog's actual image reference. The same bundled files are served by `/api/v1/media/bundled?image=...` and packaged in Flutter. Recipe category artwork is illustrative; fish cutouts/photos use their own source files. Dalag/karpa photographer credits are in the catalog source notes and `app-side/assets/new-assets/fish/credits.json`.

The fish/recipe editor supports selecting a shared bundled picture or uploading JPEG/PNG/WebP (up to 2 MiB / 4 megapixels). Uploaded images are verified, normalized to JPEG at most 1600 pixels, and stored by content hash in MySQL `catalog_media`. Add attribution/usage rights in source notes. Draft pictures are visible only to administrators. Once referenced by a published snapshot, immutable image URLs are available to mobile clients and remain available for rollback.

Flow: **Save draft ? Models & releases ? create catalog snapshot ? publish**. Snapshot metadata includes every referenced uploaded picture's size, SHA-256 and URL. Flutter downloads/verifies these images and stores them in SQLite v3 together with the catalog activation transaction. A failed image download/checksum keeps the previous catalog. Images remain available offline after restart. Existing image caches remain for favorites and rollback; automatic cleanup is future work.

A newly added fish is catalog content, not a newly trained model class. Train/evaluate/export in Python, upload/validate the model, and publish it with a catalog covering all labels. Compatible model downloads retain their existing integrity/staging checks. No recognition accuracy is inferred from a new photo or fish entry.

For a previously seeded local database, `node --env-file-if-exists=.env --import tsx tool/sync-catalog.mjs --upgrade-media --publish` upgrades only the image/source-credit fields after checking other content for conflicts. It backs up the old draft. Normal startup does not overwrite custom administrator edits. Current verification: 23 Flutter tests (plus two browser-only tests skipped by the native runner), 11 MySQL API tests, production admin build and live shared-image checks.
