import {useState} from 'react'
import type {Skill} from '@mutts/core/domain/sheet'
import {attachments} from '@mutts/core/library/rewards'
import {coreReference} from '../library/core'
import type {Transfer,Holder} from '../library/transfer'

export function TransferSkill({actor,skill,transfer,combat}:{actor:Holder;skill:Skill;transfer:Transfer;combat:boolean}){
  const [recipient,select]=useState(''),[pay,setPay]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const choices=transfer.roster.filter(r=>r.id!==actor.id && (!combat || (actor.position!==undefined && actor.position===r.position)))
  const to=choices.find(r=>r.id===recipient)
  const parts=attachments(coreReference,actor.sheet!.skills,skill)
  return <details className="sheet-item"><summary>Transfer Skill</summary>
    {parts.length>0 && <p>Includes {parts.map(p=>p.name).join(', ')}</p>}
    <label>{combat?'Recipient in the Same Combat Zone':'Recipient'}<select value={recipient} onChange={e=>select(e.target.value)}>
      <option value="">Choose a Recipient</option>{choices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {combat && <label>Pay 1 AP<select value={pay?'to':'from'} onChange={e=>setPay(e.target.value==='to')}>
      <option value="from">Current Owner</option><option value="to">Recipient</option></select></label>}
    {error && <p role="alert">{error}</p>}
    <button type="button" className="secondary-button" disabled={!to||busy} onClick={async()=>{
      if(!to)return
      setBusy(true)
      try{await transfer.submit(skill.id,to,pay)}
      catch(e){setError(e instanceof Error?e.message:'Transfer failed.')}
      finally{setBusy(false)}
    }}>Confirm Transfer</button>
  </details>
}
