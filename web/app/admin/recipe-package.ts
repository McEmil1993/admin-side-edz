import {unzipSync, strFromU8} from 'fflate';
import {recipeSchema, type Recipe} from '@fish2dish/contracts';

const placeholder = 'assets/images/dish.svg';
export function readRecipePackage(bytes: Uint8Array, fishIds: string[], editingId?: string) {
  if (bytes.length > 64 * 1024 * 1024) throw new Error('ZIP must be at most 64 MiB.');
  let count = 0, total = 0;
  const files = unzipSync(bytes, {filter: entry => {
    if (++count > 256 || entry.originalSize > 32 * 1024 * 1024 || (total += entry.originalSize) > 128 * 1024 * 1024) throw new Error('ZIP contains too many files or too much expanded data.');
    if (entry.name.includes('\\') || entry.name.startsWith('/') || entry.name.split('/').some(p => p === '..' || p === '.')) throw new Error('ZIP contains an unsafe file path.');
    return !entry.name.endsWith('/') && !entry.name.startsWith('__MACOSX/') && /\.(json|txt|png|jpe?g|webp)$/i.test(entry.name);
  }});
  const manifests = Object.keys(files).filter(name => /(^|\/)recipe\.json$/.test(name));
  if (!Object.values(files).some(data => data.length)) throw new Error('The ZIP is empty. Include recipe.json with recipe details to import.');
  if (manifests.length !== 1) throw new Error('Include exactly one recipe.json, at the ZIP root or inside one package folder.');
  const manifest = manifests[0], base = manifest.slice(0, -'recipe.json'.length);
  const manifestText = strFromU8(files[manifest]).replace(/^\uFEFF/, '').trim();
  if (!manifestText) throw new Error('recipe.json is empty. Add recipe details before importing.');
  const raw = JSON.parse(manifestText);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('recipe.json must contain a recipe object.');
  if (editingId && raw.id !== editingId) throw new Error(`This package is for ${raw.id}. Open that recipe to edit it, or use Add recipe.`);
  const parsed = recipeSchema.safeParse({...raw, image: placeholder, stepImages: undefined});
  if (!parsed.success) throw new Error('Invalid recipe.json: ' + parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '));
  const recipe = parsed.data;
  if (recipe.fishIds.some(id => !fishIds.includes(id))) throw new Error('The package refers to a fish species that is not in the admin catalog.');
  if (raw.stepImages !== undefined && !Array.isArray(raw.stepImages)) throw new Error('stepImages must be an array of filenames or null.');
  const pictures = new Map<string, Uint8Array>();
  const warnings: string[] = [];
  if (raw.stepImages?.length > recipe.steps.length) warnings.push('Extra step images without matching instructions were ignored.');
  recipe.stepImageSources = recipe.steps.map((_, index) => recipe.stepImageSources?.[index] ?? '');
  function picture(value: unknown, label: string): string | null {
    if (value === null || value === undefined || value === '') {warnings.push(`${label}: no image provided.`); return null;}
    if (typeof value !== 'string' || !/^[^/\\]+\.(png|jpe?g|webp)$/i.test(value)) throw new Error('Image references must be local JPEG, PNG or WebP filenames beside recipe.json.');
    let filename = value;
    if (!files[base + filename]) {
      const stem = value.replace(/\.[^.]+$/, '');
      const matches = Object.keys(files).filter(path => path.startsWith(base) && !path.slice(base.length).includes('/') && path.slice(base.length).replace(/\.[^.]+$/, '') === stem && /\.(png|jpe?g|webp)$/i.test(path));
      if (matches.length === 1) {filename = matches[0].slice(base.length); warnings.push(`Used ${filename} for ${value}.`);}
    }
    const data = files[base + filename];
    if (!data?.length) {warnings.push(`${label}: missing or empty image ${value}; skipped.`); return null;}
    pictures.set(filename, data);
    return filename;
  }
  const cover = picture(raw.image, 'Cover');
  const steps = recipe.steps.map((_, index) => picture(raw.stepImages?.[index], `Step ${index + 1}`));
  const notes = Object.keys(files).find(name => name === base + 'nutrition.txt');
  return {recipe, cover, steps, pictures, warnings, nutritionNote: notes && !recipe.nutrition ? strFromU8(files[notes]).slice(0, 12000) : undefined};
}

export type ImportedRecipe = Recipe;
