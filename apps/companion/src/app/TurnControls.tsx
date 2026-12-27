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
  const current = actors.find((a) => a.id === turn)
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
