# Fish content administration and offline sync

## Recipe procedures, nutrition and extra-large editor

The admin editor now expands to 1180px on large displays while fitting mobile screens. Recipes use individual procedure cards: add/remove/reorder instructions and upload a separate JPEG/PNG/WebP for each step, with optional author/source/license credit. The instruction and its image move together. A step without an image shows a placeholder in guided cooking instead of repeating the finished dish photo.

Optional nutrition includes serving basis, named values with units, source URL and notes. Enter values from your reviewed recipe calculation/source; the app does not invent nutrition. All fields travel inside the existing catalog: `steps`, aligned nullable `stepImages`, aligned `stepImageSources`, and optional `nutrition`. Step images join the same published metadata, authorization, checksum-download and SQLite media flow. The existing catalog limit remains 100 distinct downloaded pictures and 60 MiB total; shared pictures are deduplicated.

Save & enable app sync, then app Sync now installs recipe ingredients, procedure, nutrition and pictures together. Deploy the updated backend/frontend and install the updated APK once for these new fields. Subsequent compatible edits are data updates. Sample CC0 static illustrations and license/source notes are in `reports/recipe-step-samples/`; they are optional uploads rather than automatically assigned images.

## Fish Diseases

The admin sidebar now includes **Fish Diseases**. Add/edit a stable ID, name, category, symptoms, causes, treatment/management, HTTPS evidence source and shared/uploaded image. **Save & enable app sync** saves the record and publishes the catalog. **Save draft only** does not change mobile data. Existing draft catalogs without a diseases key receive the four bundled reference records during the normal seed/startup step; existing disease lists, including deliberately empty lists, are retained.

The additive `diseases[]` field is stored in the same MariaDB/MySQL draft/published JSON and SQLite catalog as fish and recipes. Images use `catalog_media`, verified downloads and offline rendering. The image endpoint checks published disease references too. Open Library → Fish Diseases in the updated app after **Sync now**; an open disease page refreshes on catalog activation. Older server catalogs without `diseases` retain the app's legacy offline references. An explicit empty disease list displays no records.

Deploy the matching admin/backend and rebuild/install the updated app once. Subsequent disease edits and photo uploads arrive through manual sync without another APK build. This feature does not turn the fish-species classifier into a disease diagnosis model.

Image/field repair amendment: the public production snapshot observed as release #3 still contained only basic fish keys (no guidance, family, size or weight) and no media descriptors. The attached editor form included those fields, so connectivity alone was insufficient: the published payload lacked them. The updated editor checks `/health` for `catalogContentVersion: 2` before saving and compares the canonical saved response with the submitted record. It keeps the form open on an outdated backend or field loss.

New snapshots convert allowlisted server raster assets to immutable SHA-addressed JPEG media as well as including uploaded images. This prevents an older APK's `assets/...` bytes from masking server image changes at the same path. Transparent input is composited on white. SVG placeholders remain bundled. Manual sync rechecks the published JSON and verifies cached images on every click, repairs changed/missing content even for an existing release ID, and replaces corrupted SQLite media rows with verified bytes. Unchanged successful checks retain the prior fallback.

Fish Details displays every populated core field, including family, habitat, size, weight and source. All guidance cards render in their respective tabs; the image strip intentionally previews only three recommendations, with the full selection under Recipe Recommendations. Open recipe details now reload installed content and photos after sync as well.

Roll out matching frontend/backend source together (Docker Compose: `docker compose up -d --build admin` on the production host). Verify `/api/v1/health` returns `catalogContentVersion: 2`, reopen the fish editor, restore any missing draft fields from your source notes, and use **Save & enable app sync**. Build/install the updated app once, then press **Sync now**. Thereafter compatible data/photo changes do not require rebuilding the APK. These edits did not deploy or alter production records.

Update: the default fish/recipe action is now **Save & enable app sync**, which saves the draft and creates/publishes a new catalog snapshot. **Save draft only** remains available. To publish edits already saved earlier, use **Publish saved changes for app sync** in Fish catalog or Recipes. Publication retains the active validated model; it does not silently switch the classifier. This publishes the entire saved catalog, including other saved draft edits.

Production inspection on 30 November 2026 found public release sequence 2 with no `guidance` field for any of its five fish. Sync could not obtain guidance from that published snapshot regardless of what the private draft contained. No production data was mutated during inspection. Deploy the updated admin/backend before using the new actions; existing production can also publish a newly created snapshot through Models & releases.

The updated app shows the installed release and number of fish with populated guidance, refreshes an open Fish Details page on successful installation, and reuses an already-installed identical model instead of blocking text/image changes on another model download. These source changes require one new app build; they were not deployed or built into an APK here.

## Admin workflow

1. Open **Fish catalog → Edit**. Edit the common/local/scientific names, description, habitat, source, shared fish picture, family, water classification, origin, size and weight.
2. Add, change or remove cards under **Benefits**, **Precautions**, and **Contraindications**. Each card has a title and details. Enter evidence URLs and the actual content review date; saving a draft does not verify health claims.
3. Open **Recipes → Edit** to choose the applicable fish, ingredients, instructions, and upload the dish picture. Uncheck **Image is illustrative** only for a photo that depicts that dish. The existing upload workflow stores normalized JPEG bytes in the database; no remote image URL is needed by the phone.
4. Back in the fish editor, choose recipes under **Recipe Recommendations & preview images**. Use the up/down controls to order them. The first three appear as the image strip on Fish Details. A recipe must explicitly include that fish in `fishIds`. An empty selection means no recommendations; an absent field in an older catalog falls back to all linked recipes.
5. Save the draft. In **Models & releases**, create a catalog snapshot, select the new snapshot and publish it. A catalog-only publication is sufficient for text/recipe/photo changes; no model retraining is needed. A new classifier species still requires a compatible trained model.
6. On the phone, open **App Settings → Sync & storage → Sync now** while online. The app downloads the published catalog and required photos, validates their checksums and fields, and commits them to SQLite together. Reopen Fish Details to see the installed version. Offline use works after installation.

Draft save writes to MariaDB immediately. Mobile installation requires explicit publication followed by manual sync. Account registration/photo synchronization can still run automatically, but it does not install catalog changes.

## MariaDB/MySQL and SQLite mapping

The existing project stores a catalog document in database JSON/text columns; it does not use separate SQL columns for every screen. There is no destructive schema migration for this feature. Field names, types, IDs, order and image references are shared through `contracts/src/index.ts` and the Flutter validator in `lib/data/fish_content.dart`.

| Server MariaDB/MySQL | Mobile SQLite | Shared content |
| --- | --- | --- |
| `draft_catalog.body` | Not downloaded | Editable admin draft |
| `catalogs.body` (published immutable snapshot) | `state.value` where `key='catalog'` | `fish[]`, `recipes[]`, `media[]` |
| `catalogs.body.fish[].guidance` | Same nested path in stored catalog | Benefits, precautions, contraindications, tips, source URLs, review date |
| `catalogs.body.fish[].recipeRecommendations` | Same nested path | Ordered recipe IDs |
| `catalogs.body.recipes[].fishIds` | Same nested path | Applicable fish IDs |
| `catalogs.body.recipes[].image` | Same nested path | Bundled path or `media/<sha256>.jpg` |
| `catalog_media` (`sha256`, `mime`, `body`, `bytes`) | `catalog_media` (`image`, `bytes`) | Same SHA-addressed JPEG bytes; sync verifies size and hash |
| `active_release` / `releases` | `state` where `key='release'` | Installed catalog/model release identity |

SQLite and MariaDB use different SQL storage types; the shared JSON contract is the compatibility boundary. MariaDB commonly returns JSON as text while MySQL commonly returns decoded JSON. The database adapter now handles both forms. Publishing and download retain all fish guidance fields and metadata.

Do not edit published snapshots directly in phpMyAdmin: use a new draft and publication so the phone receives a new release ID. Repeated sync of the same release does not reinstall it. A downloaded server catalog is authoritative; the bundled catalog does not inject missing guidance into it on restart.

For an existing MariaDB installation, set `server/.env` `DATABASE_URL` to the actual server using the `mysql://` URI scheme required by the mysql2 driver. Keep credentials private. The checked-in Docker Compose stack still uses MySQL 8.4; this change does not convert an existing database or switch its storage volume. The phone's `API_ORIGIN` must point to the reachable backend API; release APKs require HTTPS.

## Validation

- Server contract tests cover field retention, recipe ordering, cross-species/duplicate rejection, invalid sources/cards/dates, and MariaDB text JSON decoding.
- SQLite sync tests cover manual installation, background sync preserving the old catalog, offline reopening with new text/images, and failed updates retaining the previous catalog.
- The live API test also covers draft save → snapshot → publish → download for fish guidance and recommendations; it requires an isolated reachable `TEST_DATABASE_URL` database named `fish2dish_test`.

No APK is built by this change. Rebuild the app once to include the new content fields and manual catalog installation behavior; subsequent compatible published content changes install through Sync now.
