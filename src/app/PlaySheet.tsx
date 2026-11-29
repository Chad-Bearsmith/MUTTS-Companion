import { tagDisplayName } from '../domain/bound-name'
import { hasAutonomousTag, skillTargets } from '../library/automatic-play'
import { useEffect, useState } from 'react'
import { editEntity, emptyPlay, entityPlay } from '../domain/play'
import type { EntityPlay, PlayState } from '../domain/play'
import { flawCost, flawStaticMagnitude, skillCost } from '../library/build-cost'
import type { ContentPack } from '../library/content-pack'
import { conditionCatalogKey, coreReference, resolveCorePlay } from '../library/core'
import { findLinkedTag } from '../library/reference'
import { conditionId, effectiveThresholds, isEffectActive, modifiedTotal, skillBase, universalTotal } from '../library/skill-totals'
import type { ModifiedTotal, ModifierSkill } from '../library/skill-totals'
import { listInstalledPacks } from '../storage/content-packs'
import { Conditions, ImprovementMark, PlayCounters } from './EffectAndCounters'
import type { EditEntity } from './EffectAndCounters'
import { PlayCleanup, PlayControls } from './PlayControls'
import { PlayNumber, stepValue } from './PlayNumber'
import { categoryOrder, emptyIndependentBuild, emptySheet, orderTags, skillFunctions } from '../domain/sheet'
import type { Flaw, IndependentSkill, ManualTag, Skill, TagCategory } from '../domain/sheet'
import type { Character } from '../domain/character'
import { CharacterChangedError } from '../storage/characters'
import { ExportBackupButton } from './Backups'
import { alphabetical } from './alphabetical'

function tagLabel(tag: ManualTag) {
  const label = tagDisplayName(tag)
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

function orderedTags(tags: readonly ManualTag[], categories: readonly TagCategory[]) {
  return orderTags(alphabetical(tags, tagDisplayName), categories)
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

function flawLabel(flaw: Flaw, tags: ManualTag[], magnitude: number | null) {
  return [
    `${flaw.name} [Flaw]`, ...tags.map(tagLabel), '–', `Magnitude ${magnitude ?? '—'}`,
    ...(flaw.bane ? [tagLabel(flaw.bane)] : []),
  ].join(' ')
}

function tagVariables({ variables }: ManualTag) {
  return variables.map(({ name, value }) => `${name} = ${value || '—'}`).join(', ')
}

function TagDetails({ tags, label }: { tags: ManualTag[]; label: string }) {
  if (!tags.length) return null
  return (
    <ul className="skill-tag-details" aria-label={label}>
      {tags.map((tag) => (
        <li key={tag.id}>
          <p><strong>{tagLabel(tag)}</strong>{tag.variables.length > 0 && ` · ${tagVariables(tag)}`}</p>
          {tag.category && <p className="sheet-note">{tag.category}</p>}
          {tag.reference && <p className="sheet-description">{tag.reference.snapshot.description}</p>}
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
  const available = state.effects.filter(isEffectActive)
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
    {selected !== 'ordinary' && <>
      {skill.universal ? <p><strong>{value.total ?? '—'}</strong> for this roll</p> :
        <p>Skill Total for this roll <strong>{value.total ?? '—'}</strong></p>}
      <ModifierNotes value={value} />
    </>}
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
      <TagDetails tags={tags} label="Skill Tags" />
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
  const play = resolveCorePlay(character.play ?? emptyPlay(), sheet, installed)
  const state = entityPlay(play, independent?.id)
  const healthBase = independent ? skillBase(independent, skillCost(coreReference, independent, installed)).total : universalTotal(sheet.health)
  const staminaBase = universalTotal(sheet.stamina)
  const healthSkill: ModifierSkill = { id: 'health', universal: true, tags: independent?.tags }
  const staminaSkill: ModifierSkill = { id: 'stamina', universal: true }
  const health = modifiedTotal(healthBase, healthSkill, state.effects, conditionCatalogKey)
  const stamina = modifiedTotal(staminaBase, staminaSkill, state.effects, conditionCatalogKey)
  const thresholds = effectiveThresholds(state, health, independent ? undefined : stamina)
  const description = independent ? independent.description : sheet.description
  const art = independent ? entity?.art : sheet.art
  const independentTags = independent ? orderedTags(independent.tags, categoryOrder.Independent) : []
  const targets = skillTargets(skills, independent)
  const bindings = {
    skills, tags: [...independentTags, ...skills.flatMap(({ tags }) => tags)], effects: state.effects,
    hasStamina: !independent,
  }
  const sources = [
    ...state.effects.map(({ source }) => source), ...skills.map(({ name }) => name), ...flaws.map(({ name }) => name),
    ...(independent ? [independent.name, character.name] : []),
  ]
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
    <section className="sheet-fields" aria-label="Character sheet">
      {error && <p className="notice" role="alert">{error}</p>}
      {(art || description) && <section className="panel sheet-fields" aria-label="Art and description">
        {art && <img className="character-art" src={art} alt={`Art for ${independent?.name ?? character.name}`} />}
        {art && description && <hr className="portrait-divider" />}
        {description && <p className="sheet-description">{description}</p>}
      </section>}
      <div className="sheet-grid compact-play-grid">
        <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            <ImprovementMark skill={independent ?? { id: 'health', name: 'Health' }} state={independent ? play.root : state}
              edit={independent ? editParent : edit} blocked={independentTags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'reward-independent.no-improvement')} />
            <h3>{health.total ?? '—'} Health</h3>
          </div>
          <ModifierNotes value={health} />
          <ContextualTotal skill={healthSkill} base={healthBase} state={state} />
          <PlayCounters trackers={independent ? play.root.trackers.filter(({ skillId }) => skillId === independent.id) :
            state.trackers.filter(({ skillId }) => skillId === 'health')} edit={independent ? editParent : edit} />
        </section>
        {independent ? <section className="panel sheet-fields" aria-label="Independent Skill details">
          <h3>Independent</h3>
          <p>Creation Flaw BP <strong>{entity?.flawAllowance ?? '—'}</strong></p>
          {independentTags.length > 0 && <p className="sheet-description" aria-label="Independent Tags">{independentTags.map(tagLabel).join(' ')}</p>}
        </section> : <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            <ImprovementMark skill={{ id: 'stamina', name: 'Stamina' }} state={state} edit={edit} />
            <h3>{stamina.total ?? '—'} Stamina</h3>
          </div>
          <ModifierNotes value={stamina} />
          <ContextualTotal skill={staminaSkill} base={staminaBase} state={state} />
          <PlayCounters trackers={state.trackers.filter(({ skillId }) => skillId === 'stamina')} edit={edit} />
        </section>}
      </div>
      <PlayControls state={state} play={play} independent={Boolean(independent)} thresholds={thresholds} edit={edit} editParent={editParent}
        autonomous={Boolean(independent && (entity?.autonomousOverride ?? hasAutonomousTag(coreReference, independent)))} />
      {!independent && <section className="panel sheet-fields play-wealth" aria-label="Wealth">
        <PlayNumber label="Wealth" value={play.wealth ?? 0} onChange={(wealth) => save((current) => ({ ...current, wealth }))}
          onStep={(delta) => save((current) => ({ ...current, wealth: stepValue(current.wealth ?? 0, delta) }))} />
      </section>}
      <section className="sheet-fields" aria-labelledby="skills-title">
        <h2 id="skills-title">Skills</h2>
        {!skills.length && <p className="sheet-note">Add Skills in Build.</p>}
        {skillFunctions.map((kind) => {
          const group = skills.filter((skill) => skill.function === kind)
          if (!group.length) return null
          return (
            <section className="sheet-group" key={kind}>
              <h3>{kind}</h3>
              {alphabetical(group, ({ name }) => name).map((skill) => {
                const tags = orderedTags(skill.tags, categoryOrder[kind])
                const cost = skillCost(coreReference, skill, installed)
                const values = skillBase(skill, cost)
                const scope = skill.function === 'Independent' ? entityPlay(play, skill.id) : state
                const identity = { id: skill.function === 'Independent' ? 'health' : skill.id, tags, function: skill.function, universal: skill.function === 'Independent' }
                const value = skill.function === 'Passive' ? { total: null, modifiers: [] } :
                  modifiedTotal(values.total, identity, scope.effects, conditionCatalogKey)
                const blocked = tags.some((tag) => {
                  const id = findLinkedTag(coreReference, tag)?.id
                  return id === 'reward-independent.no-improvement' || id === 'reward-restriction.no-improvement'
                })
                return (
                  <div className="skill-card" key={skill.id}>
                    <div className="skill-heading skill-heading-card">
                      <ImprovementMark skill={skill} state={state} edit={edit} blocked={blocked} />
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
                    </div>
                    <ModifierNotes value={value} />
                    {skill.function === 'Independent' && (
                      <a className="secondary-button action-link independent-link" href={`#/character/${character.id}/independent/${skill.id}`}>
                        Open {skill.name} Sheet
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
        {alphabetical(flaws, ({ name }) => name).map((flaw) => {
          const tags = orderedTags(flaw.tags, ['Flaw'])
          const cost = flawCost(coreReference, flaw, installed)
          const magnitude = flawStaticMagnitude(flaw, cost)
          return (
            <details className="sheet-item" key={flaw.id}>
              <summary>{flawLabel(flaw, tags, magnitude)}</summary>
              <div className="sheet-fields">
                <div className="sheet-grid">
                  <p>Function <strong>Flaw</strong></p>
                  <p>Flaw Points <strong>{flaw.flawPoints ?? '—'}</strong></p>
                  <p>Static Magnitude <strong>{magnitude ?? '—'}</strong></p>
                </div>
                {magnitude !== null && cost.staticMagnitude === undefined && <p className="sheet-note">Showing the saved Static Magnitude while the cost needs review.</p>}
                {flaw.description && <p className="sheet-description">{flaw.description}</p>}
                {!flaw.bane && <p>No Bane Tag entered.</p>}
                <TagDetails tags={flaw.bane ? [...tags, flaw.bane] : tags} label="Flaw Tags" />
              </div>
            </details>
          )
        })}
      </section>
      <Conditions state={state} edit={edit} targets={targets} bindings={bindings} sources={sources} />
      {orphans.length > 0 && <section className="sheet-fields" aria-label="General counters">
        <h2>General counters</h2>
        <PlayCounters trackers={orphans} edit={edit} />
      </section>}
      {!independent && <PlayCleanup play={play} sheet={sheet} save={save} revision={character.revision} />}
    </section>
  )
}

export function CharacterActions({ character, editHref, onDuplicate, onDelete }: {
  character: Character
  editHref: string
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
      <div className="character-action-row">
        <a className="secondary-button action-link" href={editHref}>Build</a>
        <ExportBackupButton label="Export" characterId={character.id} />
        <button className="secondary-button" type="button" disabled={busy || confirm} onClick={() => run(onDuplicate)}>Duplicate</button>
        <button className="secondary-button" type="button" disabled={busy || confirm} onClick={() => setConfirm(true)}>Delete</button>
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
