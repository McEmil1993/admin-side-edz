"use client";
import {useState} from 'react';
import {Search, X} from 'lucide-react';
import type {Fish} from '@fish2dish/contracts';

export function FishSpeciesLookup({fish, selected, change}: {fish: Fish[]; selected: string[]; change:(ids:string[])=>void}) {
  const [query,setQuery]=useState('');
  const matches=fish.filter(item=>`${item.localName} ${item.name} ${item.scientificName}`.toLowerCase().includes(query.trim().toLowerCase()));
  function toggle(id:string) {change(selected.includes(id)?selected.filter(value=>value!==id):[...selected,id]);}
  return <fieldset className="species-lookup">
    <legend>Fish species <span className="badge">{selected.length} selected</span></legend>
    <p className="fine">Select all fish that this recipe applies to.</p>
    <div className="species-selected">{selected.map(id=><button key={id} type="button" className="species-chip" onClick={()=>toggle(id)} aria-label={`Remove ${fish.find(item=>item.id===id)?.localName ?? id}`}>
      {fish.find(item=>item.id===id)?.localName ?? id}<X size={14}/>
    </button>)}</div>
    <label className="search"><Search size={18}/><input type="search" aria-label="Find fish species" placeholder="Find fish by name..." value={query} onChange={event=>setQuery(event.target.value)}/></label>
    <div className="species-options">{matches.map(item=><label className="species-option" key={item.id}>
      <input type="checkbox" name="fishIds" value={item.id} checked={selected.includes(item.id)} onChange={()=>toggle(item.id)}/>
      <span><strong>{item.localName}</strong><small>{item.name} · {item.scientificName}</small></span>
    </label>)}{!matches.length && <p className="fine">No fish match this search.</p>}</div>
    {!selected.length && <p className="fine">Choose at least one fish before saving.</p>}
  </fieldset>;
}
