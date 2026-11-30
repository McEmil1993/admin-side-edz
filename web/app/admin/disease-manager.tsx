"use client";
import {useState, type FormEvent} from 'react';
import {bundledImages, diseaseSchema, type Disease} from '@fish2dish/contracts';
const picture = (image: string) => image.startsWith('media/') ? `/api/v1/${image}` : `/api/v1/media/bundled?image=${encodeURIComponent(image)}`;
async function api(path: string, body?: unknown) {
  const response = await fetch(`/api/v1${path}`, {method: body === undefined ? 'GET' : 'POST', headers: {'Content-Type': 'application/json'}, ...(body === undefined ? {} : {body: JSON.stringify(body)})});
  const result = await response.json(); if (!response.ok) throw new Error(result.message ?? 'Request failed'); return result;
}
export function DiseaseManager({entries, reload}: {entries: Disease[], reload: () => Promise<void>}) {
  const [editing, edit] = useState<Disease | null | undefined>(undefined);
  const [image, setImage] = useState<string>('assets/client-backgrounds/client-library-disease.png');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  function open(entry: Disease | null) {edit(entry); setImage(entry?.image ?? 'assets/client-backgrounds/client-library-disease.png'); setMessage('');}
  async function upload(file?: File) {
    if (!file) return; setBusy(true); setMessage('');
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('Maximum image size is 2 MiB.');
      const encoded = await new Promise<string>((resolve, reject) => {const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file);});
      setImage((await api('/admin/media', {imageBase64: encoded})).image);
    } catch (error) {setMessage((error as Error).message);} finally {setBusy(false);}
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget); setBusy(true); setMessage('');
    try {
      const item = diseaseSchema.parse({...Object.fromEntries(data), image});
      const saved = await api('/admin/diseases', item);
      if (JSON.stringify(diseaseSchema.parse(saved)) !== JSON.stringify(item)) throw new Error('Backend did not retain all fields. Update the backend.');
      if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'draft') await api('/admin/catalog/publish-current', {});
      await reload(); edit(undefined); setMessage('Saved. Published changes download through app Sync & storage → Sync now.');
    } catch (error) {setMessage((error as Error).message);} finally {setBusy(false);}
  }
  return <section className="panel">
    <div className="section-heading"><h2>Fish Diseases ({entries.length})</h2><button className="btn primary" onClick={() => open(null)}>Add disease</button></div>
    <p>Manage reference information and images for offline viewing. These records do not diagnose a fish from a photograph.</p>
    {message && <p role="status">{message}</p>}
    <div className="catalog-grid">{entries.map(entry => <article className="catalog-card" key={entry.id}><img src={picture(entry.image)} alt={entry.name}/><div><span className="badge">{entry.category}</span><h3>{entry.name}</h3><p>{entry.symptoms}</p><button className="btn secondary" onClick={() => open(entry)}>Edit</button></div></article>)}</div>
    {editing !== undefined && <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Disease editor">
      <button type="button" onClick={() => edit(undefined)}>Close</button><h2>{editing ? 'Edit' : 'Add'} fish disease</h2>
      <form className="stack" onSubmit={save}>
        <img src={picture(image)} alt="Disease preview" style={{height: 180, objectFit: 'contain'}}/>
        <label>Image<select value={image} onChange={event => setImage(event.target.value)}>{!bundledImages.includes(image as typeof bundledImages[number]) && <option value={image}>Uploaded image</option>}{bundledImages.map(path => <option key={path} value={path}>{path.split('/').at(-1)}</option>)}</select></label>
        <label>Upload JPEG, PNG or WebP<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => void upload(event.target.files?.[0])}/></label>
        <label>Stable ID<input name="id" required pattern="[a-z0-9][a-z0-9-]*" readOnly={!!editing} defaultValue={editing?.id}/></label>
        <label>Name<input name="name" required maxLength={300} defaultValue={editing?.name}/></label>
        <label>Category<select name="category" defaultValue={editing?.category}>{['Parasitic', 'Bacterial', 'Fungal / water mold', 'Viral'].map(category => <option key={category}>{category}</option>)}</select></label>
        {(['symptoms', 'cause', 'management'] as const).map(key => <label key={key}>{key === 'management' ? 'Treatment & management' : key === 'cause' ? 'Causes' : 'Symptoms'}<textarea name={key} required rows={5} maxLength={6000} defaultValue={editing?.[key]}/></label>)}
        <label>Evidence source URL<input name="source" type="url" pattern="https://.*" required maxLength={1000} defaultValue={editing?.source}/></label>
        {message && <p role="alert">{message}</p>}
        <button disabled={busy} className="btn primary" value="publish">Save & enable app sync</button><button disabled={busy} className="btn secondary" value="draft">Save draft only</button>
      </form>
    </section></div>}
  </section>;
}
