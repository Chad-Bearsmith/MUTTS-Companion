import { summonIncrease } from '@mutts/core/library/play-flaws'
import type { Character } from '@mutts/core/domain/character'
import { useContext, useEffect, useRef, useState } from 'react'
import { playNotice } from './PlayNotice'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { editEntity, type EntityPlay } from '@mutts/core/domain/play'
import { decideFlaw, flawOptions, freshFlawNotices, type FlawDecision } from '../library/flaw-events'
import { SharedCombat } from '../shared/context'
import type { ChangePlay } from '../storage/characters'

export function useFlawNotices(rows: readonly Character[] | null, showOwner = true) {
  const previous = useRef(rows)
  useEffect(() => {
    if (!rows) return
    if (previous.current && previous.current !== rows) {
      const lines = freshFlawNotices(previous.current, rows, showOwner)
      if (lines.length) playNotice(...lines)
    }
    previous.current = rows
  }, [rows, showOwner])
}

export function FlawEvents({sheet,state,id,owner,revision,onChange,manual}:{
  sheet:CharacterSheet; state:EntityPlay; id:string; owner?:string
  revision:number; onChange:ChangePlay; manual:boolean
}) {
  const shared=useContext(SharedCombat)
  const [choice,select]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,notify]=useState('')
  const options=manual ? flawOptions(sheet,state,owner) : []
  const receipts=state.flawEvents?.filter(e=>e.receipt)??[]
  const selected=options.find(r=>r.tag.id===choice)??options[0]

  async function decide(decision:FlawDecision) {
    if(busy)return
    setBusy(true)
    notify('')
    try {
      if(shared)await shared.send({type:'flaw-event',id,owner,revision,decision})
      else await onChange(play=>editEntity(play,owner,s=>decideFlaw(sheet,s,owner,decision)),revision)
      notify('Flaw event recorded.')
    } catch(e){notify(e instanceof Error?e.message:'Review the current Flaw.')}
    finally{setBusy(false)}
  }
  if(!manual || (!receipts.length && !selected && !message))return null
  return <section className="sheet-fields flaw-events" aria-label="Flaw Events">
    {!!receipts.length && <details key="history"><summary>Flaw Events</summary>
      {receipts.map(event=>{
        const {id,source,trigger,receipt} = event
        if (!receipt) return null
        const amount = receipt.after - receipt.before
        const increase = summonIncrease(event, sheet)
        return <details key={id}>
          <summary>{receipt.name} · {source} · {increase ?? '+'+amount}</summary>
          <small>{trigger}{!increase && <> · Static Magnitude {receipt.before} → {receipt.after}</>}</small>
        </details>
      })}
    </details>}
    {selected && <details key="declare">
      <summary>Declare a Flaw Event</summary>
      <label>Qualifying Event<select value={selected.tag.id} onChange={e=>select(e.target.value)}>
        {options.map(row=><option key={row.tag.id} value={row.tag.id}>{row.flaw.name} · {row.trigger} (+{row.n})</option>)}
      </select></label>
      <button type="button" className="secondary-button" disabled={busy} onClick={()=>void decide({manual:selected.tag.id})}>Confirm Event</button>
    </details>}
    {message && <small role="status">{message}</small>}
  </section>
}
