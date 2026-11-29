import { useState } from 'react'
import type { CharacterSheet } from '../domain/sheet'
import { endScene, endSession, entityPlay } from '../domain/play'
import type { EntityPlay, PlayState } from '../domain/play'
import { coreReference } from '../library/core'
import { findLinkedTag } from '../library/reference'
import type { EditEntity } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'

export function PlayControls({ state, play, independent, thresholds, edit }: {
  state: EntityPlay
  play: PlayState
  independent: boolean
  thresholds: { defeat: number | null; ap: number | null }
  edit: EditEntity
}) {
  return (
    <section className="sheet-grid play-grid" aria-label="Play trackers">
      <div className="panel sheet-fields">
        <PlayNumber label="Damage Value" value={state.damage}
          onChange={(damage) => edit((current) => ({ ...current, damage: damage ?? 0 }))}
          onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />
        <p>Defeat Threshold <strong>{thresholds.defeat ?? '—'}</strong>{state.defeatThreshold !== null && ' · Override'}</p>
        <div className="defeated-check">
          <input type="checkbox" aria-label="Defeated" checked={state.defeated} onChange={(event) => {
            const defeated = event.target.checked
            edit((current) => ({ ...current, defeated, ap: defeated && current.ap !== null ? 0 : current.ap }))
          }} />
          <span>Defeated</span>
        </div>
      </div>
      <div className="panel sheet-fields">
        {independent && (
          <>
            <p>Parent Action Points <strong>{play.root.ap ?? 0}</strong></p>
            <label className="play-check"><input type="checkbox" checked={state.ap !== null} onChange={(event) => {
              const enabled = event.target.checked
              edit((current) => ({ ...current, ap: enabled ? current.ap ?? 0 : null }))
            }} /> Track Autonomous AP</label>
          </>
        )}
        {state.ap !== null && <PlayNumber
          label={independent ? 'Autonomous AP' : 'Action Points'} value={state.ap}
          onChange={(ap) => edit((current) => ({ ...current, ap: current.defeated ? 0 : ap ?? 0 }))}
          onStep={(delta) => edit((current) => ({ ...current, ap: current.defeated ? 0 : stepValue(current.ap ?? 0, delta) }))}
        />}
        {!independent && <p>Action Point Threshold <strong>{thresholds.ap ?? '—'}</strong>{state.apThreshold !== null && ' · Override'}</p>}
      </div>
    </section>
  )
}

export function PlayCleanup({ play, sheet, owner, save, revision }: {
  play: PlayState
  sheet: CharacterSheet
  owner?: string
  revision: number
  save: (change: (play: PlayState) => PlayState, expectedRevision?: number) => void
}) {
  const [prompt, setPrompt] = useState<'scene' | 'session' | null>(null)
  const [rolled, setRolled] = useState(false)
  const [endSceneToo, setEndSceneToo] = useState(false)
  const endingScene = prompt === 'scene' || endSceneToo
  const scoped = owner ? [entityPlay(play, owner)] : [play.root, ...play.independent.map(({ state }) => state)]
  const pending = scoped.flatMap(({ improvement }) => improvement.filter(({ status }) => status === 'pending'))
  const expired = scoped.reduce((total, { effects }) => total + effects.filter(({ static: fixed, keepAfterScene }) => !fixed && !keepAfterScene).length, 0)
  const resetting = scoped.reduce((total, { effects }) => total + effects.filter(({ static: fixed, baseline, keepAfterScene }) =>
    fixed && baseline !== null && !keepAfterScene).length, 0)

  function open(next: 'scene' | 'session') {
    setRolled(false)
    setEndSceneToo(false)
    setPrompt(next)
  }

  function confirm() {
    if (!prompt || (prompt === 'session' && pending.length && !rolled)) return
    const endingSession = prompt === 'session'
    const resetIds = new Set(sheet.skills.filter((skill) => skill.function === 'Independent' &&
      skill.tags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'independent.reset')).map(({ id }) => id))
    function clean(state: EntityPlay, reset: boolean) {
      const scene = endingScene ? endScene(state, reset) : state
      return endingSession ? endSession(scene) : scene
    }
    save((current) => {
      const independent = current.independent.map(({ id, state }) => ({
        id, state: !owner || id === owner ? clean(state, resetIds.has(id)) : state,
      }))
      return { ...current, root: owner ? current.root : clean(current.root, false), independent,
        startedAt: endingSession ? null : current.startedAt }
    }, revision)
    setPrompt(null)
  }

  return (
    <section className="panel sheet-fields" aria-label="Scene and session cleanup">
      <div className="backup-actions">
        <button type="button" className="secondary-button" onClick={() => open('scene')}>End Scene/Combat</button>
        {!owner && <button type="button" className="secondary-button" onClick={() => open('session')}>End Session</button>}
      </div>
      {prompt && <div className="sheet-fields" role="group" aria-label={prompt === 'scene' ? 'Confirm scene cleanup' : 'Confirm session cleanup'}>
        {prompt === 'session' && <>
          <p>Session counters reset and Improvement marks clear when you confirm.</p>
          <label className="play-check"><input type="checkbox" checked={endSceneToo} onChange={(event) => setEndSceneToo(event.target.checked)} />
            Also end the current scene or combat
          </label>
          {pending.length > 0 && <>
            <p>Roll these marked Skills without modifiers, then record any earned Build Points and upgrades in Build.</p>
            <ul className="reference-rules">{pending.map((mark, index) => <li key={index}>{mark.name}</li>)}</ul>
            <label className="play-check"><input type="checkbox" checked={rolled} onChange={(event) => setRolled(event.target.checked)} />
              I reviewed and recorded the marked Improvements
            </label>
          </>}
        </>}
        {endingScene && <p>Remove {expired} temporary {expired === 1 ? 'condition' : 'conditions'} and restore {resetting} Static {resetting === 1 ? 'Magnitude' : 'Magnitudes'}. Scene counters reset. Independent Skills with Reset also clear Damage Value and Defeated.</p>}
        <div className="backup-actions">
          <button type="button" className="primary-button" disabled={prompt === 'session' && pending.length > 0 && !rolled} onClick={confirm}>
            {prompt === 'scene' ? 'Confirm End Scene/Combat' : 'Confirm End Session'}
          </button>
          <button type="button" className="secondary-button" onClick={() => setPrompt(null)}>Cancel cleanup</button>
        </div>
      </div>}
    </section>
  )
}
