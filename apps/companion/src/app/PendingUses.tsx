import type {PaidSkillUse} from '@mutts/core/domain/play'
import {waitingForDelay} from '../shared/turn-review'
import {SheetDialog} from './SheetDialog'
import {SheetIcon} from './SheetIcon'

export function PendingUses({reviewOnly,timing,caption,uses,drafts,names,notice,spent,busy,choose,close}:{
  drafts:Record<string,Record<string,string>>
  reviewOnly:boolean
  timing?:{round:number;surprise?:boolean;casterTurn:boolean}
  caption:string; uses:PaidSkillUse[]; names:Map<string,string>; notice:string; spent:boolean; busy:boolean
  choose:(use?:PaidSkillUse)=>void; close:()=>void
}){
  return <SheetDialog caption={caption} title="Pending Uses" onClose={close} busy={busy}>
    <div className="pending-list">
      {uses.map(use=>{
        const delay=use.removal?.delay??use.combat?.delay
        const targets=use.removal?.targets ?? use.combat?.remaining ?? []
        const total=use.combat?.total
        const fdos=drafts[use.useId??use.id]?.base ?? use.roll?.degrees ?? use.combat?.lastFdos
        const awaiting=(use.removal || use.combat?.remaining.some(key=>key!=='table')) && (fdos==null || fdos==='')
        const numbered=delay && timing && /^start of your turn after \d+ turn/i.test(delay.when)
        const waiting=numbered && waitingForDelay(use,timing.round,timing.surprise,timing.casterTurn)
        const status=numbered ? !waiting ? 'Ready' : use.turnsLeft
          ? use.turnsLeft+(use.turnsLeft===1?' Turn Left':' Turns Left') : 'Waiting for Turn'
          : delay?'Delayed':awaiting?'Awaiting FDoS':'Ready'
        return <button type="button" key={use.useId??use.id} disabled={busy} onClick={()=>choose(use)}>
          <span><small>{use.round && 'Round '+use.round+' · '}Use {use.sequence??1}</small>
            <strong>{use.expertise?'Expertise':targets.map(key=>names.get(key)??(key==='table'?'At the Table':'Unavailable target')).join(', ')||(delay?.deferred?'Targets Deferred':'At the Table')}</strong>
            <small>{(delay?.when==='Indefinitely'?'':delay?.when) || [use.rollMode!=='Ordinary'?use.rollMode:'',total!=null?'Skill Total '+total:'',fdos!=null&&fdos!==''?(use.expertise?'Initial DoS ':'FDoS ')+fdos:'',use.combat?.damage, use.removal?.label].filter(Boolean).join(' · ') || 'Cost paid'}</small>
          </span>
          <b className={status!=='Ready'?'waiting':''}>{status}</b>›
        </button>
      })}
    </div>
    {notice && <p className="sheet-note">{notice}</p>}
    <div className="roll-pair pending-footer">
      <button type="button" className="secondary-button" onClick={close}>Close</button>
      {!reviewOnly && <button type="button" className="primary-button" disabled={busy||spent} onClick={()=>choose()}><SheetIcon name="Die"/> New Use</button>}
    </div>
  </SheetDialog>
}
