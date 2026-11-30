import { createHash } from 'node:crypto';
import type { Catalog } from '@fish2dish/contracts';

/** Replace server raster paths with immutable image references in a snapshot. */
export async function freezeCatalogImages(catalog: Catalog, encode: (path: string) => Promise<Buffer>, persist: (sha: string, bytes: Buffer) => Promise<void>) {
  const frozen = new Map<string, string>();
  for (const item of [...catalog.fish, ...catalog.recipes, ...(catalog.diseases ?? [])]) {
    if (!item.image.startsWith('assets/') || item.image.endsWith('.svg')) continue;
    let image = frozen.get(item.image);
    if (!image) {
      const bytes = await encode(item.image);
      const sha = createHash('sha256').update(bytes).digest('hex');
      await persist(sha, bytes);
      image = `media/${sha}.jpg`;
      frozen.set(item.image, image);
    }
    item.image = image;
  }
}
