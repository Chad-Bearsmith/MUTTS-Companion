import { reactionHints, tableFields, type TableEvent } from '@mutts/core/library/reactions'
import type { Skill } from '@mutts/core/domain/sheet'
import { useContext, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SheetIcon } from './SheetIcon'
import { SharedCombat } from '../shared/context'
import { reactionMode, responses } from '../shared/responses'
import { receipts, pendingReaction } from '../shared/targets'
import { skillsFor, type TaskCommand, type SkillRow } from '../shared/turn-review'
import type { EnvironmentalZone } from '../library/environment'
import type { OrderActor } from '../shared/model'
import type { Edit } from './TurnReview'
import { SheetDialog } from './SheetDialog'
import { SkillUse } from './SkillUse'
import './reactions.css'

type Response=ReturnType<typeof responses>[number]
const keyOf=(r:Response)=>JSON.stringify([r.key,r.self,r.row.key])

// One dispatcher per encounter, including while viewing a participant sheet.
// Derive every offer from live state. Never persist an open dialog as a pass.
export function Reactions({actors,round,edit,send,zones}:{
  actors:OrderActor[]; zones?:EnvironmentalZone[]; round:number; edit?:Edit; send:(cmd:TaskCommand)=>Promise<void>
}){
  const shared=useContext(SharedCombat)
  const [picked,pick]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,report]=useState('')
  const owned=(a:{id:string})=>!shared||shared.view.owned.includes(a.id)
  const controls=(a:{id:string})=>owned(a)||!!(shared?.view.gm&&shared.offline?.includes(a.id))
  const all=receipts(actors)
  const parents=new Map(all.map(({use})=>[use.useId,use.triggerId]))
  function depth(id:string){
    const seen=new Set<string>()
    for(let key:string|undefined=id;key&&!seen.has(key);key=parents.get(key))seen.add(key)
    return seen.size
  }
  const pending=actors.flatMap(actor=>skillsFor(actor).flatMap(row=>row.pending.flatMap(use=>
    use.triggerId && use.useId && !use.combat?.delay && !use.removal?.delay && !pendingReaction(actors,use.useId,all)
      ? [{actor,row,id:use.useId}] : []))).sort((a,b)=>depth(b.id)-depth(a.id))[0]
  const request=actors.find(a=>a.review?.gmRoll&&(controls(a)||shared?.view.gm))
  const gm=request?.review?.gmRoll
  if(gm&&request)return <SheetDialog title={gm.name} caption={request.name+' · Awaiting GM Choice'} required busy={false} onClose={()=>{}}>
    <div className="sheet-fields"><strong>D100 {gm.command.entry?.raw} · {Math.abs(gm.degrees)} {gm.degrees<0?'DoF':'DoS'}</strong>
    {shared?.view.gm ? gm.options.map(choice=><button key={choice} className="secondary-button" onClick={()=>
      void shared.send({type:'gm-critical',id:request.id,useId:gm.command.useId!,choice})}>{choice}</button>):'Awaiting GM Choice'}</div>
  </SheetDialog>
  const eligible=responses(actors,round,undefined,zones).filter(r=>!r.blocked&&!r.passed&&!r.actor.review?.gmRoll&&
    !actors.some(a=>a.review?.gmRoll?.command.triggerId===r.event.id)&&
    (!pending||r.event.id===pending.id||depth(r.event.id)>depth(pending.id)))
    .sort((a,b)=>depth(b.event.id)-depth(a.event.id)||Number(b.automatic)-Number(a.automatic))
  const first=eligible.find(r=>controls(r.actor))
  const group=eligible.filter(r=>r.key===first?.key)
  const mandatory=group.some(r=>r.automatic)
  const options=group.filter(r=>controls(r.actor)&&(!mandatory||r.automatic))
  if(picked&&!options.some(r=>keyOf(r)===picked))pick('')
  const selected=mandatory&&options.length===1?options[0]:options.find(r=>keyOf(r)===picked)
  function renderRoll(a:OrderActor,row:SkillRow,key:string,resumeId?:string,offer?:Response){
    return <SkillUse key={key} autoOpen required={!!resumeId||offer?.automatic}
      onExit={()=>pick('')} character={a} skill={row.skill} owner={row.owner} total={row.total} play={a.play!}
      inTracker liveRoster={actors} eventId={offer?.event.id} resumeId={resumeId}
      eventTargets={offer?.targets.length===1?offer.targets:[]} eventRound={round}
      onChange={edit?edit(a,row.owner?.id):change=>shared!.send({type:'play',id:a.id,play:change(a.play!)})}/>
  }
  if(selected)return renderRoll(actors.find(a=>a.id===selected.actor.id)!,selected.row,keyOf(selected),undefined,selected)
  if(!first||!options.length){
    if(!eligible.length&&pending&&controls(pending.actor))return renderRoll(pending.actor,pending.row,pending.id,pending.id)
    return pending||eligible.some(r=>r.automatic)?<small role="status">Awaiting Reaction</small>:null
  }
  const {event,stage,key}=first
  const responding=actors.filter(a=>options.some(r=>r.actor===a))
  async function pass(ids:OrderActor[]){
    const [actor,...rest]=ids
    const other=ids.filter(a=>!owned(a))
    if(!actor||busy||other.length&&!window.confirm('Pass for '+other.map(a=>a.name).join(', ')+'?'))return
    setBusy(true);report('')
    try{
      await send({type:'turn-task',action:'reaction-pass',id:actor.id,revision:actor.revision,
        round,key,others:rest.map(a=>a.id)})
      pick('')
    }catch(e){report(e instanceof Error?e.message:'Review the current event.')}
    finally{setBusy(false)}
  }
  const names=(id:string)=>{
    const [who,sub]=id.split('/')
    const a=actors.find(a=>a.id===who)
    return (sub?a?.sheet?.skills.find(s=>s.id===sub)?.name:a?.name)??zones?.find(z=>z.id===id)?.name??'Participant'
  }
  const targets=event.trigger.recipients.map(names)
  const list=<div className="reaction-list">
      <div><strong>{event.label.split(' · ').slice(1).filter(s=>!s.startsWith('Use ')).join(' · ')||event.label}</strong>
        <small>{names(event.trigger.source)}{targets.length?' → '+targets.join(', '):''}</small></div>
      {mandatory&&<small>Choose which mandatory Reaction goes first.</small>}
      {responding.map(a=><section key={a.id}>
        <div className="zo-line"><strong>{a.name}{shared?.offline?.includes(a.id)?' · Disconnected':''}</strong>
          {mandatory?<small>Automatic</small>:<button className="secondary-button" disabled={busy}
            onClick={()=>void pass([a])}>{owned(a)?'Pass':'Pass for '+a.name}</button>}</div>
        {options.filter(r=>r.actor===a).map(r=><div key={keyOf(r)} className="panel reaction-line">
          <div><strong>{r.row.owner&&r.row.owner.name+' · '}{r.row.skill.name}</strong>
            <small>{[r.ap+' AP',reactionHints(r.row.skill)].filter(Boolean).join(' · ')}</small></div>
          <div className="reaction-total"><b>{r.row.total??'—'}</b><small>Skill Total</small></div>
          <button className="primary-button skill-use-trigger" disabled={busy} aria-label={'Use '+r.row.skill.name}
            onClick={()=>pick(keyOf(r))}><SheetIcon name="Die"/></button>
        </div>)}
      </section>)}
      {!mandatory&&responding.length>1&&<div className="condition-actions"><button disabled={busy}
        className="secondary-button" onClick={()=>void pass(responding)}>Pass All</button></div>}
      {error&&<p role="alert">{error}</p>}
    </div>
  if(!mandatory&&reactionMode(actors)==='Assisted')
    return <AssistedPrompt key={key} stage={stage}>{list}</AssistedPrompt>
  return <SheetDialog key={key} title="Reactions" caption={stage} required busy={busy} onClose={()=>{}}>{list}</SheetDialog>
}

// Optional Assisted decisions must remain reachable without making a paid
// outcome inert. Follow its native dialog through open, close and reload.
function activeBody(){
  const dialogs=document.querySelectorAll('dialog.sheet-dialog[open]')
  return dialogs[dialogs.length-1]?.querySelector(':scope > .dialog-body')??document.body
}
function observeDialogs(refresh:()=>void){
  const observer=new MutationObserver(refresh)
  observer.observe(document.body,{childList:true,subtree:true,attributeFilter:['open']})
  return ()=>observer.disconnect()
}
function AssistedPrompt({stage,children}:{stage:string;children:ReactNode}){
  const body=useSyncExternalStore(observeDialogs,activeBody)
  return createPortal(<section role="dialog" aria-label="Reactions" className="sheet-dialog assisted-prompt">
    <header><div><small>{stage}</small><h2>Reactions</h2></div></header>
    <div className="dialog-body">{children}</div>
  </section>,body)
}


export function TableTrigger({
  event,
  skills,
  change,
}: {
  event: TableEvent
  skills: Skill[]
  change: (e: TableEvent) => void
}) {
  return (
    <div className="panel sheet-fields">
      <strong>At the Table</strong>
      {tableFields(event, skills).map(({ key, label, values }) => {
        const update = (value: string) =>
          change({ ...event, [key]: value, ...(key === 'kind' ? { tag: '', initial: '', origin: 'Other' } : {}) })
        return (
          <label key={key}>
            {label}
            {values ? (
              <select value={event[key]} onChange={(e) => update(e.target.value)}>
                {values.map((v) => (
                  <option key={v} value={v}>
                    {v || 'Unknown'}
                  </option>
                ))}
              </select>
            ) : (
              <input value={event[key]} onChange={(e) => update(e.target.value)} />
            )}
          </label>
        )
      })}
      <small>Check range, conditions and individual outcomes at the table. Results stay unlinked.</small>
    </div>
  )
}
