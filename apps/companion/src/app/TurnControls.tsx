import { useState } from 'react'
import { initiativeRows, retainedAP, type OrderActor, type OrderCommand } from '../shared/model'
import { ActionButton } from './ActionButton'
import { InitiativeForm } from './InitiativeForm'
import { SheetDialog } from './SheetDialog'
import { playNotice } from './PlayNotice'

export function TurnControls({
  round,
  turn,
  actors,
  busy,
  send,
}: {
  round: number
  turn: string | null
  actors: OrderActor[]
  busy: boolean
  send?: (command: OrderCommand | { type: 'advance' }) => Promise<void>
}) {
  const current = actors.find((a) => a.id === turn)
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
  async function advance() {
    if (!send || busy) return
    if (!current) return open('start')
    if (pending) return dismiss('')
    const ap = retainedAP(current)
    try {
      await send({ type: 'advance' })
      if (ap !== undefined) playNotice(current.name + ' · Action Points ' + current.play!.root.ap + ' → ' + ap)
    } catch {
      /* The tracker displays the conflict. */
    }
  }
  return (
    <>
      <section className="panel shared-turn">
        <div>
          <small>
            Round {round} · {round === 1 ? 'Deployment' : round === 2 ? 'Surprise' : 'Normal Round'}
          </small>
          <h3>{current ? current.name + '’s Turn' : round === 1 ? 'Ready for Deployment' : 'Ready for Combat'}</h3>
        </div>
        {send && (
          <button className="primary-button" disabled={!eligible.length || busy} onClick={advance}>
            {!current ? 'Start Combat' : pending ? 'Set Initiative' : 'Next Turn'}
          </button>
        )}
      </section>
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
