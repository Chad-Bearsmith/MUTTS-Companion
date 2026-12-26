import { ActionButton } from './ActionButton'
export function TurnControls({
  round,
  current,
  busy,
  canAdvance,
  advance,
  editing,
  edit,
  skip,
}: {
  round: number
  current?: string
  busy: boolean
  canAdvance: boolean
  advance?: () => void
  editing: boolean
  edit?: () => void
  skip?: () => void
}) {
  return (
    <>
      <section className="panel shared-turn">
        <div>
          <small>
            Round {round} · {round === 1 ? 'Deployment' : round === 2 ? 'Surprise' : 'Normal Round'}
          </small>
          <h3>{current ? current + '’s Turn' : round === 1 ? 'Ready for Deployment' : 'Ready for Combat'}</h3>
        </div>
        {advance && (
          <div className="turn-actions">
            <button className="primary-button" disabled={!canAdvance || busy} onClick={advance}>
              {current ? 'Next Turn' : 'Start Combat'}
            </button>
            {skip && (
              <button className="secondary-button" disabled={busy || !canAdvance} onClick={skip}>
                Next Round
              </button>
            )}
          </div>
        )}
      </section>
      <header className="page-heading">
        <h3>Initiative Order</h3>
        {edit && (
          <ActionButton icon="Build" label="Edit Initiative" disabled={busy} aria-expanded={editing} onClick={edit} />
        )}
      </header>
    </>
  )
}
