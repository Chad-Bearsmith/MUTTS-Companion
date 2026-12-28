import {FormerSkillReview} from './FormerSkillReview'
import {useContext} from 'react'
import {SharedCombat} from '../shared/context'
import {CombatZones} from './CombatZones'
import type {EnvironmentalZone} from '../library/environment'
import { useState } from 'react'
import { initiativeRows, type OrderActor, type OrderCommand } from '../shared/model'
import { ActionButton } from './ActionButton'
import { InitiativeForm } from './InitiativeForm'
import { SheetDialog } from './SheetDialog'
import { CombatSettings } from './CombatSettings'
import { heldEvent, reactionMode } from '../shared/responses'
import { preview } from '../shared/movement'
import { arrivalFor, changedEvent } from '../shared/turn-review'
import { TurnReview, type Edit } from './TurnReview'
import type { TaskCommand, Advance } from '../shared/turn-review'

export function TurnControls({
  round,
  turn,
  actors,areas=[],
  busy,
  send,
  edit,
}: {
  round: number
  turn: string | null
  actors: OrderActor[];areas?:EnvironmentalZone[]
  busy: boolean
  edit?: Edit
  send?: (command: OrderCommand | Advance | TaskCommand) => Promise<void>
}) {
  const shared=useContext(SharedCombat)
  const first = actors.find(a => a.play && a.sheet)
  const current = actors.find((a) => a.id === turn)
  const step=current?.review?.reactionTask
  const dispatch=send??shared?.send
  const moving=current && step?.to && step.success===undefined
  const changed=moving&&changedEvent(current)
  const plan=moving&&!changed?preview(current,step.owner,step.to!,undefined,step.paid):undefined
  const [error,report]=useState('')
  function settle(success?:boolean) {
    if(!dispatch || !current || !step)return
    report('')
    void dispatch({type:'turn-task',round,id:current.id,revision:current.revision,
      ...(success===undefined?{action:'finish-step'}:{action:'adjudicate',event:step.id,success})})
      .catch(e=>report(e.message))
  }
  const arriving = arrivalFor({actors,round,turn})
  const [prompt, open] = useState<'start' | 'edit'>()
  const [dismissed, dismiss] = useState('')
  const arrivals = current ? initiativeRows(actors, 'arrivals') : []
  const pending = arrivals
    .map((a) => a.id)
    .sort()
    .join('/')
  const mode = pending && pending !== dismissed ? 'arrivals' : prompt
  const eligible = initiativeRows(actors, 'edit')
  function close() {
    open(undefined)
    dismiss(pending)
  }
  function advance() {
    if (!send || busy) return
    if (!current) return open('start')
    if (pending) return dismiss('')
  }
  return (
    <>
      <section className="panel shared-turn">
        <div>
          <small>
            Round {round} · {round === 1 ? 'Deployment' : round === 2 ? 'Surprise' : 'Normal Round'}
          </small>
          <h3>{arriving && !pending ? arriving.name + ' · Deployment' : current ? current.name + '’s Turn' : round === 1 ? 'Ready for Deployment' : 'Ready for Combat'}</h3>
        </div>
        <div className="turn-actions">
          <CombatSettings mode={shared?.view.reactionMode ?? reactionMode(actors)} busy={busy}
            save={send && (first || shared) ? mode => send({type:'turn-task', action:'reaction-mode', round,
              id:first?.id ?? '', revision:first?.revision ?? 0, mode}) : undefined}/>
        {current && !pending && !mode ? (
          <TurnReview
            key={round + '/' + current.id + '/' + (arriving?.id ?? '')}
            room={{ actors, round, turn, zones: areas }}
            actor={arriving ?? current}
            advance={send}
            busy={busy}
            edit={edit}
          />
        ) : (
          send && (
            <button className="primary-button" disabled={!eligible.length || busy} onClick={advance}>
              {!current ? 'Start Combat' : 'Set Initiative'}
            </button>
          )
        )}
        </div>
      </section>
      {current && send && current.review?.former?.map(item=>item.kind==='skill' && item.indefinite &&
        <details key={item.key} className="panel sheet-fields skill-use">
          <summary>{item.label} · Delayed Indefinitely</summary>
          <FormerSkillReview room={{actors,round,turn,zones:areas}} actor={current} item={item} busy={busy} send={send}/>
        </details>)}
      {moving && <div className="panel zo-line">
        <div><strong>{step.label}</strong>
          <small>{step.paid?'1 AP paid':'1 AP'}{plan?.prevented?' · Prevented by Immobile':''}</small>
          {changed && <small>{changed} Resolve at the table · Awaiting GM Choice</small>}
          {error && <small role="alert">{error}</small>}
        </div>
        {changed ? send && [true,false].map(success=><button key={String(success)} className="secondary-button"
          disabled={busy||heldEvent(actors,round,step.id,areas)} onClick={()=>settle(success)}>
          {success?'Record Success':'Record Failure'}</button>) :
          (send||shared?.view.owned.includes(current.id)) && <button className="primary-button"
            disabled={busy||heldEvent(actors,round,step.id,areas)} onClick={()=>settle()}>Complete Move</button>}
      </div>}
      <CombatZones key={round+"/"+turn} {...{actors,turn,round,send,busy,areas}}/>
      <header className="page-heading">
        <h3>Initiative Order</h3>
        {send && current && !pending && (
          <ActionButton
            icon="Build"
            label="Edit Initiative"
            disabled={busy || !eligible.length}
            onClick={() => open('edit')}
          />
        )}
      </header>
      {send && mode && !!eligible.length && (
        <SheetDialog
          key={mode}
          wide
          title={mode === 'start' ? 'Determine Initiative' : mode === 'arrivals' ? 'New Combatants' : 'Edit Initiative'}
          caption="Initiative Order"
          busy={busy}
          onClose={close}
        >
          <InitiativeForm
            mode={mode}
            actors={mode === 'arrivals' ? arrivals : eligible}
            save={send}
            busy={busy}
            cancel={close}
          />
        </SheetDialog>
      )}
    </>
  )
}
