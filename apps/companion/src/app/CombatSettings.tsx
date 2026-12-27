import { useState } from 'react'
import { reactionModes, type ReactionMode } from '@mutts/core/library/reaction-modes'
import { rememberMode } from '../storage/reaction-mode'
import { ActionButton } from './ActionButton'
import { SheetDialog } from './SheetDialog'

export function CombatSettings({ mode, busy, save }: {
  mode: ReactionMode
  busy: boolean
  save?: (mode: ReactionMode) => Promise<void>
}) {
  const [draft, select] = useState<ReactionMode>()
  const [error, report] = useState('')
  const close = () => select(undefined)
  async function apply() {
    if (!draft || !save || busy) return
    try {
      await save(draft)
      rememberMode(draft)
      close()
    } catch (e) { report((e as Error).message) }
  }
  return <>
    <ActionButton icon="Settings" label="Combat Settings" onClick={() => { report(''); select(mode) }}/>
    {draft && <SheetDialog title="Combat Settings" caption={save ? 'Combat Tracker' : 'Encounter · View Only'} onClose={close} busy={busy}>
      <div className="condition-form combat-settings">
        <div className="mode-list" role="radiogroup" aria-label="Reaction Mode">
          <strong>Reaction Mode</strong>
          {(Object.keys(reactionModes) as ReactionMode[]).map(key =>
            <label key={key} className="mode-choice">
              <input type="radio" name="reaction-mode" aria-label={key} checked={key === (save ? draft : mode)}
                disabled={!save || busy} onChange={() => select(key)}/>
              <span><b>{key}</b>{key === 'Assisted' && <small>Default</small>}<span>{reactionModes[key]}</span></span>
            </label>)}
          <div className="mode-note"><b>[Automatic]</b> Reactions are always mandatory.</div>
          {!save && <em>Only the host can change this setting.</em>}
          {error && <div role="alert">{error}</div>}
        </div>
        <div className="condition-actions">
          <button className="secondary-button" disabled={busy} onClick={close}>{save ? 'Cancel' : 'Close'}</button>
          {save && <button className="primary-button" disabled={busy} onClick={apply}>Save</button>}
        </div>
      </div>
    </SheetDialog>}
  </>
}
