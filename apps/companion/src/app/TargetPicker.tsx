import { triggerRole } from '@mutts/core/library/reactions'
import type {useRole} from './useRole'
import type { ReactionRole, Trigger } from '@mutts/core/library/targeting'
import { useState } from 'react'
import { SheetDialog } from './SheetDialog'
import type { eligibility } from '../shared/targets'

type Row = { key: string; name: string }
type Role=ReturnType<typeof useRole>
export function RoleChoice({role,ids,nameOf,interpose,disabled,choice,select}:{
  role:Role;ids:string[];nameOf:(id:string)=>string;interpose?:boolean;disabled:boolean
  choice?:ReactionRole;select?:(value:ReactionRole)=>void
}){
  if(!role.show||!role.source||!ids.includes(role.source))return null
  const value=choice??role.read(ids)
  const name=nameOf(role.source)
  return <div className="reaction-role">
    {!select && ids.length>1 && <strong>{name}</strong>}
    <div className="damage-choices" role="group" aria-label={'Target '+name+' as'}>
      {role.options.map(option=><button key={option} type="button" className="secondary-button"
        aria-pressed={option===value} disabled={disabled} onClick={()=> (select??role.select)(option)}>{option}</button>)}
    </div>
    <small>{interpose?'Replace ':'Affects '}{value==='Initiator'?'all pending recipients':name+(ids.length===1?' only':'')}.</small>
  </div>
}

export function TargetPicker({
  role,trigger,oppose,caption,
  rows,
  rules,
  value,
  change,
  busy,
  table = false,
}: {
  role?:Role
  trigger?:Trigger
  oppose?:boolean
  caption: string
  rows: Row[]
  rules: ReturnType<typeof eligibility>
  value: string[]
  change: (ids: string[]) => void
  busy: boolean
  table?: boolean
}) {
  const [choice,select]=useState<ReactionRole>()
  const [draft, setDraft] = useState<string[]>()
  const [show, setShow] = useState(false)
  const allowed = (r: Row) => rules.reasons.get(r.key)===''
  const legal = rows.filter(allowed)
  const ids = draft && (rules.automatic ? rules.expand([]) : draft.filter((id) => legal.some((r) => r.key === id)))
  function finish(next: string[]) {
    if(choice && role?.source && next.includes(role.source))role.select(choice)
    change(next)
    setDraft(undefined)
  }
  if(rules.automatic)return <div className="roll-pair">
    <b>Automatic Targets</b><small>{legal.map(r=>r.name).join(', ')||'No eligible targets.'}</small>
  </div>
  return (
    <>
      <div className="roll-pair">
        <div>
          <b>Targets</b>
          <small>
            {value.map((id) => rows.find((r) => r.key === id)?.name ?? 'Left Encounter').join(', ') ||
              (table ? 'At the Table' : 'Choose Targets')}
          </small>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          onClick={() => {
            select(undefined)
            setShow(false)
            setDraft(value)
          }}
        >
          Choose Targets
        </button>
      </div>
      {ids && (
        <SheetDialog title="Choose Targets" caption={caption} onClose={() => setDraft(undefined)}>
          {trigger&&oppose&&rules.roles(trigger.source).includes('Initiator')&&legal.some(r=>r.key===trigger.source)&&<small>Oppose the initiator to protect all unresolved targets.</small>}
          <div className="combat-target-list" role="group" aria-label="Eligible Targets">
            <div className="target-heading">
              <strong>{rules.automatic || !Number.isFinite(rules.limit) ? ids.length+' Selected' : rules.area ? 'Up to '+rules.limit+(rules.limit===1?' Zone':' Zones') : ids.length+' of '+rules.limit+' Selected'}</strong>
            {legal.length !== rows.length && (
              <div>
                <input
                  type="checkbox"
                  aria-label="Show Ineligible"
                  checked={show}
                  onChange={(e) => setShow(e.target.checked)}
                />{' '}
                Show Ineligible
              </div>
            )}
            </div>
            {!legal.length&&<small>No eligible targets.</small>}
            {rows.map((row) => {
              const reason = rules.reasons.get(row.key)
              if (reason && !show) return null
              const checked = ids.includes(row.key)
              return rules.choices(ids, row.key).map(({zone, targets: next}) => {
                const label = zone ? row.name + ' · Zone ' + zone : row.name
                return (
                  <div key={row.key + '/' + zone}><div className={'combat-target-row'+(checked?' selected':'')}>
                    <input
                      type="checkbox"
                      aria-label={label}
                      checked={checked}
                      disabled={!!reason || rules.automatic || (!checked && !!rules.problem(next))}
                      onChange={() => setDraft(next)}
                    />
                    <span>
                      {label}
                    </span>
                    {trigger&&!(checked&&role?.show&&role.source===row.key)&&triggerRole(trigger,row.key)&&<small>{rules.roles(row.key).join(' · ')||triggerRole(trigger,row.key)}</small>}
                    {reason && <small>{reason}</small>}
                    </div>
                    {role?.source===row.key&&checked&&<RoleChoice role={role} ids={ids} nameOf={()=>row.name} disabled={busy} choice={choice} select={select}/>}
                  </div>
                )
              })
            })}
            {table && !rules.automatic && (
              <button type="button" className="secondary-button" onClick={() => finish([])}>
                At the Table
              </button>
            )}
          </div>
          <div className="condition-actions pending-footer">
            <button type="button" className="secondary-button" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={busy || !!rules.problem(ids,!table)}
              onClick={() => finish(ids)}
            >
              Confirm
            </button>
          </div>
        </SheetDialog>
      )}
    </>
  )
}
