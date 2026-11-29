import { Check } from './Check'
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
    <section className="sheet-grid compact-play-grid" aria-label="Play trackers">
      <div className="panel sheet-fields">
        <PlayNumber label="Damage Value" value={state.damage}
          onChange={(damage) => edit((current) => ({ ...current, damage: damage ?? 0 }))}
          onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />
        <p>Defeat Threshold <strong>{thresholds.defeat ?? '—'}</strong>{state.defeatThreshold !== null && ' · Override'}</p>
        <Check label="Defeated" caption="Defeated" checked={state.defeated} onChange={(defeated) =>
          edit((current) => ({ ...current, defeated, ap: defeated && current.ap !== null ? 0 : current.ap }))
        } />
      </div>
      <div className="panel sheet-fields">
        {independent && (
          <>
            <p>Parent Action Points <strong>{play.root.ap ?? 0}</strong></p>
            <Check label="Track Autonomous AP" caption="Track Autonomous AP" checked={state.ap !== null}
              onChange={(enabled) => edit((current) => ({ ...current, ap: enabled ? current.ap ?? 0 : null }))} />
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
  const resetting = scoped.reduce((total, { effects }) => total + effects.filter(({ static: fixed, baseline, keepAfterScene, noReset }) =>
    fixed && baseline !== null && !keepAfterScene && !noReset).length, 0)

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
          <Check label="Also end the current scene or combat" caption="Also end the current scene or combat" checked={endSceneToo} onChange={setEndSceneToo} />
          {pending.length > 0 && <>
            <p>Roll these marked Skills without modifiers, then record any earned Build Points and upgrades in Build.</p>
            <ul className="reference-rules">{pending.map((mark, index) => <li key={index}>{mark.name}</li>)}</ul>
            <Check label="I reviewed and recorded the marked Improvements" caption="I reviewed and recorded the marked Improvements" checked={rolled} onChange={setRolled} />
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
