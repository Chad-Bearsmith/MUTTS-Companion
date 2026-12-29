import {useState} from 'react'
import type {EntityPlay} from '@mutts/core/domain/play'
import {intervalLabel,recordedCounts} from '@mutts/core/library/compel-turn'
import {compelHistory,confirmCompel,priorityChoices,reduceCompel} from '../library/priority'
import {conditionGroups} from '../library/condition-groups'
import type {OrderActor} from '../shared/model'
import type {EditEntity} from './EffectAndCounters'
import {PlayNumber} from './PlayNumber'
import {SheetDialog} from './SheetDialog'

function active(state:EntityPlay){
  return priorityChoices(state.effects).find(row=>row.id.endsWith('compel-x'))
}
function preview(state:EntityPlay,after:EntityPlay['effects']){
  const groups=conditionGroups(after)
  return active(state)?.active.map(g=><div className="pr-pair" key={g.key}>
    <span>{g.entries[0].variable||g.name}</span>
    <b data-value={g.name}>{g.magnitude} → {groups.find(x=>x.key===g.key)?.magnitude??0}</b>
  </div>)
}
type Props={state:EntityPlay;protectedIds:Set<string>}
export function CompelCounters({state,protectedIds,owner,draft,write}:Props & {
  owner?:string;draft?:number[];write?:(counts:number[])=>void
}){
  const turn=compelHistory(state)
  const floor=recordedCounts(turn)
  const counts=draft??floor
  return <div className="pr-box eot">
    <div className="pr-pair"><b>{owner&&owner+' · '}Compel</b><small>Magnitude</small></div>
    {preview(state,reduceCompel(state,counts,protectedIds))}
    <div className="counters">
      {turn.length>1&&<b>Fulfillments This Turn</b>}
      {turn.map((_,i)=>{
        const change=(n:number)=>write?.(counts.map((v,k)=>k===i?Math.max(floor[i],n):v))
        return <div className="counter" key={i}>
          <PlayNumber label={intervalLabel(turn,i)} value={counts[i]} disabled={!write} min={floor[i]} wholeInput
            onStep={d=>change(counts[i]+d)} onChange={change}/>
          {floor[i]>0&&<small className="pr-good">✓ {floor[i]} already recorded</small>}
        </div>
      })}
    </div>
    <small>Each fulfillment requires a separate action costing at least 1 AP.</small>
  </div>
}

export function CompelPanel({state,protectedIds,edit}:Props & {edit:EditEntity}){
  const [key,pick]=useState('')
  const row=active(state)
  if(!row)return null
  const recorded=state.compelTurn?.flatMap(s=>s.recorded)??[]
  const chosen=row.active.find(g=>g.key===key)
  const status=(g:typeof row.active[number])=>state.compelTurn?.some(t=>t.priorityMet)||!row.choices.includes(g)?'Voluntary':
    row.choices.length>1?'Choose Priority':'Priority'
  const close=()=>pick('')
  return <div className="turn-review pr-stack">
    {recorded.length>0&&<small className="pr-good">✓ {recorded.length} Fulfillment{recorded.length===1?'':'s'} This Turn</small>}
    {row.active.map(g=>{
      const done=recorded.includes(g.name)
      return <div className="pr-box" key={g.key}>
        <div className="pr-pair"><b>{g.entries[0].variable||g.name}</b><strong>Magnitude {g.magnitude}</strong></div>
        <div className="pr-pair"><small className={done?'pr-good':''}>{done?'✓ Recorded':status(g)}</small>
          <button type="button" className="secondary-button" onClick={()=>pick(g.key)}>{done?'Record Another':'Mark Fulfilled'}</button>
        </div>
      </div>
    })}
    <small>Record each action once, after spending at least 1 AP.</small>
    {chosen&&<SheetDialog title="Confirm Fulfillment" onClose={close}>
      <section className="turn-review pr-stack sheet-fields skill-use">
        <div className="pr-box"><div className="pr-pair"><b>{chosen.entries[0].variable||chosen.name}</b><small>{status(chosen)}</small></div>
          <span>Did you spend at least 1 AP on a separate action to fulfill this compulsion?</span></div>
        <div className="pr-box"><small>Magnitude</small>{preview(state,confirmCompel(state,key,protectedIds).effects)}</div>
        <small>No additional AP cost.</small>
        <div className="pr-controls"><button className="secondary-button" onClick={close}>Cancel</button>
          <button className="primary-button" onClick={()=>{close();edit(current=>confirmCompel(current,key,protectedIds))}}>Mark Fulfilled</button>
        </div>
      </section>
    </SheetDialog>}
  </div>
}

export function CompelReminder({actors,round}:{actors:OrderActor[];round:number}){
  const [seen,remember]=useState<string[]>([])
  const [picked,pick]=useState('')
  for(const a of actors){
    if(!a.play||a.review?.round!==round)continue
    for(const {name,state} of [{name:a.name,state:a.play.root},...a.play.independent.map(i=>({
      name:a.sheet?.skills.find(s=>s.id===i.id)?.name??a.name,state:i.state}))]){
      const notice=state.compelTurn?.at(-1)?.notice
      if(!notice||seen.includes(notice)||sessionStorage.getItem('compel:'+notice)||state.recoveryLocked)continue
      const row=active(state)
      if(!row)continue
      const done=state.compelTurn?.some(t=>t.priorityMet)
      const choice=row.choices.length===1?row.choices[0]:row.choices.find(g=>g.key===picked)
      const close=()=>{sessionStorage.setItem('compel:'+notice,'1');remember([...seen,notice]);pick('')}
      return <SheetDialog title={choice||done?'Compel':'Choose Priority'} caption={name+' · Round '+round} onClose={close}>
        <section className="turn-review pr-stack sheet-fields skill-use">
          <div className="pr-box pr-tint">
            <small>{done?'Voluntary':choice?'Priority':'Tied for Highest Magnitude'}</small>
            {(done?row.active:choice?[choice]:row.choices).map(g=><div key={g.key} className="pr-pair">
              <b>{g.entries[0].variable||g.name}</b><strong>Magnitude {g.magnitude}</strong>
              {!done&&!choice&&<button className="secondary-button" onClick={()=>pick(g.key)}>Choose</button>}
            </div>)}
            <span>{done?'Fulfillment already recorded. Additional fulfillments require separate actions costing at least 1 AP.':
              choice?'Spend at least 1 AP on this compulsion before your next action.':'Choose one compulsion to fulfill first.'}</span>
          </div>
          {(choice||done)&&<><small>Record fulfillment under Banes or at the end of your turn.</small>
            <div className="pr-controls">{!done&&row.choices.length>1&&<button className="secondary-button" onClick={()=>pick('')}>Back</button>}
            <button className="primary-button" onClick={close}>Continue</button></div></>}
        </section>
      </SheetDialog>
    }
  }
  return null
}
