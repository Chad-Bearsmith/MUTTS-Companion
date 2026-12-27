import {useContext} from 'react'
import {SharedCombat} from '../shared/context'
import {Reactions} from './Reactions'
import {CombatZones} from './CombatZones'
import type {EnvironmentalZone} from '../library/environment'
import { useState } from 'react'
import { initiativeRows, type OrderActor, type OrderCommand } from '../shared/model'
import { ActionButton } from './ActionButton'
import { InitiativeForm } from './InitiativeForm'
import { SheetDialog } from './SheetDialog'
import { arrivalFor } from '../shared/turn-review'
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
  const current = actors.find((a) => a.id === turn)
  const step=current?.review?.reactionTask
  const dispatch=send??shared?.send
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
        {current && !pending && !mode ? (
          <TurnReview
            key={round + '/' + current.id + '/' + (arriving?.id ?? '')}
            room={{ actors, round, turn }}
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
      </section>
      {current&&round>1&&<Reactions {...{actors,round,edit,send}}/>}
      {current&&step?.to&&step.success===undefined&&dispatch&&(send||shared?.view.owned.includes(current.id))&&
        <div className="panel zo-line"><strong>{step.label}</strong>{[true,false].map(cancel=><button type="button" key={String(cancel)}
        disabled={busy} className={cancel?'secondary-button':'primary-button'} onClick={()=>void dispatch({type:'turn-task',round,action:'finish-step',id:current.id,revision:current.revision,cancel})}>{cancel?'Cancel':'Complete Move'}</button>)}</div>}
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
