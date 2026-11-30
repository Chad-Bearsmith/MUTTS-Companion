import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { PlayControl, SheetMode } from '@mutts/core/domain/sheet-layout'
import { Check } from './Check'
import { Fragment, useState } from 'react'
import { categoryOrder } from '@mutts/core/domain/sheet'
import type { CharacterSheet, IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { conditionResets, endScene, endSession } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { coreReference } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import type { EditEntity } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'
import { alphabetical } from './alphabetical'
import { displayedTotal, orderedTags, skillLabel } from './sheet-display'
import { skillCost } from '@mutts/core/library/build-cost'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'

function ActionPoints({ label, state, edit }: { label: string; state: EntityPlay; edit: EditEntity }) {
  return <PlayNumber label={label} value={state.ap ?? 0}
    onChange={(ap) => edit((current) => ({ ...current, ap: current.defeated ? 0 : ap }))}
    onStep={(delta) => edit((current) => ({ ...current, ap: current.defeated ? 0 : stepValue(current.ap ?? 0, delta) }))} />
}

export function PlayControls({ state, play, independent, autonomous, thresholds, edit, editParent, enemy, hidden = [], mode = 'play', settings }: {
  state: EntityPlay
  play: PlayState
  independent: boolean
  autonomous: boolean
  enemy: boolean
  hidden?: readonly PlayControl[]
  mode?: SheetMode
  settings?: NativeFieldSetting[]
  thresholds: { defeat: number | null; ap: number | null }
  edit: EditEntity
  editParent: EditEntity
}) {
  const damageLocked = enemy && play.enemyDamageLocked === true
  const enemyNote = enemy && state.defeated
    ? <p className="sheet-note">{damageLocked ? 'Removed from combat. Damage can be reduced after combat ends.' : 'Defeated. Recovery is at the GM’s discretion.'}</p>
    : null
  const views: FieldViews = {
    damage: (label) => <PlayNumber label={label ?? 'Damage Value'} value={state.damage} min={damageLocked ? state.damage : undefined}
      onChange={(damage) => edit((current) => ({ ...current, damage }))}
      onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />,
    defeatThreshold: (label) => <p className="threshold-line">{label ?? 'Defeat Threshold'} <strong
      title={state.defeatThreshold !== null ? 'Override' : undefined}>{thresholds.defeat ?? '—'}</strong></p>,
    defeated: (label) => <Check label={label ?? 'Defeated'} caption={label ?? 'Defeated'} checked={state.defeated}
      disabled={damageLocked} onChange={(defeated) => edit((current) => ({ ...current, defeated, ap: defeated && current.ap !== null ? 0 : current.ap }))} />,
    ap: (label) => (!independent || autonomous) && <ActionPoints label={label ?? (independent ? 'Autonomous AP' : 'Action Points')}
      state={state} edit={edit} />,
    apThreshold: (label) => !independent && <p className="threshold-line">{label ?? 'Action Point Threshold'} <strong
      title={state.apThreshold !== null ? 'Override' : undefined}>{thresholds.ap ?? '—'}</strong></p>,
  }
  if (settings) return <section className="panel sheet-fields play-trackers" aria-label="Play trackers">
    <NativeFields section="trackers" mode={mode} settings={settings} legacyHidden={hidden} views={views} />
    {enemyNote}
  </section>

  return <NativeFields section="trackers" mode={mode} legacyHidden={hidden} views={views} defaults={(draw) => {
    const damage = ['damage', 'defeatThreshold', 'defeated'].map(draw)
    const actions = [draw('ap'), draw('apThreshold')]
    const left = damage.some(Boolean)
    const right = actions.some(Boolean) || !!enemyNote || independent
    if (!left && !right) return null
    return <section className={`sheet-grid compact-play-grid play-trackers${left && right ? '' : ' single-tracker'}`} aria-label="Play trackers">
      {left && <div className="panel sheet-fields">{damage.map((node, index) => <Fragment key={index}>{node}</Fragment>)}</div>}
      {right && <div className="panel sheet-fields">
        {independent && <ActionPoints label="Parent Action Points" state={play.root} edit={editParent} />}
        {actions[0]}{enemyNote}{actions[1]}
      </div>}
    </section>
  }} />
}

export function PlayCleanup({ play, sheet, installed, save, revision }: {
  play: PlayState
  sheet: CharacterSheet
  installed: readonly ContentPack[]
  revision: number
  save: (change: (play: PlayState) => PlayState, expectedRevision?: number) => void
}) {
  const [prompt, setPrompt] = useState<'scene' | 'session' | null>(null)
  const scoped = [play.root, ...play.independent.map(({ state }) => state)]
  function improvement(skill: Skill | undefined, name: string) {
    if (!skill) return { summary: name, target: null }
    const { total, magnitude, remainder } = skillBase(skill, skillCost(coreReference, skill, installed), sheet)
    // Skill Improvement → Improving & Upgrading a Passive Skill.
    const passiveTarget = magnitude !== null && remainder !== null ? magnitude * 5 + remainder : null
    return {
      summary: skillLabel(skill, orderedTags(skill.tags, categoryOrder[skill.function]), displayedTotal(total), magnitude),
      target: skill.function === 'Passive' ? passiveTarget : total,
    }
  }
  const pending = [
    ...play.root.improvement.filter(({ status }) => status === 'pending').map(({ skillId, name }) => {
      if (skillId === 'health' || skillId === 'stamina') {
        const target = sheetUniversalTotal(sheet, skillId)
        const name = skillId === 'health' ? 'Health' : 'Stamina'
        return { key: skillId, name, summary: `${displayedTotal(target)} ${name} [Universal]`, target }
      }
      return { key: skillId, name, ...improvement(sheet.skills.find(({ id }) => id === skillId), name) }
    }),
    ...play.independent.flatMap(({ id, state }) => {
      const independent = sheet.skills.find((skill): skill is IndependentSkill => skill.id === id && skill.function === 'Independent')
      return state.improvement.filter(({ status }) => status === 'pending').map(({ skillId, name }) => {
        const { summary, target } = improvement(independent?.entity?.skills.find(({ id }) => id === skillId), name)
        return { key: `${id}/${skillId}`, name, summary: `${summary} (${independent?.name ?? 'Independent Skill'})`, target }
      })
    }),
  ]
  const expired = scoped.reduce((total, { effects }) => total + effects.filter((effect) => !effect.static && conditionResets(effect, prompt === 'session')).length, 0)
  const resetting = scoped.reduce((total, { effects }) => total + effects.filter((effect) =>
    effect.static && effect.baseline !== null && conditionResets(effect, prompt === 'session')).length, 0)

  function toggle(next: 'scene' | 'session') {
    setPrompt(prompt === next ? null : next)
  }

  function confirm() {
    if (!prompt) return
    const endingSession = prompt === 'session'
    const resetIds = new Set(sheet.skills.filter((skill) => skill.function === 'Independent' &&
      skill.tags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'independent.reset')).map(({ id }) => id))
    const clean = endingSession ? endSession : endScene
    save((current) => {
      const independent = current.independent.map(({ id, state }) => ({ id, state: clean(state, resetIds.has(id)) }))
      return { ...current, root: clean(current.root, false), independent,
        ...(current.enemyDamageLocked && { enemyDamageLocked: false }),
        startedAt: endingSession ? null : current.startedAt }
    }, revision)
    setPrompt(null)
  }

  return (
    <section className="panel sheet-fields" aria-label="Scene and session cleanup">
      <div className="character-action-row cleanup-action-row">
        <button type="button" className="secondary-button" aria-expanded={prompt === 'scene'}
          aria-controls={prompt === 'scene' ? 'cleanup-prompt' : undefined} onClick={() => toggle('scene')}>End Scene/Combat</button>
        <button type="button" className="secondary-button" aria-expanded={prompt === 'session'}
          aria-controls={prompt === 'session' ? 'cleanup-prompt' : undefined} onClick={() => toggle('session')}>End Session</button>
      </div>
      {prompt && <div id="cleanup-prompt" className="sheet-fields" role="group" aria-label={prompt === 'scene' ? 'Confirm scene cleanup' : 'Confirm session cleanup'}>
        {prompt === 'session' && <>
          <p>Session counters reset and Improvement marks clear when you confirm.</p>
          {pending.length > 0 && <>
            <p>Roll these marked Skills without modifiers, then record any earned Build Points and upgrades in Build.</p>
            <ul className="reference-rules">{alphabetical(pending, ({ name }) => name).map(({ key, summary, target }) => <li key={key}>
              <div>{summary}</div>
              <span className="sheet-note">Skill Total to Roll · {displayedTotal(target)}</span>
            </li>)}</ul>
          </>}
        </>}
        <p>Reset Action Points and clean up the scene for the character and its Independent Skills. Remove {expired} temporary {expired === 1 ? 'condition' : 'conditions'} and restore {resetting} Static {resetting === 1 ? 'Magnitude' : 'Magnitudes'}. Scene counters reset. Independent Skills with Reset also clear Damage Value and Defeated.</p>
        <button type="button" className="primary-button" onClick={confirm}>
          {prompt === 'scene' ? 'Confirm End Scene/Combat' : 'Confirm End Session'}
        </button>
      </div>}
    </section>
  )
}
