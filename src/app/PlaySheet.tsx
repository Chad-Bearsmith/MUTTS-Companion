import { useEffect, useState } from 'react'
import { editEntity, emptyPlay, entityPlay } from '../domain/play'
import type { EntityPlay, PlayState } from '../domain/play'
import { skillCost } from '../library/build-cost'
import type { ContentPack } from '../library/content-pack'
import { conditionCatalogKey, coreReference } from '../library/core'
import { findLinkedTag } from '../library/reference'
import { conditionId, effectTagTarget, effectiveThresholds, modifiedTotal, skillBase, universalTotal } from '../library/skill-totals'
import type { ModifiedTotal, ModifierSkill } from '../library/skill-totals'
import { listInstalledPacks } from '../storage/content-packs'
import { Conditions, ImprovementMark, PlayCounters } from './EffectAndCounters'
import type { EditEntity, SkillChoice } from './EffectAndCounters'
import { PlayCleanup, PlayControls } from './PlayControls'
import { PlayNumber } from './PlayNumber'
import { categoryOrder, emptyIndependentBuild, emptySheet, orderTags, skillFunctions } from '../domain/sheet'
import type { Flaw, IndependentSkill, ManualTag, Skill } from '../domain/sheet'
import type { Character } from '../domain/character'
import { CharacterChangedError } from '../storage/characters'
import { ExportBackupButton } from './Backups'

function tagLabel({ label }: ManualTag) {
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

function skillLabel(skill: Skill, tags: ManualTag[], total: number | null, magnitude: number | null) {
  const name = `${skill.name} [${skill.function}]`
  if (skill.function === 'Passive') {
    const leading = tags.filter((tag) => tag.category === 'Unique' || tag.category === 'Restriction')
    const trailing = tags.filter((tag) => !leading.includes(tag))
    return [name, ...leading.map(tagLabel), '–', `Magnitude ${magnitude ?? '—'}`, ...trailing.map(tagLabel)].join(' ')
  }
  return [total ?? '—', name, ...(tags.length ? ['–', ...tags.map(tagLabel)] : [])].join(' ')
}

function flawLabel(flaw: Flaw, tags: ManualTag[]) {
  return [
    `${flaw.name} [Flaw]`, ...tags.map(tagLabel), '–', `Magnitude ${flaw.magnitude ?? '—'}`,
    ...(flaw.bane ? [tagLabel(flaw.bane)] : []),
  ].join(' ')
}

function tagVariables({ variables }: ManualTag) {
  return variables.map(({ name, value }) => `${name} = ${value || '—'}`).join(', ')
}

function TagVariables({ tags }: { tags: ManualTag[] }) {
  const withVariables = tags.filter((tag) => tag.variables.length > 0)
  if (!withVariables.length) return null
  return (
    <ul className="tag-bindings">
      {withVariables.map((tag) => (
        <li key={tag.id}>
          {tagLabel(tag)} · {tagVariables(tag)}
        </li>
      ))}
    </ul>
  )
}

function ModifierNotes({ value }: { value: ModifiedTotal }) {
  if (!value.modifiers.length) return null
  return <ul className="reference-rules modifier-notes">
    {value.modifiers.map(({ name, amount, sources, additive }, index) => (
      <li key={index}>{amount > 0 ? '+' : '−'}{Math.abs(amount)} {name} · {sources.join(', ')}{additive && ' · Additional'}</li>
    ))}
  </ul>
}

function ContextualTotal({ skill, base, state }: { skill: ModifierSkill; base: number | null; state: EntityPlay }) {
  const [context, setContext] = useState<'ordinary' | 'other-target' | 'initiative'>('ordinary')
  const available = state.effects.filter(({ active, current }) => active && current > 0)
    .map((effect) => conditionId(effect, conditionCatalogKey))
  const initiative = skill.id === 'stamina' && available.some((id) => id === 'condition.bane.hinder-initiative' || id === 'condition.boon.boost-initiative')
  const blind = !skill.universal && available.includes('condition.bane.blind')
  if ((!blind && !initiative) || base === null) return null
  const selected = (context === 'other-target' && !blind) || (context === 'initiative' && !initiative) ? 'ordinary' : context
  const value = modifiedTotal(base, skill, state.effects, conditionCatalogKey, selected)
  return <div className="sheet-fields">
    <label>Roll context
      <select value={selected} onChange={(event) => {
        const context = event.target.value
        if (context === 'ordinary' || context === 'other-target' || context === 'initiative') setContext(context)
      }}>
        <option value="ordinary">Standard</option>
        {blind && <option value="other-target">Targets someone else</option>}
        {initiative && <option value="initiative">Stamina for Initiative</option>}
      </select>
    </label>
    {selected !== 'ordinary' && <><p>Skill Total for this roll <strong>{value.total ?? '—'}</strong></p><ModifierNotes value={value} /></>}
  </div>
}

function SkillDetails({ skill, tags, values }: { skill: Skill; tags: ManualTag[]; values: ReturnType<typeof skillBase> }) {
  return (
    <div className="sheet-fields">
      <div className="sheet-grid">
        <p>Function <strong>{skill.function}</strong></p>
        <p>Build Points <strong>{skill.buildPoints ?? '—'}</strong></p>
        {skill.function === 'Passive' ? (
          <>
            <p>Static Magnitude <strong>{values.magnitude ?? '—'}</strong></p>
            <p>Remainder BP <strong>{values.remainder ?? '—'}</strong></p>
          </>
        ) : (
          <p>{skill.function === 'Independent' ? 'Health Skill Total' : 'Skill Total'} <strong>{values.total ?? '—'}</strong></p>
        )}
      </div>
      {skill.description && <p className="sheet-description">{skill.description}</p>}
      {tags.length > 0 && (
        <ul className="skill-tag-details" aria-label="Skill Tags">
          {tags.map((tag) => (
            <li key={tag.id}>
              <p><strong>{tagLabel(tag)}</strong>{tag.variables.length > 0 && ` · ${tagVariables(tag)}`}</p>
              {tag.category && <p className="sheet-note">{tag.category}</p>}
              {tag.reference && <p className="sheet-description">{tag.reference.snapshot.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PlaySheet({ character, independent, onChange }: {
  character: Character
  independent?: IndependentSkill
  onChange: (change: (play: PlayState) => PlayState, expectedRevision?: number) => Promise<void>
}) {
  const [error, setError] = useState('')
  const [installed, setInstalled] = useState<ContentPack[]>([])
  useEffect(() => {
    let active = true
    listInstalledPacks().then((packs) => { if (active) setInstalled(packs) }, () => {})
    return () => { active = false }
  }, [])

  const sheet = character.sheet ?? emptySheet()
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const { skills, flaws } = entity ?? sheet
  const play = character.play ?? emptyPlay()
  const state = entityPlay(play, independent?.id)
  const healthBase = independent ? skillBase(independent, skillCost(coreReference, independent, installed)).total : universalTotal(sheet.health)
  const staminaBase = universalTotal(sheet.stamina)
  const healthSkill: ModifierSkill = { id: 'health', universal: true, tags: independent?.tags }
  const staminaSkill: ModifierSkill = { id: 'stamina', universal: true }
  const health = modifiedTotal(healthBase, healthSkill, state.effects, conditionCatalogKey)
  const stamina = modifiedTotal(staminaBase, staminaSkill, state.effects, conditionCatalogKey)
  const thresholds = effectiveThresholds(state, health, independent ? undefined : stamina)
  const description = independent ? independent.description : sheet.description
  const independentTags = independent ? orderTags(independent.tags, categoryOrder.Independent) : []
  const localSkills = skills.filter(({ function: kind }) => kind !== 'Independent' && kind !== 'Passive')
  const targets: SkillChoice[] = [{ id: 'skill:health', name: 'Skill · Health' }]
  if (!independent) targets.push({ id: 'skill:stamina', name: 'Skill · Stamina' })
  for (const skill of localSkills) targets.push({ id: `skill:${skill.id}`, name: `Skill · ${skill.name}` })
  const tagTargets = new Map(localSkills.flatMap(({ tags }) => tags.map((tag) => [effectTagTarget(tag), `Tag · ${tag.label}`] as const)))
  if (independent) {
    for (const tag of independent.tags) tagTargets.set(effectTagTarget(tag), `Tag · ${tag.label}`)
  }
  for (const [id, name] of tagTargets) targets.push({ id, name })
  const orphans = state.trackers.filter(({ skillId }) => skillId === null ||
    ((independent || (skillId !== 'health' && skillId !== 'stamina')) && !skills.some(({ id }) => skillId === id)))

  function save(action: (play: PlayState) => PlayState, expectedRevision?: number) {
    setError('')
    void onChange(action, expectedRevision).catch((failure) => {
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not save this play change. Try again.')
    })
  }
  const edit: EditEntity = (action) => save((current) => editEntity(current, independent?.id, action))
  const editParent: EditEntity = (action) => save((current) => editEntity(current, undefined, action))

  return (
    <section className="sheet-fields" aria-labelledby="play-title">
      <h2 id="play-title">Play</h2>
      {error && <p className="notice" role="alert">{error}</p>}
      {!independent && <section className="panel sheet-fields" aria-label="Character art">
        <h3>Character art</h3>
        {sheet.art ? <img className="character-art" src={sheet.art} alt={`Art for ${character.name}`} /> : <p className="sheet-note">Add art in Build.</p>}
      </section>}
      {description && <p className="sheet-description">{description}</p>}
      <div className="sheet-grid play-grid">
        <section className="panel sheet-fields universal-value">
          <h3>Health</h3>
          <p>Skill Total <strong>{health.total ?? '—'}</strong></p>
          <ModifierNotes value={health} />
          {independent ? (
            <>
              {entity?.flawAllowance != null && <p>Creation Flaw BP allowance {entity.flawAllowance}</p>}
              {independentTags.length > 0 && <p className="sheet-description">{independentTags.map(tagLabel).join(' ')}</p>}
              <TagVariables tags={independentTags} />
              <ImprovementMark skill={independent} state={play.root} edit={editParent}
                blocked={independentTags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'reward-independent.no-improvement')} />
            </>
          ) : <ImprovementMark skill={{ id: 'health', name: 'Health' }} state={state} edit={edit} />}
          <ContextualTotal skill={healthSkill} base={healthBase} state={state} />
          <PlayCounters trackers={independent ? play.root.trackers.filter(({ skillId }) => skillId === independent.id) :
            state.trackers.filter(({ skillId }) => skillId === 'health')} edit={independent ? editParent : edit} />
        </section>
        {!independent && <section className="panel sheet-fields universal-value">
          <h3>Stamina</h3>
          <p>Skill Total <strong>{stamina.total ?? '—'}</strong></p>
          <ModifierNotes value={stamina} />
          <ImprovementMark skill={{ id: 'stamina', name: 'Stamina' }} state={state} edit={edit} />
          <ContextualTotal skill={staminaSkill} base={staminaBase} state={state} />
          <PlayCounters trackers={state.trackers.filter(({ skillId }) => skillId === 'stamina')} edit={edit} />
        </section>}
      </div>
      <PlayControls state={state} play={play} independent={Boolean(independent)} thresholds={thresholds} edit={edit} />
      <Conditions state={state} edit={edit} targets={targets} />
      <section className="sheet-fields" aria-labelledby="skills-title">
        <h2 id="skills-title">Skills</h2>
        {!skills.length && <p className="sheet-note">Add Skills in Build.</p>}
        {skillFunctions.map((kind) => {
          const group = skills.filter((skill) => skill.function === kind)
          if (!group.length) return null
          return (
            <section className="sheet-group" key={kind}>
              <h3>{kind}</h3>
              {group.map((skill) => {
                const tags = orderTags(skill.tags, categoryOrder[kind])
                const cost = skillCost(coreReference, skill, installed)
                const values = skillBase(skill, cost)
                const scope = skill.function === 'Independent' ? entityPlay(play, skill.id) : state
                const identity = { id: skill.function === 'Independent' ? 'health' : skill.id, tags, universal: skill.function === 'Independent' }
                const value = skill.function === 'Passive' ? { total: null, modifiers: [] } :
                  modifiedTotal(values.total, identity, scope.effects, conditionCatalogKey)
                const blocked = tags.some((tag) => {
                  const id = findLinkedTag(coreReference, tag)?.id
                  return id === 'reward-independent.no-improvement' || id === 'reward-restriction.no-improvement'
                })
                return (
                  <div className="skill-card" key={skill.id}>
                    <details className="sheet-item">
                      <summary>{skillLabel(skill, tags, value.total, values.magnitude)}</summary>
                      <SkillDetails skill={skill} tags={tags} values={{ ...values, total: value.total }} />
                      <div className="sheet-fields skill-actions">
                        {!cost.result && (values.total !== null || values.magnitude !== null) &&
                          <p className="sheet-note">Using the previously saved base value while Tag costs are unresolved.</p>}
                        {skill.function !== 'Passive' && <ContextualTotal skill={identity} base={values.total} state={scope} />}
                        <PlayCounters trackers={state.trackers.filter(({ skillId }) => skillId === skill.id)} edit={edit} />
                      </div>
                    </details>
                    <ModifierNotes value={value} />
                    <ImprovementMark skill={skill} state={state} edit={edit} blocked={blocked} />
                    {skill.function === 'Independent' && (
                      <a className="independent-link" href={`#/character/${character.id}/independent/${skill.id}`}>
                        Open {skill.name} sheet
                      </a>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
      </section>
      <section className="sheet-fields" aria-labelledby="flaws-title">
        <h2 id="flaws-title">Flaws</h2>
        {!flaws.length && <p className="sheet-note">Add Flaws in Build.</p>}
        {flaws.map((flaw) => {
          const tags = orderTags(flaw.tags, ['Flaw'])
          return (
            <details className="sheet-item" key={flaw.id}>
              <summary>{flawLabel(flaw, tags)}</summary>
              <div className="sheet-fields">
                <p>Flaw Points {flaw.flawPoints ?? '—'}</p>
                {!flaw.bane && <p>No Bane Tag entered.</p>}
                {flaw.description && <p className="sheet-description">{flaw.description}</p>}
                <TagVariables tags={flaw.bane ? [...tags, flaw.bane] : tags} />
              </div>
            </details>
          )
        })}
      </section>
      {orphans.length > 0 && <section className="sheet-fields" aria-label="General counters">
        <h2>General counters</h2>
        <PlayCounters trackers={orphans} edit={edit} />
      </section>}
      {!independent && <section className="panel sheet-fields" aria-label="Wealth">
        <PlayNumber label="Wealth" value={play.wealth} onChange={(wealth) => save((current) => ({ ...current, wealth }))} />
      </section>}
      <PlayCleanup play={play} sheet={sheet} owner={independent?.id} save={save} revision={character.revision} />
    </section>
  )
}

export function CharacterActions({ character, onDuplicate, onDelete }: {
  character: Character
  onDuplicate: (character: Character) => Promise<void>
  onDelete: (character: Character) => Promise<void>
}) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: (character: Character) => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action(character)
    } catch (failure) {
      setConfirm(false)
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not complete this action. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel character-backup" aria-label="Character actions">
      <div className="backup-actions">
        <ExportBackupButton label="Export character" characterId={character.id} />
        <button className="secondary-button" type="button" disabled={busy || confirm} onClick={() => run(onDuplicate)}>Duplicate character</button>
        <button className="text-button" type="button" disabled={busy || confirm} onClick={() => setConfirm(true)}>Delete character</button>
      </div>
      {confirm && (
        <div role="group" aria-label="Confirm character deletion">
          <p>Delete {character.name} from this library? You can export a backup first.</p>
          <div className="backup-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={() => run(onDelete)}>Confirm deletion</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Keep character</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </section>
  )
}
