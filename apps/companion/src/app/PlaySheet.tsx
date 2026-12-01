import { SheetIcon } from './SheetIcon'
import { SessionNotes } from './SessionNotes'
import type { SessionChange } from '../library/session-improvement'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { ComponentProps, ReactNode } from 'react'
import { hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { permanentSources, skillTargets } from '@mutts/core/library/automatic-play'
import { useEffect, useId, useRef, useState } from 'react'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { flawCost, skillCost } from '@mutts/core/library/build-cost'
import { conditionCatalogKey, coreReference, resolveCorePlay } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import { authoredModifier, conditionId, effectiveThresholds, isEffectActive, modifiedTotal, sheetFlawMagnitude, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import type { ModifiedTotal, ModifierSkill } from '@mutts/core/library/skill-totals'
import { conditionChoices, Conditions, ImprovementMark, PlayCounters } from './EffectAndCounters'
import type { EditEntity } from './EffectAndCounters'
import { CleanupButton, PlayControls } from './PlayControls'
import { PlayNumber, stepValue } from './PlayNumber'
import { categoryOrder, emptyIndependentBuild, emptySheet, skillFunctions } from '@mutts/core/domain/sheet'
import type { IndependentSkill, ManualTag, Skill } from '@mutts/core/domain/sheet'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy, sheetTypeName } from '@mutts/core/domain/sheet-type'
import { SheetLayoutView } from './SheetLayoutView'
import type { SheetListRenderers } from './SheetLayoutView'
import { CharacterChangedError } from '../storage/characters'
import { ExportBackupButton } from './Backups'
import { alphabetical } from './alphabetical'
import { displayedTotal, flawLabel, orderedTags, skillLabel, tagLabel } from './sheet-display'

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

function ContextualTotal({ skill, base, state, modifiers }: { skill: ModifierSkill; base: number | null; state: EntityPlay; modifiers?: ModifiedTotal }) {
  const [context, setContext] = useState<'ordinary' | 'other-target' | 'initiative'>('ordinary')
  const active = state.effects.filter(isEffectActive)
  const available = active.map((effect) => conditionId(effect, conditionCatalogKey))
  const customContext = (option: 'other-target' | 'initiative') => active.some((effect) =>
    effect.automation?.context === option && authoredModifier(effect, skill, option) !== undefined)
  const initiative = skill.id === 'stamina' &&
    (available.some((id) => id === 'condition.bane.hinder-initiative' || id === 'condition.boon.boost-initiative') || customContext('initiative'))
  const otherTarget = (!skill.universal && available.includes('condition.bane.blind')) || customContext('other-target')
  const hasContext = base !== null && (otherTarget || initiative)
  if (!hasContext && !modifiers?.modifiers.length) return null
  const selected = (context === 'other-target' && !otherTarget) || (context === 'initiative' && !initiative) ? 'ordinary' : context
  const value = modifiedTotal(base, skill, state.effects, conditionCatalogKey, selected)
  const controls = hasContext && <div className="sheet-fields">
    <label>Modifier context
      <select value={selected} onChange={(event) => {
        const context = event.target.value
        if (context === 'ordinary' || context === 'other-target' || context === 'initiative') setContext(context)
      }}>
        <option value="ordinary">Standard</option>
        {otherTarget && <option value="other-target">Targets someone else</option>}
        {initiative && <option value="initiative">Stamina for Initiative</option>}
      </select>
    </label>
    {selected !== 'ordinary' && <>
      <p>Adjusted total <strong>{value.total ?? '—'}</strong></p>
      <ModifierNotes value={value} />
    </>}
  </div>
  if (!modifiers) return controls
  return <details className="stat-breakdown"><summary>Modifiers</summary>
    <ModifierNotes value={modifiers} />{controls}
  </details>
}

function SkillDetails({ skill, tags, values, total, settings }: {
  skill: Skill
  tags: ManualTag[]
  values: ReturnType<typeof skillBase>
  total: string
  settings?: NativeFieldSetting[]
}) {
  return <div className="sheet-fields">
    <NativeFields section="skills" entryId={skill.id} mode="play" settings={settings} views={{
      function: (label) => <p>{label ?? 'Function'} <strong>{skill.function}</strong></p>,
      bp: (label) => <p>{label ?? 'Build Points'} <strong>{skill.buildPoints ?? '—'}</strong></p>,
      magnitude: (label) => skill.function === 'Passive' && <p>{label ?? 'Static Magnitude'} <strong>{values.magnitude ?? '—'}</strong></p>,
      remainder: (label) => skill.function === 'Passive' && <p>{label ?? 'Remainder BP'} <strong>{values.remainder ?? '—'}</strong></p>,
      total: (label) => skill.function !== 'Passive' && <p>
        {label ?? (skill.function === 'Independent' ? 'Health Skill Total' : 'Skill Total')} <strong>{total}</strong>
      </p>,
      description: (label) => skill.description && <>{label && <h3>{label}</h3>}<p className="sheet-description">{skill.description}</p></>,
      tags: (label) => <TagDetails tags={tags} label={label ?? 'Skill Tags'} />,
    }} defaults={(draw) => <>
      <div className="sheet-grid">{draw('function')}{draw('bp')}{draw('magnitude')}{draw('remainder')}{draw('total')}</div>
      {draw('description')}{draw('tags')}
    </>} />
  </div>
}

export function PlaySheet({ character, independent, onChange, path, screen, children, identityEditor, heading, onEndScene }: {
  path?: string
  screen?: string
  children?: ReactNode
  identityEditor?: ReactNode
  heading?: string
  onEndScene?: (change: SessionChange) => Promise<void>
  character: Character
  independent?: IndependentSkill
  onChange: (change: (play: PlayState) => PlayState, expectedRevision?: number) => Promise<void>
}) {
  const sectionId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (path && !window.location.hash.includes('/build/')) {
      titleRef.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [path])
  const [error, setError] = useState('')
  const [effectsView, setEffectsView] = useState('All')
  const [rosterSearch, setRosterSearch] = useState({ section: '', query: '' })
  const sheet = character.sheet ?? emptySheet()
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const { skills, flaws } = entity ?? sheet
  const play = resolveCorePlay(character.play ?? emptyPlay(), sheet)
  const state = entityPlay(play, independent?.id)
  const independentCost = independent && skillCost(coreReference, independent)
  const healthBase = independent && independentCost
    ? skillBase(independent, independentCost, sheet).total : sheetUniversalTotal(sheet, 'health')
  const staminaBase = sheetUniversalTotal(sheet, 'stamina')
  const healthSkill: ModifierSkill = { id: 'health', universal: true, tags: independent?.tags }
  const staminaSkill: ModifierSkill = { id: 'stamina', universal: true }
  const health = modifiedTotal(healthBase, healthSkill, state.effects, conditionCatalogKey)
  const stamina = modifiedTotal(staminaBase, staminaSkill, state.effects, conditionCatalogKey)
  const thresholds = effectiveThresholds(state, health, independent ? undefined : stamina, independent ? undefined : sheet, 'display')
  const displayHealth = independent && independentCost
    ? skillBase(independent, independentCost, sheet, 'display').total : sheetUniversalTotal(sheet, 'health', 'display')
  const displayStamina = sheetUniversalTotal(sheet, 'stamina', 'display')
  const shownHealth = displayHealth === healthBase ? health : modifiedTotal(displayHealth, healthSkill, state.effects, conditionCatalogKey)
  const shownStamina = displayStamina === staminaBase ? stamina : modifiedTotal(displayStamina, staminaSkill, state.effects, conditionCatalogKey)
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

  const tabs = ['Combat', 'Expertise', ...(!independent ? ['Independent'] : []), 'Flaws', 'Effects', 'Build', 'Details']
  const tab = tabs.find(label => label.toLowerCase() === (screen === 'independents' ? 'independent' : screen)) ?? tabs[0]
  const editingBuild = tab === 'Build'
  const sheetKind = independent ? 'Independent' : sheetTypeName(sheet.sheetType)
  const sectionTitle = ['Combat', 'Expertise', 'Independent'].includes(tab) ? tab + ' Skills'
    : tab === 'Build' || tab === 'Details' ? sheetKind + ' ' + tab : tab
  const filter = rosterSearch.section === tab ? rosterSearch.query : ''
  const searchText = filter.trim().toLocaleLowerCase()
  const conditions = { protectedIds: permanentSources(sheet, coreReference, independent), onAdded: () => setEffectsView('All'), state, edit, targets, bindings, sources, catalog: conditionChoices, showStaticAddButtons: (entity ?? sheet).showStaticAddButtons === true }

  const showEffect = (effect: EntityPlay['effects'][number]) => !path || effectsView === 'All' ||
    (effectsView === 'Active') === isEffectActive(effect)
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, fields, entryFields, contains, nativeFields, summaryFields }) => {
      const roster = skills.filter(contains).filter(skill => !path ||
        (tab === 'Combat' ? !['Expertise', 'Independent'].includes(skill.function) : skill.function === tab))
      const searchable = roster.length >= 8
      const listed = searchable && searchText ? roster.filter(skill => [skill.name, skill.description, ...skill.tags.map(tagLabel)].some(text => text.toLocaleLowerCase().includes(searchText))) : roster
      return <section className={!path ? "panel sheet-fields" : "sheet-fields standard-skills"} aria-labelledby={path ? sectionId : headingId}>
        {!path && <h2 id={headingId}>{title}</h2>}
        {searchable && <label>Find a Skill<input type="search" value={filter} onChange={event => setRosterSearch({ section: tab, query: event.target.value })} /></label>}
        {fields}
        {!listed.length && <p className="sheet-note">{roster.length ? 'No matching Skills.' : 'Add Skills in Build.'}</p>}
        {skillFunctions.map((kind) => {
          const group = listed.filter((skill) => skill.function === kind)
          if (!group.length) return null
          return (
            <section className="sheet-group" key={kind}>
              {(!path || tab !== kind) && <h3 aria-label={kind + ' Skills'}>{kind} Skills <small className="group-count">{group.length}</small></h3>}
              {alphabetical(group, ({ name }) => name).map((skill) => {
                const tags = orderedTags(skill.tags, categoryOrder[kind])
                const cost = skillCost(coreReference, skill)
                const rules = skillBase(skill, cost, sheet)
                const values = skillBase(skill, cost, sheet, 'display')
                const scope = skill.function === 'Independent' ? entityPlay(play, skill.id) : state
                const identity = { id: skill.function === 'Independent' ? 'health' : skill.id, tags, function: skill.function, universal: skill.function === 'Independent' }
                const value = skill.function === 'Passive' ? { total: null, modifiers: [] } :
                  modifiedTotal(rules.total, identity, scope.effects, conditionCatalogKey)
                const shown = values.total === rules.total ? value.total : modifiedTotal(values.total, identity, scope.effects, conditionCatalogKey).total
                const total = displayedTotal(values.total, shown)
                const counters = state.trackers.filter(({ skillId }) => skillId === skill.id)
                const untrackedTags = tags.filter(tag => !counters.some(counter => counter.automatic && counter.id === `auto:${skill.id}/${tag.id}`))
                const trackerFields = counters.length > 0 && <PlayCounters trackers={counters} edit={edit} />
                const blocked = tags.some((tag) => {
                  const id = findLinkedTag(coreReference, tag)?.id
                  return id === 'reward-independent.no-improvement' || id === 'reward-restriction.no-improvement'
                })
                return (
                  <div className="skill-card" key={skill.id}>
                    <div className="skill-heading skill-heading-card">
                      <ImprovementMark skill={skill} state={state} edit={edit} blocked={blocked} />
                      <details className="sheet-item" id={'play-entry-' + skill.id}>
                        <summary aria-describedby={counters.length ? counters.map(counter => 'counter-chip-' + counter.id).join(' ') : undefined} aria-label={skillLabel(skill, tags, total, values.magnitude, summaryFields?.(skill.id))}>
                          <span className="entry-title">{skill.name}<span className="tag-chips">{untrackedTags.map(tag => <small key={tag.id}>{tagLabel(tag)}</small>)}{counters.map(counter => <small className="counter-chip" key={counter.id} id={'counter-chip-' + counter.id}>{(counter.automatic ? counter.name.replace(/^\d+ /, '') : counter.name)} · {counter.count}{counter.automatic && counter.resetTo !== undefined ? '/' + counter.resetTo : ''}</small>)}</span></span>
                          <span className="entry-stat">{skill.function === 'Passive' ? values.magnitude ?? '—' : shown ?? '—'}<small>{skill.function === 'Passive' ? 'Static Mag.' : skill.function === 'Independent' ? 'Health' : 'Skill Total'}</small></span>
                        </summary>
                        {trackerFields && <div className="skill-quick-counters">{trackerFields}</div>}
                        <SkillDetails skill={skill} tags={tags} values={values} total={total} settings={nativeFields} />
                        <div className="sheet-fields skill-actions">
                          {entryFields(skill.id)}
                          {path && <a className="secondary-button" href={path + '/build/' + skill.id}>Edit Skill</a>}
                          {!cost.result && (values.total !== null || values.magnitude !== null) &&
                            <p className="sheet-note">Using the previously saved base value while Tag costs are unresolved.</p>}
                          {skill.function !== 'Passive' && <ContextualTotal skill={identity} base={rules.total} state={scope} />}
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
    },
    flaws: ({ title, headingId, fields, entryFields, contains, nativeFields, summaryFields }) => {
      const roster = flaws.filter(contains)
      const searchable = roster.length >= 8
      const listed = searchable && searchText ? roster.filter(flaw => [flaw.name, flaw.description, ...flaw.tags.map(tagLabel), flaw.bane && tagLabel(flaw.bane)].some(text => text?.toLocaleLowerCase().includes(searchText))) : roster
      return <section className="sheet-fields standard-skills" aria-labelledby={path ? sectionId : headingId}>
        {!path && <h2 id={headingId}>{title}</h2>}
        {searchable && <label>Find a Flaw<input type="search" value={filter} onChange={event => setRosterSearch({ section: tab, query: event.target.value })} /></label>}
        {fields}
        {!listed.length && <p className="sheet-note">{roster.length ? 'No matching Flaws.' : 'Add Flaws in Build.'}</p>}
        {alphabetical(listed, ({ name }) => name).map((flaw) => {
          const tags = orderedTags(flaw.tags, ['Flaw'])
          const cost = flawCost(coreReference, flaw)
          const magnitude = sheetFlawMagnitude(flaw, cost, sheet, 'display')
          return (
            <details className="sheet-item" key={flaw.id} id={'play-entry-' + flaw.id}>
              <summary className="ledger-summary" aria-label={flawLabel(flaw, tags, magnitude, summaryFields?.(flaw.id))}>
                <span className="ledger-name"><b>{flaw.name}</b><span className="tag-chips">{[...tags, ...(flaw.bane ? [flaw.bane] : [])].map(tag =>
                  <small key={tag.id}>{tagLabel(tag)}</small>)}</span></span>
                <span className="entry-stat">{magnitude ?? '—'}<small>Static Mag.</small></span>
              </summary>
              <div className="sheet-fields">
                <NativeFields section="flaws" entryId={flaw.id} mode="play" settings={nativeFields} views={{
                  function: (label) => <p>{label ?? 'Function'} <strong>Flaw</strong></p>,
                  points: (label) => <p>{label ?? 'Flaw Points'} <strong>{flaw.flawPoints ?? '—'}</strong></p>,
                  magnitude: (label) => <p>{label ?? 'Static Magnitude'} <strong>{magnitude ?? '—'}</strong></p>,
                  description: (label) => flaw.description && <>{label && <h3>{label}</h3>}<p className="sheet-description">{flaw.description}</p></>,
                  tags: (label) => <>
                    {!flaw.bane && <p>No Bane Tag entered.</p>}
                    <TagDetails tags={flaw.bane ? [...tags, flaw.bane] : tags} label={label ?? 'Flaw Tags'} />
                  </>,
                }} defaults={(draw) => <>
                  <div className="sheet-grid">{draw('function')}{draw('points')}{draw('magnitude')}</div>
                  {magnitude !== null && cost.staticMagnitude === undefined && <p className="sheet-note">Showing the saved Static Magnitude while the cost needs review.</p>}
                  {draw('description')}{draw('tags')}
                </>} />
                {entryFields(flaw.id)}
                {path && <a className="secondary-button" href={path + '/build/' + flaw.id}>Edit Flaw</a>}
              </div>
            </details>
          )
        })}
      </section>
    },
    banes: (list) => <Conditions {...conditions} kind="Bane" list={{ ...list, contains: entry => list.contains(entry) && showEffect(entry as EntityPlay['effects'][number]) }} />,
    boons: (list) => <Conditions {...conditions} kind="Boon" list={{ ...list, contains: entry => list.contains(entry) && showEffect(entry as EntityPlay['effects'][number]) }} />,
    counters: ({ title, headingId, fields, entryFields, listKey, contains, nativeFields, summaryFields }) => {
      const trackers = orphans.filter(contains)
      if (!trackers.length && !fields && !listKey) return null
      return <section className="panel sheet-fields" aria-labelledby={headingId}>
        <h2 id={headingId}>{title}</h2>
        {fields}
        <PlayCounters trackers={trackers} edit={edit} entryFields={entryFields} settings={nativeFields} summaryFields={summaryFields} />
        {listKey && !trackers.length && <p className="sheet-note">Add General Counters in Build.</p>}
      </section>
    },
  }

  const standard: ComponentProps<typeof SheetLayoutView>['standard'] = {
      art: (nativeFields) => (art || description || nativeFields) && <section className="panel sheet-fields" aria-label="Art and description">
        <NativeFields section="art" mode="play" settings={nativeFields} views={{
          art: (label) => art && <img className="character-art" src={art} alt={label ?? `Art for ${independent?.name ?? character.name}`} />,
          'art-divider': () => art && description && <hr className="portrait-divider" />,
          description: (label) => description && <>{label && <h3>{label}</h3>}<p className="sheet-description">{description}</p></>,
        }} defaults={(draw) => <>{draw('art')}{draw('art-divider')}{draw('description')}</>} />
      </section>,
      universal: (nativeFields) => <section className="sheet-fields sheet-grid compact-play-grid universal-strip" aria-label="Universal Skills"><NativeFields section="universal" mode="play" settings={nativeFields} views={{
        health: (label) => <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            <ImprovementMark skill={independent ?? { id: 'health', name: 'Health' }} state={independent ? play.root : state}
              edit={independent ? editParent : edit} blocked={independentTags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'reward-independent.no-improvement')} />
            <h3 aria-label={(shownHealth.total ?? '—') + ' ' + (label ?? 'Health')}><span className="stat-name">{label ?? 'Health'}</span><strong>{shownHealth.total ?? '—'}</strong>{displayHealth !== shownHealth.total && <small>Base {displayHealth ?? '—'}</small>}</h3>
          </div>
          <ContextualTotal skill={healthSkill} base={healthBase} state={state} modifiers={health} />
          <PlayCounters trackers={independent ? play.root.trackers.filter(({ skillId }) => skillId === independent.id) :
            state.trackers.filter(({ skillId }) => skillId === 'health')} edit={independent ? editParent : edit} />
        </section>,
        stamina: (label) => independent ? <section className="panel sheet-fields" aria-label="Independent Skill details">
          <h3>Independent</h3>
          <p>Creation Flaw BP <strong>{entity?.flawAllowance ?? '—'}</strong></p>
          {independentTags.length > 0 && <p className="sheet-description" aria-label="Independent Tags">{independentTags.map(tagLabel).join(' ')}</p>}
        </section> : <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            <ImprovementMark skill={{ id: 'stamina', name: 'Stamina' }} state={state} edit={edit} />
            <h3 aria-label={(shownStamina.total ?? '—') + ' ' + (label ?? 'Stamina')}><span className="stat-name">{label ?? 'Stamina'}</span><strong>{shownStamina.total ?? '—'}</strong>{displayStamina !== shownStamina.total && <small>Base {displayStamina ?? '—'}</small>}</h3>
          </div>
          <ContextualTotal skill={staminaSkill} base={isEnemy(sheet.sheetType) && state.defeated ? null : staminaBase} state={state} modifiers={stamina} />
          <PlayCounters trackers={state.trackers.filter(({ skillId }) => skillId === 'stamina')} edit={edit} />
        </section>,
      }} defaults={(draw) => <>{draw('health')}{draw('stamina')}</>} /></section>,
      enemy: (nativeFields) => !independent && isEnemy(sheet.sheetType) && <section className="panel sheet-fields" aria-label="Enemy Profile"><NativeFields section="enemy" mode="play" settings={nativeFields} views={{
        tier: (label) => <p className="sheet-note">{label ?? 'Enemy Tier'} <strong>{sheet.enemyProfile?.tier ?? 'Basic'}</strong></p>,
        threat: (label) => <p className="sheet-note">{label ?? 'Enemy Threat'} <strong>{sheet.enemyProfile?.threat ?? 'Foe'}</strong></p>,
      }} defaults={() => <p className="sheet-note">
        {sheet.enemyProfile?.tier ?? 'Basic'} {sheet.enemyProfile?.threat ?? 'Foe'} · Enemy
      </p>} /></section>,
      trackers: (nativeFields) => <PlayControls settings={nativeFields}
        enemy={!independent && isEnemy(sheet.sheetType)} state={state} play={play} independent={Boolean(independent)} thresholds={thresholds} edit={edit} editParent={editParent}
        autonomous={Boolean(independent && (entity?.autonomousOverride ?? hasAutonomousTag(coreReference, independent)))} />,
      wealth: (nativeFields) => !independent && <section className="panel sheet-fields play-wealth" aria-label="Wealth">
        <NativeFields section="wealth" mode="play" settings={nativeFields} views={{
          wealth: (label) => <PlayNumber label={label ?? 'Wealth'} value={play.wealth ?? 0} onChange={(wealth) => save((current) => ({ ...current, wealth }))}
            onStep={(delta) => save((current) => ({ ...current, wealth: stepValue(current.wealth ?? 0, delta) }))} />,
        }} />
      </section>,

  }
  const draw = (sections: ComponentProps<typeof SheetLayoutView>['sections']) =>
    <SheetLayoutView sections={sections} lists={lists} standard={standard} />
  const visible: ComponentProps<typeof SheetLayoutView>['sections'] =
    tab === 'Effects' ? ['banes', 'boons', 'counters'] : tab === 'Details' ? (identityEditor ? ['enemy'] : ['art', 'enemy']) :
    tab === 'Flaws' ? ['flaws'] : ['skills']
  return <section className="sheet-fields play-sheet" aria-label="Character sheet">
    <header className="sheet-identity">
      {art && <img src={art} alt="" />}
      <div><small>{independent ? 'Independent Skill' : sheetTypeName(sheet.sheetType)}</small>
        <h1 ref={titleRef} tabIndex={-1} >{independent?.name ?? character.name}</h1>
        {!independent && <>
          <p>{isEnemy(sheet.sheetType) ? sheet.enemyProfile?.threat : sheet.creationPackage}</p>
          <CleanupButton key={tab} action="scene" play={play} sheet={sheet} revision={character.revision}
            onApply={onEndScene ?? ((change, revision) => onChange(current => change(sheet, current).play, revision))} />
        </>}
      </div>
      {editingBuild ? <dl className="build-resource-snapshot" aria-label="Resources">
        <div><dt>Health</dt><dd>{shownHealth.total ?? '—'}</dd></div>
        {!independent && <div><dt>Stamina</dt><dd>{shownStamina.total ?? '—'}</dd></div>}
        <div><dt>Damage</dt><dd>{state.damage}</dd></div>
        <div><dt>{independent ? 'Parent AP' : 'AP'}</dt><dd>{(independent ? play.root.ap : state.ap) ?? 0}</dd></div>
        {independent && (entity?.autonomousOverride ?? hasAutonomousTag(coreReference, independent)) && <div><dt>Autonomous AP</dt><dd>{state.ap ?? 0}</dd></div>}
        {!independent && <div><dt>Wealth</dt><dd>{play.wealth ?? 0}</dd></div>}
      </dl> : draw(['universal'])}
    </header>
    {error && <p className="notice" role="alert">{error}</p>}
    {!editingBuild && <section className="resource-strip" aria-label="Resources"><h2 className="visually-hidden">Resources</h2>{draw(['trackers', 'wealth'])}</section>}
    <nav className="sheet-tabs" aria-label="Sheet sections" data-independent={Boolean(independent) || undefined}>{tabs.map((label, index) =>
      <a key={label} href={index ? path + '/' + (label === 'Independent' ? 'independents' : label.toLowerCase()) : path} aria-current={tab === label ? 'page' : undefined}><SheetIcon name={label} />{label}</a>)}</nav>
    <header className="sheet-section-head"><h2 id={sectionId}>{heading ?? sectionTitle}</h2></header>
    {tab === 'Effects' && state.effects.length > 0 && <div className="mode-strip" role="group" aria-label="Show effects">
      {['All', 'Active', 'Inactive'].map(view => <button type="button" key={view} aria-pressed={effectsView === view} onClick={() => setEffectsView(view)}>{view}</button>)}</div>}
    {tab === 'Details' && identityEditor}
    {children ?? draw(visible)}
    {tab === 'Details' && !independent && <SessionNotes key={character.id} id={character.id} saved={play.notes} save={onChange} />}
  </section>
}

export function CharacterActions({ character, identityDirty, onDuplicate, onDelete }: {
  character: Character
  identityDirty: boolean
  onDuplicate: (character: Character) => Promise<void>
  onDelete: (character: Character) => Promise<void>
}) {
  const [prompt, setPrompt] = useState<'duplicate' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deleting = prompt === 'delete'

  function toggle(next: 'duplicate' | 'delete') {
    setError('')
    setPrompt(prompt === next ? null : next)
  }

  async function confirm() {
    if (!prompt || busy || identityDirty) return
    setBusy(true)
    setError('')
    try {
      await (deleting ? onDelete(character) : onDuplicate(character))
    } catch (failure) {
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not complete this action. Try again.')
    } finally {
      setPrompt(null)
      setBusy(false)
    }
  }

  return (
    <details className="panel character-backup" onToggle={event => {
      if (!event.currentTarget.open) setPrompt(null)
    }}>
      <summary>Sheet Actions</summary>
      {identityDirty && <p className="sheet-note">Save or discard the identity changes to use these actions.</p>}
      <div className="character-action-row">
        <ExportBackupButton label="Export" characterId={character.id} disabled={identityDirty} />
        <button className="secondary-button" type="button" disabled={busy || identityDirty} aria-expanded={prompt === 'duplicate'}
          aria-controls={prompt === 'duplicate' ? 'character-action-prompt' : undefined} onClick={() => toggle('duplicate')}>Duplicate</button>
        <button className="secondary-button" type="button" disabled={busy || identityDirty} aria-expanded={deleting}
          aria-controls={deleting ? 'character-action-prompt' : undefined} onClick={() => toggle('delete')}>Delete</button>
      </div>
      {prompt && (
        <div id="character-action-prompt" role="group" aria-label={deleting ? 'Confirm character deletion' : 'Confirm character duplication'}>
          <p>{deleting ? `Delete ${character.name} from this library? You can export a backup first.` : `Create a copy of ${character.name} in this library?`}</p>
          <div className="backup-actions">
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setPrompt(null)}>Cancel</button>
            <button className="primary-button" type="button" disabled={busy || identityDirty} onClick={confirm}>{deleting ? 'Confirm Deletion' : 'Confirm Duplication'}</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </details>
  )
}
