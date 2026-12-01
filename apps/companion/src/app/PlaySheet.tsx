import { FitSheetName } from './FitSheetName'
import { SheetIcon } from './SheetIcon'
import type { SessionChange } from '../library/session-improvement'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { ComponentProps, ReactNode } from 'react'
import { hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { useEffect, useRef, useState } from 'react'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { flawCost, skillCost } from '@mutts/core/library/build-cost'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { conditionCatalogKey, coreReference, resolveCorePlay } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import { authoredModifier, conditionId, effectiveThresholds, isEffectActive, modifiedTotal, sheetFlawMagnitude, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import type { ModifiedTotal, ModifierSkill } from '@mutts/core/library/skill-totals'
import { listInstalledPacks } from '../storage/content-packs'
import { conditionChoices, Conditions, ImprovementMark, PlayCounters } from './EffectAndCounters'
import type { EditEntity } from './EffectAndCounters'
import { PlayCleanup, PlayControls } from './PlayControls'
import { PlayNumber, stepValue } from './PlayNumber'
import { categoryOrder, emptyIndependentBuild, emptySheet, skillFunctions } from '@mutts/core/domain/sheet'
import type { IndependentSkill, ManualTag, Skill } from '@mutts/core/domain/sheet'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy, sheetTypeKey, sheetTypeName } from '@mutts/core/domain/sheet-type'
import type { LayoutValue } from '@mutts/core/domain/sheet-layout'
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

function ContextualTotal({ skill, base, state }: { skill: ModifierSkill; base: number | null; state: EntityPlay }) {
  const [context, setContext] = useState<'ordinary' | 'other-target' | 'initiative'>('ordinary')
  const active = state.effects.filter(isEffectActive)
  const available = active.map((effect) => conditionId(effect, conditionCatalogKey))
  const customContext = (option: 'other-target' | 'initiative') => active.some((effect) =>
    effect.automation?.context === option && authoredModifier(effect, skill, option) !== undefined)
  const initiative = skill.id === 'stamina' &&
    (available.some((id) => id === 'condition.bane.hinder-initiative' || id === 'condition.boon.boost-initiative') || customContext('initiative'))
  const otherTarget = (!skill.universal && available.includes('condition.bane.blind')) || customContext('other-target')
  if ((!otherTarget && !initiative) || base === null) return null
  const selected = (context === 'other-target' && !otherTarget) || (context === 'initiative' && !initiative) ? 'ordinary' : context
  const value = modifiedTotal(base, skill, state.effects, conditionCatalogKey, selected)
  return <div className="sheet-fields">
    <label>Roll Context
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
      {skill.universal ? <p><strong>{value.total ?? '—'}</strong> for this roll</p> :
        <p>Skill Total for this roll <strong>{value.total ?? '—'}</strong></p>}
      <ModifierNotes value={value} />
    </>}
  </div>
}

function SkillDetails({ skill, tags, values, total, settings, trackers }: {
  skill: Skill
  tags: ManualTag[]
  values: ReturnType<typeof skillBase>
  total: string
  settings?: NativeFieldSetting[]
  trackers: ReactNode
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
      counters: (label) => trackers && <>{label && <h3>{label}</h3>}{trackers}</>,
    }} defaults={(draw) => <>
      <div className="sheet-grid">{draw('function')}{draw('bp')}{draw('magnitude')}{draw('remainder')}{draw('total')}</div>
      {draw('description')}{draw('tags')}
    </>} />
  </div>
}

export function PlaySheet({ character, independent, onChange, onLayoutChange, path, screen, children, onFinish }: {
  path?: string
  screen?: string
  children?: ReactNode
  onFinish?: (change: SessionChange) => Promise<void>
  character: Character
  independent?: IndependentSkill
  onChange: (change: (play: PlayState) => PlayState, expectedRevision?: number) => Promise<void>
  onLayoutChange?: (field: string, value: LayoutValue, entryId?: string) => Promise<void>
}) {
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (path && !window.location.hash.includes('/build/')) {
      titleRef.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [path])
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
  const independentCost = independent && skillCost(coreReference, independent, installed)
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

  const layout = !independent && typeof sheet.sheetType === 'object' ? sheet.sheetType.definition.layout : undefined
  const custom = !!layout
  const tabs = custom ? ['Sheet', 'Build'] : ['Combat', 'Expertise', ...(!independent ? ['Independent'] : []), 'Flaws', 'Effects', 'Build', 'Details']
  const tab = tabs.find(label => label.toLowerCase() === (screen === 'independents' ? 'independent' : screen)) ?? tabs[0]
  const conditions = { state, edit, targets, bindings, sources, catalog: conditionChoices(installed, character.selectedPacks ?? [], sheet.sheetType), showStaticAddButtons: (entity ?? sheet).showStaticAddButtons === true }

  const sceneCleanup = !independent && <PlayCleanup actions={custom ? 'both' : 'scene'} onFinish={onFinish} play={play} sheet={sheet} installed={installed} save={save} revision={character.revision} />
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, fields, entryFields, contains, nativeFields, arranged, summaryFields }) => {
      const listed = skills.filter(contains).filter(skill => custom || !path ||
        (tab === 'Combat' ? !['Expertise', 'Independent'].includes(skill.function) : skill.function === tab))
      return <section className={custom || !path ? "panel sheet-fields" : "sheet-fields standard-skills"} aria-labelledby={headingId}>
        <h2 id={headingId}>{!custom && path ? tab + ' Skills' : title}</h2>
        {!custom && path && tab === 'Combat' && sceneCleanup}
        {fields}
        {!listed.length && <p className="sheet-note">Add Skills in Build.</p>}
        {skillFunctions.map((kind) => {
          const group = listed.filter((skill) => skill.function === kind)
          if (!group.length) return null
          return (
            <section className="sheet-group" key={kind}>
              <h3>{kind} Skills</h3>
              {alphabetical(group, ({ name }) => name).map((skill) => {
                const tags = orderedTags(skill.tags, categoryOrder[kind])
                const cost = skillCost(coreReference, skill, installed)
                const rules = skillBase(skill, cost, sheet)
                const values = skillBase(skill, cost, sheet, 'display')
                const scope = skill.function === 'Independent' ? entityPlay(play, skill.id) : state
                const identity = { id: skill.function === 'Independent' ? 'health' : skill.id, tags, function: skill.function, universal: skill.function === 'Independent' }
                const value = skill.function === 'Passive' ? { total: null, modifiers: [] } :
                  modifiedTotal(rules.total, identity, scope.effects, conditionCatalogKey)
                const shown = values.total === rules.total ? value.total : modifiedTotal(values.total, identity, scope.effects, conditionCatalogKey).total
                const total = displayedTotal(values.total, shown)
                const counters = state.trackers.filter(({ skillId }) => skillId === skill.id)
                const trackerFields = counters.length > 0 && <PlayCounters trackers={counters} edit={edit} />
                const blocked = tags.some((tag) => {
                  const id = findLinkedTag(coreReference, tag)?.id
                  return id === 'reward-independent.no-improvement' || id === 'reward-restriction.no-improvement'
                })
                return (
                  <div className="skill-card" key={skill.id}>
                    <div className="skill-heading skill-heading-card">
                      <ImprovementMark skill={skill} state={state} edit={edit} blocked={blocked} />
                      <details className="sheet-item">
                        <summary aria-label={skillLabel(skill, tags, total, values.magnitude, summaryFields?.(skill.id))}>{custom ? skillLabel(skill, tags, total, values.magnitude, summaryFields?.(skill.id)) : <>
                          <span className="entry-title">{skill.name}<span className="tag-chips">{tags.map(tag => <small key={tag.id}>{tagLabel(tag)}</small>)}</span></span>
                          <span className="entry-stat">{skill.function === 'Passive' ? values.magnitude ?? '—' : shown ?? '—'}<small>{skill.function === 'Passive' ? 'Static Mag.' : skill.function === 'Independent' ? 'Health' : 'Skill Total'}</small></span>
                        </>}</summary>
                        <SkillDetails skill={skill} tags={tags} values={values} total={total} settings={nativeFields} trackers={trackerFields} />
                        <div className="sheet-fields skill-actions">
                          {entryFields(skill.id)}
                          {path && <a className="secondary-button" href={path + '/build/' + skill.id}>Edit Skill</a>}
                          {!cost.result && (values.total !== null || values.magnitude !== null) &&
                            <p className="sheet-note">Using the previously saved base value while Tag costs are unresolved.</p>}
                          {skill.function !== 'Passive' && <ContextualTotal skill={identity} base={rules.total} state={scope} />}
                          {!arranged && !nativeFields?.length && trackerFields}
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
      const listed = flaws.filter(contains)
      return <section className="panel sheet-fields" aria-labelledby={headingId}>
        <h2 id={headingId}>{title}</h2>
        {fields}
        {!listed.length && <p className="sheet-note">Add Flaws in Build.</p>}
        {alphabetical(listed, ({ name }) => name).map((flaw) => {
          const tags = orderedTags(flaw.tags, ['Flaw'])
          const cost = flawCost(coreReference, flaw, installed)
          const magnitude = sheetFlawMagnitude(flaw, cost, sheet, 'display')
          return (
            <details className="sheet-item" key={flaw.id}>
              <summary>{flawLabel(flaw, tags, magnitude, summaryFields?.(flaw.id))}</summary>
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
              </div>
            </details>
          )
        })}
      </section>
    },
    banes: (list) => <Conditions {...conditions} kind="Bane" list={list} />,
    boons: (list) => <Conditions {...conditions} kind="Boon" list={list} />,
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
            <h3 aria-label={(shownHealth.total ?? '—') + ' ' + (label ?? 'Health')}><span className="stat-name">{label ?? 'Health'}</span><strong>{shownHealth.total ?? '—'}</strong><small>Base {displayHealth ?? '—'}</small></h3>
          </div>
          <ModifierNotes value={health} />
          <ContextualTotal skill={healthSkill} base={healthBase} state={state} />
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
            <h3 aria-label={(shownStamina.total ?? '—') + ' ' + (label ?? 'Stamina')}><span className="stat-name">{label ?? 'Stamina'}</span><strong>{shownStamina.total ?? '—'}</strong><small>Base {displayStamina ?? '—'}</small></h3>
          </div>
          <ModifierNotes value={stamina} />
          {(!isEnemy(sheet.sheetType) || !state.defeated) && <ContextualTotal skill={staminaSkill} base={staminaBase} state={state} />}
          <PlayCounters trackers={state.trackers.filter(({ skillId }) => skillId === 'stamina')} edit={edit} />
        </section>,
      }} defaults={(draw) => <>{draw('health')}{draw('stamina')}</>} /></section>,
      enemy: (nativeFields) => !independent && isEnemy(sheet.sheetType) && <section className="panel sheet-fields" aria-label="Enemy Profile"><NativeFields section="enemy" mode="play" settings={nativeFields} views={{
        tier: (label) => <p className="sheet-note">{label ?? 'Enemy Tier'} <strong>{sheet.enemyProfile?.tier ?? 'Basic'}</strong></p>,
        threat: (label) => <p className="sheet-note">{label ?? 'Enemy Threat'} <strong>{sheet.enemyProfile?.threat ?? 'Foe'}</strong></p>,
      }} defaults={() => <p className="sheet-note">
        {sheet.enemyProfile?.tier ?? 'Basic'} {sheet.enemyProfile?.threat ?? 'Foe'} · Enemy
      </p>} /></section>,
      trackers: (nativeFields) => <PlayControls settings={nativeFields} hidden={layout?.hiddenPlayControls}
        enemy={!independent && isEnemy(sheet.sheetType)} state={state} play={play} independent={Boolean(independent)} thresholds={thresholds} edit={edit} editParent={editParent}
        autonomous={Boolean(independent && (entity?.autonomousOverride ?? hasAutonomousTag(coreReference, independent)))} />,
      wealth: (nativeFields) => !independent && <section className="panel sheet-fields play-wealth" aria-label="Wealth">
        <NativeFields section="wealth" mode="play" settings={nativeFields} views={{
          wealth: (label) => <PlayNumber label={label ?? 'Wealth'} value={play.wealth ?? 0} onChange={(wealth) => save((current) => ({ ...current, wealth }))}
            onStep={(delta) => save((current) => ({ ...current, wealth: stepValue(current.wealth ?? 0, delta) }))} />,
        }} />
      </section>,
      cleanup: sceneCleanup,
  }
  const draw = (sections?: ComponentProps<typeof SheetLayoutView>['sections']) =>
    <SheetLayoutView layout={layout} sections={sections} mode="play" scope={sheetTypeKey(sheet.sheetType)} sheet={sheet} state={state} lists={lists} standard={standard}
        onChange={(field, value, entryId) => {
          setError('')
          void onLayoutChange?.(field.id, value, entryId).catch(() => setError('Could not save this field. Reopen the sheet and try again.'))
        }} />
  if (!path) return <section className="sheet-fields play-sheet" aria-label="Character sheet">{draw()}</section>
  const visible: ComponentProps<typeof SheetLayoutView>['sections'] =
    tab === 'Effects' ? ['cleanup', 'banes', 'boons', 'counters'] : tab === 'Details' ? ['art', 'enemy'] :
    tab === 'Flaws' ? ['flaws'] : ['skills']
  return <section className="sheet-fields play-sheet" aria-label="Character sheet">
    <header className="sheet-identity">
      {!custom && art && <img src={art} alt="" />}
      <div><small>{independent ? 'Independent Skill' : sheetTypeName(sheet.sheetType)}</small>
        <h1 ref={titleRef} tabIndex={-1} className={custom ? "sheet-page-title" : undefined}>{custom ? <FitSheetName name={character.name} /> : independent?.name ?? character.name}</h1>
        {!independent && !custom && <p>{isEnemy(sheet.sheetType) ? sheet.enemyProfile?.threat : sheet.creationPackage}</p>}
      </div>
      {!custom && draw(['universal'])}
    </header>
    {error && <p className="notice" role="alert">{error}</p>}
    {!custom && <section className="resource-strip" aria-label="Resources"><h2>Resources</h2>{draw(['trackers', 'wealth'])}</section>}
    <nav className="sheet-tabs" aria-label="Sheet sections">{tabs.map((label, index) =>
      <a key={label} href={index ? path + '/' + (label === 'Independent' ? 'independents' : label.toLowerCase()) : path} aria-current={tab === label ? 'page' : undefined}><SheetIcon name={label} />{label}</a>)}</nav>
    {children ?? (custom ? draw() : draw(visible))}
    {tab === 'Details' && !independent && <label>Session Notes<textarea key={character.id} defaultValue={play.notes} maxLength={20000}
      onBlur={event => { const notes = event.target.value; if (notes !== play.notes) save(current => ({ ...current, notes })) }} /></label>}
  </section>
}

export function CharacterActions({ character, onDuplicate, onDelete }: {
  character: Character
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
    if (!prompt || busy) return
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
    <section className="panel character-backup" aria-label="Character actions">
      <div className="character-action-row">
        <ExportBackupButton label="Export" characterId={character.id} />
        <button className="secondary-button" type="button" disabled={busy} aria-expanded={prompt === 'duplicate'}
          aria-controls={prompt === 'duplicate' ? 'character-action-prompt' : undefined} onClick={() => toggle('duplicate')}>Duplicate</button>
        <button className="secondary-button" type="button" disabled={busy} aria-expanded={deleting}
          aria-controls={deleting ? 'character-action-prompt' : undefined} onClick={() => toggle('delete')}>Delete</button>
      </div>
      {prompt && (
        <div id="character-action-prompt" role="group" aria-label={deleting ? 'Confirm character deletion' : 'Confirm character duplication'}>
          <p>{deleting ? `Delete ${character.name} from this library? You can export a backup first.` : `Create a copy of ${character.name} in this library?`}</p>
          <div className="backup-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={confirm}>{deleting ? 'Confirm Deletion' : 'Confirm Duplication'}</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </section>
  )
}
