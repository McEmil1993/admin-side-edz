"use client";
import {useState} from 'react';
import {Info} from 'lucide-react';
import {readRecipePackage, type ImportedRecipe} from './recipe-package';

async function imagePayload(bytes: Uint8Array) {
  const blob = new Blob([Uint8Array.from(bytes)]);
  const bitmap = await createImageBitmap(blob);
  try {
    if (bitmap.width * bitmap.height > 4000000) throw new Error('A package image exceeds 4 megapixels.');
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Cannot prepare the package image.');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0);
    for (const quality of [0.92, 0.85, 0.75]) {
      const url = canvas.toDataURL('image/jpeg', quality);
      if (url.length < 2700000) return url.split(',')[1];
    }
    throw new Error('A package image cannot be reduced below the 2 MiB upload limit.');
  } finally {bitmap.close();}
}

export function RecipeZipImport({fishIds, editingId, disabled, busyChanged, imported}: {
  fishIds: string[]; editingId?: string; disabled: boolean;
  busyChanged: (busy: boolean) => void; imported: (recipe: ImportedRecipe) => void;
}) {
  const [help, setHelp] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  async function load(file?: File) {
    if (!file) return;
    busyChanged(true); setError(''); setNote(''); setStatus('Reading recipe package…');
    try {
      if (file.size > 64 * 1024 * 1024) throw new Error('ZIP must be at most 64 MiB.');
      const pack = readRecipePackage(new Uint8Array(await file.arrayBuffer()), fishIds, editingId);
      // Decode and validate every image before uploading or changing the editor.
      const prepared = new Map<string, string>();
      for (const [name, bytes] of pack.pictures) prepared.set(name, await imagePayload(bytes));
      const uploaded = new Map<string, string>();
      for (const [name, imageBase64] of prepared) {
        setStatus(`Uploading picture ${uploaded.size + 1} of ${prepared.size}…`);
        const response = await fetch('/api/v1/admin/media', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({imageBase64})});
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Image upload failed. Please retry the ZIP import.');
        uploaded.set(name, result.image);
      }
      imported({...pack.recipe, image:uploaded.get(pack.cover)!, stepImages:pack.steps.map(name => name ? uploaded.get(name)! : null)});
      setNote(pack.nutritionNote || '');
      setStatus(`Imported ${pack.recipe.name}: ${pack.recipe.steps.length} steps, ${uploaded.size} pictures. Review the form, then save. ${pack.warnings.join(' ')}`);
    } catch (err) {setStatus(''); setError((err as Error).message || 'The ZIP could not be imported.');}
    finally {busyChanged(false);}
  }
  return <fieldset className="fish-content-section">
    <legend>Import recipe ZIP</legend>
    <div style={{display:'flex', alignItems:'center', gap:12}}>
      <label style={{flex:1}}>Recipe package (.zip)<input type="file" accept=".zip,application/zip" disabled={disabled} onChange={event => {void load(event.target.files?.[0]); event.target.value='';}}/></label>
      <button type="button" className="icon-button" aria-label="Recipe ZIP format and required files" aria-expanded={help} onClick={() => setHelp(!help)}><Info/></button>
    </div>
    <p className="fine">Import fills this form and uploads its pictures. Review before saving. Existing form values will be replaced after a successful import.</p>
    {help && <div className="empty" style={{textAlign:'left'}}>
      <p>Put one <strong>recipe.json</strong> and its pictures together at the ZIP root, or inside one package folder. Maximum ZIP size: 64 MiB; images: JPEG/PNG/WebP, up to 4 megapixels. PNG images are prepared as JPG for upload.</p>
      <p>Required JSON fields: id, name, fishIds, category (Grilled/Soup/Fried/Stewed), difficulty (Easy/Medium/Hard), minutes, servings, ingredients, steps, source, image. IDs use lowercase letters, numbers and hyphens. Fish IDs must exist in the catalog. Edit recipe keeps its current ID; use a matching package.</p>
      <pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify({id:'escabeche-tilapia',name:'Sweet-and-Sour Tilapia',fishIds:['tilapia'],category:'Fried',difficulty:'Easy',minutes:30,servings:3,ingredients:['600 g tilapia'],steps:['Prepare the fish.','Cook the fish.'],source:'Recipe and image credits',image:'cover.png',stepImages:['step_1.png','step_2.png'],imageIsIllustrative:true},null,2)}</pre>
      <p>Optional: stepImages (one filename or null per step), stepImageSources (one credit per step), and nutrition with serving, values [label/value], source URL, notes. README.txt and instructions.txt are optional; the form uses recipe.json. nutrition.txt is displayed for review; structured nutrition must be in recipe.json to fill Nutrition. Extra files, including a nested ZIP, are ignored.</p>
      <p>After importing, choose Save &amp; enable app sync, then Sync now on the phone to download the recipe and pictures for offline use.</p>
    </div>}
    {status && <p role="status">{status}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {note && <details><summary>Nutrition text for review (no structured nutrition in package)</summary><pre style={{whiteSpace:'pre-wrap'}}>{note}</pre></details>}
  </fieldset>;
}
