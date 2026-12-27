import {useContext,useState} from 'react'
import type {OrderActor} from '../shared/model'
import {SharedCombat} from '../shared/context'
import {responses,reactionMode} from '../shared/responses'
import type {TaskCommand} from '../shared/turn-review'
import type {Edit} from './TurnReview'
import {SheetDialog} from './SheetDialog'
import {SkillUse} from './SkillUse'

export function Reactions({actors,round,edit,send,only,scope,trigger}:{trigger?:string;scope?:string;actors:OrderActor[];round:number;edit?:Edit;send?:(cmd:TaskCommand)=>Promise<void>;only?:string}) {
  const shared=useContext(SharedCombat)
  const [picked,pick]=useState<ReturnType<typeof responses>>([])
  const open=picked[0]?.key??''
  const show=(key:string)=>pick(choices.filter(r=>r.key===key))
  const mode=reactionMode(actors)
  const turn=useContext(TrackedTurn)
  edit??=turn?.edit
  const command=send??shared?.send??turn?.send
  const owned=(a:string)=>!shared||shared.view.owned.includes(a)
  const choices=responses(actors,round,trigger).filter(r=>(!only||only===r.actor.id&&scope===(r.row.owner?.id??""))&&(owned(r.actor.id)||shared?.view.gm))
  const first=actors[0]
  const active=choices.filter(r=>!r.passed||r.automatic)
  const groups=[...new Set(active.map(r=>r.key))]
  const rows=picked
  const host=!only&&!trigger&&send&&first
  return <>
    {host&&actors.some(a=>a.sheet?.skills.some(s=>s.function==='Reaction'||s.function==='Independent'))&&
      <div className="zo-line"><b>Reactions</b><select aria-label="Reaction Mode" style={{width:'auto'}} value={mode} onChange={e=>void send({type:'turn-task',action:'reaction-mode',id:first.id,revision:first.revision,round,mode:e.target.value as typeof mode})}>
        {['Assisted','Guided','Manual'].map(m=><option key={m}>{m}</option>)}
      </select></div>}
    {groups.map(key=>{
      const options=active.filter(o=>o.key===key)
      const {event,stage}=options[0]
      const mandatory=options.some(r=>r.automatic&&!r.blocked)
      return <div className="panel zo-line" key={key}>
        <div><small>{stage}</small><div><b>{event.label}</b></div></div>
        <button type="button" className="primary-button" onClick={()=>show(key)}>{mandatory?'Automatic Reaction':'React'} · {options.length}</button>
      </div>
    })}
    {open&&<SheetDialog title="Reactions" caption={rows[0]?.event.label??'Trigger event'} onClose={()=>show('')} busy={false}>
      {!rows.length&&<p role="status">No further Reactions available for this event.</p>}
      {actors.map(a=>{
        const options=rows.filter(r=>r.actor.id===a.id)
        if(!options.length)return null
        const passable=command&&!options.some(r=>r.automatic&&!r.blocked||r.passed)
        return <section className="sheet-fields" key={a.id}>
          <div className="zo-line"><strong>{a.name}</strong>
            {passable&& <button type="button" className="secondary-button" onClick={async()=>{
              if(!owned(a.id)&&!window.confirm('Pass for '+a.name+'?'))return
              await command({type:'turn-task',action:'reaction-pass',id:a.id,revision:a.revision,round,key:open})
              show('')
            }}>{owned(a.id)?'Pass':'Pass for '+a.name}</button>}
          </div>
          {owned(a.id)&&options.map(({row,event,targets,automatic,blocked,ap})=>
            <div className="panel zo-line" key={row.key}>
              <div><strong>{row.owner&&row.owner.name+' · '}{row.skill.name}</strong>
                <div><small>{automatic?'Automatic · ':''}Skill Total {row.total} · {ap??0} AP{blocked?' · '+blocked:''}</small></div>
              </div>
              <SkillUse character={a} skill={row.skill} owner={row.owner} total={row.total} play={a.play!} inTracker liveRoster={actors}
                reactionEdit={edit} eventId={event.id} eventTargets={targets.length===1?targets:[]} eventRound={round}
                onChange={edit?edit(a,row.owner?.id):change=>shared!.send({type:'play',id:a.id,play:change(a.play!)})}/>
            </div>)}
        </section>
      })}
    </SheetDialog>}
  </>
}

import {TrackedTurn} from './TrackedTurn'
import type {Transfer} from '../library/transfer'
import type {ChangePlay} from '../storage/characters'

export function SheetReactions({actors,onChange,independent}:{actors:Transfer['roster'];onChange:ChangePlay;independent?:{id:string}}){
  const turn=useContext(TrackedTurn)
  if(!turn?.turn||turn.round<=1)return null
  return <Reactions actors={actors.map(a=>({initiative:0,tie:0,surprise:false,...a,...(a.id===turn.actor.id?turn.actor:{})}))}
    edit={turn.edit??(()=>onChange)} only={turn.actor.id} scope={independent?.id??''} send={turn.send} round={turn.round}/>
}

import {tableFields,type TableEvent} from '@mutts/core/library/reactions'
import type {Skill} from '@mutts/core/domain/sheet'

export function TableTrigger({event,skills,change}:{event:TableEvent;skills:Skill[];change:(e:TableEvent)=>void}){
  return <div className="panel sheet-fields">
    <strong>At the Table</strong>
    {tableFields(event,skills).map(({key,label,values})=>{
      const update=(value:string)=>change({...event,[key]:value,...(key==='kind'?{tag:'',initial:'',origin:'Other'}:{})})
      return <label key={key}>{label}{values?
        <select value={event[key]} onChange={e=>update(e.target.value)}>
          {values.map(v=><option key={v} value={v}>{v||'Unknown'}</option>)}
        </select>:<input value={event[key]} onChange={e=>update(e.target.value)}/>}</label>
    })}
    <small>Check range, conditions and individual outcomes at the table. Results stay unlinked.</small>
  </div>
}
