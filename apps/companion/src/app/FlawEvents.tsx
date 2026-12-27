import { useContext, useState } from 'react'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { editEntity, type EntityPlay } from '@mutts/core/domain/play'
import { decideFlaw, flawOptions, type FlawDecision } from '../library/flaw-events'
import { SharedCombat } from '../shared/context'
import type { ChangePlay } from '../storage/characters'

export function FlawEvents({sheet,state,id,owner,revision,onChange,manual}:{
  sheet:CharacterSheet; state:EntityPlay; id:string; owner?:string
  revision:number; onChange:ChangePlay; manual:boolean
}) {
  const shared=useContext(SharedCombat)
  const [choice,select]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,notify]=useState('')
  const options=flawOptions(sheet,state,owner)
  const all=flawOptions(sheet,state,owner,false)
  const pending=state.flawEvents?.filter(e=>!e.waitFor)??[]
  const selected=options.find(r=>r.tag.id===choice)??options[0]

  async function decide(decision:FlawDecision) {
    if(busy)return
    setBusy(true)
    notify('')
    try {
      if(shared)await shared.send({type:'flaw-event',id,owner,revision,decision})
      else await onChange(play=>editEntity(play,owner,s=>decideFlaw(sheet,s,owner,decision)),revision)
      notify('event' in decision && !decision.apply?'Event skipped.':'Flaw event recorded.')
    } catch(e){notify(e instanceof Error?e.message:'Review the current Flaw.')}
    finally{setBusy(false)}
  }
  if(!pending.length && !(manual && selected) && !message)return null
  return <section className="sheet-fields flaw-events" aria-label="Flaw Events">
    {!!pending.length && <strong>Flaw Events</strong>}
    {pending.map(event=>{
      const row=all.find(r=>r.tag.id===event.tag && r.trigger===event.trigger)
      return <div key={event.id} className="panel">
        <strong>{row?.flaw.name??'Flaw Changed'}</strong> · {event.source}
        <p>{event.trigger}</p>
        {row&&<p>Static Magnitude {row.bane.baseline} → {(row.bane.baseline??0)+row.n}</p>}
        <div className="condition-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={()=>void decide({event:event.id,apply:false})}>Skip</button>
          {row&&<button type="button" className="primary-button" disabled={busy} onClick={()=>void decide({event:event.id,apply:true})}>Confirm Event</button>}
        </div>
      </div>
    })}
    {manual && selected && <details>
      <summary>Declare a Flaw Event</summary>
      <label>Qualifying Event<select value={selected.tag.id} onChange={e=>select(e.target.value)}>
        {options.map(row=><option key={row.tag.id} value={row.tag.id}>{row.flaw.name} · {row.trigger} (+{row.n})</option>)}
      </select></label>
      <button type="button" className="secondary-button" disabled={busy} onClick={()=>void decide({manual:selected.tag.id})}>Confirm Event</button>
    </details>}
    {message && <small role="status">{message}</small>}
  </section>
}
