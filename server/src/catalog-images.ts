import { createHash } from 'node:crypto';
import type { Catalog } from '@fish2dish/contracts';

/** Replace server raster paths with immutable image references in a snapshot. */
export async function freezeCatalogImages(catalog: Catalog, encode: (path: string) => Promise<Buffer>, persist: (sha: string, bytes: Buffer) => Promise<void>) {
  const stepSlots = catalog.recipes.flatMap(recipe => (recipe.stepImages ?? []).map((image, index) => ({recipe, index, image})).filter(slot => slot.image != null));
  const stepItems = stepSlots.map(slot => ({image: slot.image!}));
  const frozen = new Map<string, string>();
  for (const item of [...catalog.fish, ...catalog.recipes, ...(catalog.diseases ?? []), ...stepItems]) {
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
  stepSlots.forEach((slot, index) => {slot.recipe.stepImages![slot.index] = stepItems[index].image;});
}
