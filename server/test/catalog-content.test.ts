import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { catalogSchema, fishSchema } from '@fish2dish/contracts';
import { decodeJsonColumns } from '../src/db.js';
import { freezeCatalogImages } from '../src/catalog-images.js';

const bundled = JSON.parse(await readFile(new URL('../../../app-side/assets/data/catalog.json', import.meta.url), 'utf8'));
test('publishing freezes changed bytes at the same bundled path and deduplicates reused images', async () => {
  const first = catalogSchema.parse(structuredClone(bundled));
  const second = catalogSchema.parse(structuredClone(bundled));
  const loads: string[] = [];
  const saved = new Map<string, Buffer>();
  await freezeCatalogImages(first, async path => {loads.push(path); return Buffer.from(`first-image:${path}`);}, async (sha, bytes) => {saved.set(sha, bytes);});
  assert.ok(first.fish.every(f => f.image.startsWith('media/')));
  assert.equal(loads.length, new Set(loads).size);
  assert.ok(saved.size > 0);
  await freezeCatalogImages(second, async path => Buffer.from(`changed-image:${path}`), async () => {});
  assert.notEqual(first.fish[0].image, second.fish[0].image);
  assert.equal(bundled.fish[0].image.startsWith('assets/'), true);
  assert.ok(first.recipes.filter(r => r.image === first.recipes[0].image).length > 1);
});
test('shared contract preserves fish guidance, metadata and ordered recommendations in release JSON', () => {
  const catalog = structuredClone(bundled);
  const fish = catalog.fish[0];
  catalog.recipes[0].stepImages = catalog.recipes[0].steps.map(() => catalog.recipes[0].image);
  catalog.recipes[0].stepImageSources = catalog.recipes[0].steps.map(() => 'CC0 example credit');
  catalog.recipes[0].nutrition = {serving:'1 portion',notes:'Test fixture',source:'https://example.com/nutrition',values:[{label:'Protein',value:'20 g'}]};
  fish.recipeRecommendations = catalog.recipes.filter((r: {fishIds: string[]}) => r.fishIds.includes(fish.id)).slice(0, 3).map((r: {id: string}) => r.id).reverse();
  const result = catalogSchema.parse(catalog);
  assert.deepEqual(result.fish[0].guidance, fish.guidance);
  assert.deepEqual(result.diseases, catalog.diseases);
  assert.deepEqual(result.recipes[0].stepImages, catalog.recipes[0].stepImages);
  assert.deepEqual(result.recipes[0].nutrition, catalog.recipes[0].nutrition);
  assert.deepEqual(result.fish[0].recipeRecommendations, fish.recipeRecommendations);
  assert.equal(result.fish[0].family, fish.family);
  assert.deepEqual(result, catalogSchema.parse(JSON.parse(JSON.stringify(result))));
});
test('recommendations reject another fish recipe and duplicate IDs', () => {
  const catalog = structuredClone(bundled);
  catalog.fish[0].recipeRecommendations = ['grilled-bangus'];
  assert.equal(catalogSchema.safeParse(catalog).success, false);
  catalog.fish[0].recipeRecommendations = ['grilled-tilapia', 'grilled-tilapia'];
  assert.equal(catalogSchema.safeParse(catalog).success, false);
});
test('guidance rejects malformed cards, unsafe source URLs and invalid review dates', () => {
  for (const edit of [
    (f: any) => f.guidance.benefits[0].title = '',
    (f: any) => f.guidance.sources = ['javascript:alert(1)'],
    (f: any) => f.guidance.reviewed = '2026-02-30',
    (f: any) => f.guidance.contraindications[0].icon = 'unknown',
  ]) {
    const fish = structuredClone(bundled.fish[0]); edit(fish);
    assert.equal(fishSchema.safeParse(fish).success, false);
  }
});
test('MariaDB text JSON and MySQL parsed JSON produce the same catalog record', () => {
  const row = {body: JSON.stringify(bundled), manifest: JSON.stringify({labels: ['tilapia']}), validation: JSON.stringify({valid: true}), name: 'Unchanged'};
  const decoded = {...row, ...decodeJsonColumns(row)};
  assert.deepEqual(decoded.body, bundled);
  assert.deepEqual(decoded.manifest, {labels: ['tilapia']});
  assert.deepEqual({...decoded, ...decodeJsonColumns(decoded)}, decoded);
});
