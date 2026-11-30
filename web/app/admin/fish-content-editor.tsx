"use client";
import type { Fish, Recipe } from '@fish2dish/contracts';

export type Guidance = NonNullable<Fish['guidance']>;
export const emptyGuidance: Guidance = { benefits: [], precautions: [], precautionsIntro: '', tip: '', contraindications: [], note: '', sources: [] };
function mediaUrl(image: string) {
  return image.startsWith('media/') ? `/api/v1/${image}` : `/api/v1/media/bundled?image=${encodeURIComponent(image)}`;
}

export function FishContentEditor({ fish, recipes, guidance, onGuidance, recommendations, onRecommendations }: {
  fish?: Fish;
  recipes: Recipe[];
  guidance: Guidance;
  onGuidance: (value: Guidance) => void;
  recommendations: string[];
  onRecommendations: (value: string[]) => void;
}) {
  function cards(section: 'benefits' | 'precautions' | 'contraindications', heading: string) {
    const rows = guidance[section];
    return <fieldset className="fish-content-section">
      <legend>{heading}</legend>
      {rows.map((row, index) => <div className="guidance-card-editor" key={index}>
        <label>Title<input required maxLength={300} value={row.title} onChange={event => onGuidance({...guidance, [section]: rows.map((item, i) => i === index ? {...item, title: event.target.value} : item)})} /></label>
        <label>Details<textarea required maxLength={3000} rows={3} value={row.detail} onChange={event => onGuidance({...guidance, [section]: rows.map((item, i) => i === index ? {...item, detail: event.target.value} : item)})} /></label>
        {section === 'contraindications' && <label>Icon<select value={'icon' in row ? row.icon : 'general'} onChange={event => onGuidance({...guidance, contraindications: guidance.contraindications.map((item, i) => i === index ? {...item, icon: event.target.value as Guidance['contraindications'][number]['icon']} : item)})}>
          <option value="pregnancy">Pregnancy</option><option value="gout">Gout / mobility</option><option value="kidney">Kidney / dietary</option><option value="general">General health</option>
        </select></label>}
        <button type="button" className="text-button" onClick={() => onGuidance({...guidance, [section]: rows.filter((_, i) => i !== index)})}>Remove card</button>
      </div>)}
      <button type="button" className="btn secondary" disabled={rows.length >= 20} onClick={() => onGuidance({...guidance, [section]: [...rows, section === 'contraindications' ? {title: '', detail: '', icon: 'general'} : {title: '', detail: ''}]})}>Add {heading.toLowerCase()} card</button>
    </fieldset>;
  }
  const linked = recipes.filter(recipe => fish && recipe.fishIds.includes(fish.id));
  return <>
    <fieldset className="fish-content-section">
      <legend>Recipe Recommendations &amp; preview images</legend>
      <p className="fine">Choose and order recipes linked to this fish. The first three become the image strip in Fish Details. Upload each dish photo in Recipes → Edit → Shared picture.</p>
      {!fish && <p>Save the fish first, then link recipes to its stable ID in Recipes.</p>}
      {linked.map(recipe => <label className="recipe-choice" key={recipe.id}>
        <input type="checkbox" checked={recommendations.includes(recipe.id)} onChange={event => onRecommendations(event.target.checked ? [...recommendations, recipe.id] : recommendations.filter(id => id !== recipe.id))} />
        <img src={mediaUrl(recipe.image)} alt={recipe.name} /><span>{recipe.name}</span>
      </label>)}
      {recommendations.map((id, index) => <div className="recommendation-order" key={id}>
        <span>{index + 1}. {recipes.find(recipe => recipe.id === id)?.name ?? id}</span>
        <button type="button" disabled={index === 0} aria-label={`Move ${id} up`} onClick={() => { const next = [...recommendations]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; onRecommendations(next); }}>↑</button>
        <button type="button" disabled={index === recommendations.length - 1} aria-label={`Move ${id} down`} onClick={() => { const next = [...recommendations]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; onRecommendations(next); }}>↓</button>
        <button type="button" onClick={() => onRecommendations(recommendations.filter(value => value !== id))}>Remove</button>
      </div>)}
      {!linked.length && fish && <p>No recipes are linked yet. Add or edit a recipe and select {fish.localName} under Fish species.</p>}
    </fieldset>
    {cards('benefits', 'Benefits')}
    <label>Precautions introduction<textarea maxLength={3000} value={guidance.precautionsIntro} onChange={event => onGuidance({...guidance, precautionsIntro: event.target.value})} /></label>
    {cards('precautions', 'Precautions')}
    <label>Preparation tip<textarea maxLength={3000} value={guidance.tip} onChange={event => onGuidance({...guidance, tip: event.target.value})} /></label>
    {cards('contraindications', 'Contraindications')}
    <label>Dietary note<textarea maxLength={3000} value={guidance.note} onChange={event => onGuidance({...guidance, note: event.target.value})} /></label>
    <label>Evidence sources · HTTPS URLs, one per line<textarea rows={4} value={guidance.sources.join('\n')} onChange={event => onGuidance({...guidance, sources: event.target.value.split('\n')})} /></label>
    <label>Content review date<input type="date" value={guidance.reviewed ?? ''} onChange={event => onGuidance({...guidance, reviewed: event.target.value || undefined})} /></label>
    <p className="fine">Enter evidence for the scientific species above. Leave the review date blank until content is reviewed. Saving a draft does not verify medical claims.</p>
  </>;
}
