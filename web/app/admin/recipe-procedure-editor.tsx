"use client";
import {useState} from 'react';
import type {Recipe} from '@fish2dish/contracts';
export type Procedure = {text: string; image: string | null; source: string};
export function RecipeProcedureEditor({steps, change, busyChanged}: {steps: Procedure[]; change: (rows: Procedure[]) => void; busyChanged: (busy: boolean) => void}) {
  const [error, setError] = useState('');
  function update(index: number, value: Partial<Procedure>) {change(steps.map((step, i) => i === index ? {...step,...value} : step));}
  async function upload(index: number, file?: File) {
    if (!file) return; busyChanged(true); setError('');
    try {
      if(file.size > 2*1024*1024) throw new Error('Choose an image under 2 MiB.');
      const imageBase64 = await new Promise<string>((resolve,reject) => {const reader=new FileReader(); reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
      const response=await fetch('/api/v1/admin/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({imageBase64})});
      const result=await response.json(); if(!response.ok) throw new Error(result.message);
      update(index,{image:result.image});
    } catch(error) {setError((error as Error).message);} finally {busyChanged(false);}
  }
  return <fieldset className="fish-content-section"><legend>Cooking procedure &amp; step pictures</legend>
    <p>Each step can have its own photo or cartoon illustration. Upload JPEG/PNG/WebP. Pictures and credits sync for offline use.</p>
    <div className="recipe-step-editor">{steps.map((step,index)=><div key={index}>
      <h3>Step {index+1}</h3><label>Instruction<textarea required maxLength={2000} rows={4} value={step.text} onChange={event=>update(index,{text:event.target.value})}/></label>
      {step.image && <img alt={`Step ${index+1} preview`} src={step.image.startsWith('media/') ? `/api/v1/${step.image}` : `/api/v1/media/bundled?image=${encodeURIComponent(step.image)}`} style={{height:160,width:'100%',objectFit:'contain'}}/>}
      <label>Step image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>void upload(index,event.target.files?.[0])}/></label>
      <label>Image source / author / license<input maxLength={1000} value={step.source} onChange={event=>update(index,{source:event.target.value})}/></label>
      <button type="button" onClick={()=>update(index,{image:null,source:''})}>Clear image</button>
      <button type="button" disabled={index===0} onClick={()=>{const next=[...steps];[next[index-1],next[index]]=[next[index],next[index-1]];change(next);}}>Move up</button>
      <button type="button" disabled={steps.length===1} onClick={()=>change(steps.filter((_,i)=>i!==index))}>Remove step</button>
    </div>)}</div>
    <button type="button" disabled={steps.length>=50} onClick={()=>change([...steps,{text:'',image:null,source:''}])}>Add step</button>
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
export function NutritionEditor({value, change}: {value: Recipe['nutrition']; change:(value:Recipe['nutrition'])=>void}) {
 return <fieldset className="fish-content-section"><legend>Nutrition</legend>
  <label><input type="checkbox" checked={!!value} onChange={event=>change(event.target.checked?{serving:'',notes:'',source:'',values:[{label:'Calories',value:''}]}:undefined)}/>Provide sourced nutrition data</label>
  {value && <><label>Serving basis<input required value={value.serving} onChange={event=>change({...value,serving:event.target.value})}/></label>
  {value.values.map((row,index)=><div className="form-grid" key={index}><label>Nutrient<input required maxLength={300} value={row.label} onChange={event=>change({...value,values:value.values.map((item,i)=>i===index?{...item,label:event.target.value}:item)})}/></label><label>Value with unit<input required maxLength={300} value={row.value} onChange={event=>change({...value,values:value.values.map((item,i)=>i===index?{...item,value:event.target.value}:item)})}/></label><button type="button" disabled={value.values.length===1} onClick={()=>change({...value,values:value.values.filter((_,i)=>i!==index)})}>Remove nutrient</button></div>)}
  <button type="button" disabled={value.values.length>=30} onClick={()=>change({...value,values:[...value.values,{label:'',value:''}]})}>Add nutrient</button>
  <label>Source URL<input type="url" required value={value.source} onChange={event=>change({...value,source:event.target.value})}/></label><label>Notes<textarea maxLength={3000} value={value.notes} onChange={event=>change({...value,notes:event.target.value})}/></label></>}
 </fieldset>;
}
