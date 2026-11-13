import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { catalogSchema } from '@fish2dish/contracts';

// Explicit maintenance command. Normal startup never overwrites admin edits.
const origin = new URL(process.env.CATALOG_ADMIN_ORIGIN || 'http://localhost:4555');
if (!['localhost', '127.0.0.1'].includes(origin.hostname)) {
  throw new Error('This maintenance command is limited to the local admin stack.');
}
const bundle = catalogSchema.parse(JSON.parse(await readFile(
  new URL('../../app-side/assets/data/catalog.json', import.meta.url), 'utf8')));
const reportDir = new URL('../reports/catalog-sync/', import.meta.url);
await mkdir(reportDir, { recursive: true });
let token;
async function request(path, body) {
  const response = await fetch(new URL(`/api/v1${path}`, origin), {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin.origin,
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`Catalog operation ${path} failed: HTTP ${response.status}`);
  return response.json();
}
function normalized(catalog) {
  const {media, ...content} = catalog;
  return { ...content,
    ...(media?.length ? {media} : {}),
    fish: [...catalog.fish].sort((a, b) => a.id.localeCompare(b.id)),
    recipes: [...catalog.recipes].sort((a, b) => a.id.localeCompare(b.id)) };
}

try {
  token = (await request('/auth/login', {
    email: process.env.ADMIN_EMAIL || 'admin@fish2dish.local',
    password: process.env.ADMIN_PASSWORD,
  })).token;
  const previous = catalogSchema.parse(await request('/admin/catalog'));
  // Reject conflicting edits before writing anything; no custom entry is deleted.
  for (const collection of ['fish', 'recipes']) {
    for (const item of previous[collection]) {
      const incoming = bundle[collection].find(candidate => candidate.id === item.id);
      if (!incoming) throw new Error(`Custom ${collection} entry ${item.id}: reconcile it with the app bundle first.`);
      const comparable = process.argv.includes('--upgrade-media') ? {...incoming,image:item.image,source:item.source===incoming.source ? incoming.source : incoming.source.split(' Photo:')[0]} : incoming;
      assert.deepEqual(item, comparable, `Admin ${collection} entry ${item.id} differs; reconcile edits before importing.`);
    }
  }
  await writeFile(new URL(`before-${Date.now()}.json`, reportDir), JSON.stringify(previous, null, 2) + '\n');
  for (const collection of ['fish', 'recipes']) {
    for (const item of bundle[collection]) {
      const existing = previous[collection].find(existing => existing.id === item.id);
      if (!existing || (process.argv.includes('--upgrade-media') && JSON.stringify(existing)!==JSON.stringify(item))) {
        await request(`/admin/${collection}`, item);
      }
    }
  }
  const draft = catalogSchema.parse(await request('/admin/catalog'));
  assert.deepEqual(normalized(draft), normalized(bundle));
  let manifest = await request('/sync/manifest');
  if (process.argv.includes('--publish')) {
    let alreadyCurrent = false;
    if (manifest.release && !manifest.release.model) {
      const active = await request(new URL(manifest.release.catalog.url, origin).pathname.replace('/api/v1', ''));
      try { assert.deepEqual(normalized(active), normalized(bundle)); alreadyCurrent = true; } catch { /* Publish the new collection. */ }
    }
    if (!alreadyCurrent) {
      const snapshot = await request('/admin/catalog/releases', {});
      await request(`/admin/releases/${snapshot.id}/publish`, { modelId: null });
      manifest = await request('/sync/manifest');
    }
    const response = await fetch(new URL(manifest.release.catalog.url, origin));
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.status, 200);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest.release.catalog.sha256);
    assert.deepEqual(normalized(JSON.parse(bytes.toString('utf8'))), normalized(bundle));
  }
  const report = { fish: bundle.fish.length, recipes: bundle.recipes.length,
    perFish: Object.fromEntries(bundle.fish.map(fish => [fish.id,
      bundle.recipes.filter(recipe => recipe.fishIds.includes(fish.id)).length])),
    appMatchesAdminDraft: true, publishedCatalogVerified: process.argv.includes('--publish'),
    activeReleaseId: manifest.release?.id ?? null, modelPublished: false };
  await writeFile(new URL('verification.json', reportDir), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (token) await request('/auth/logout', {}).catch(() => {});
}
