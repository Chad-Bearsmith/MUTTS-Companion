import {combatPlay,hasUnresolved} from '../library/combat-copy'
import { availableTarget, awaitingDeployment } from '../library/combat-targets'
import { inheritedFlaw, ownerFlaw } from '@mutts/core/library/summon-flaws'
import { disablePools } from '@mutts/core/library/skill-payment'
import { spendDisable } from '../library/removal'
import {FlawEvents, useFlawNotices} from './FlawEvents'
import { conditionGroups } from '../library/condition-groups'
import { ActionButton } from './ActionButton'
import '../activation.css'
import { activationDialog, type ActivationReceipt } from '../activation-dialog'
import { activate, activationGroups, activationCost, type ActivationChoice } from '@mutts/core/library/activation'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { permanentSources } from '@mutts/core/library/automatic-play'
import {attachmentLabel} from '@mutts/core/library/rewards'
import { TransferSkill } from './TransferSkill'
import type { Transfer } from '../library/transfer'
import { lostRewards } from '@mutts/core/library/rewards'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { SkillUse, UseReceipt } from './SkillUse'
import type { ChangePlay } from '../storage/characters'
import { SheetIcon } from './SheetIcon'
import { IdentityEditor } from './IdentityEditor'
import type { SheetIdentity } from '../storage/characters'
import type { SessionChange } from '../library/session-improvement'
import { NativeFields } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { ComponentProps, ReactNode } from 'react'
import { independentPools } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { TrackedTurn } from './TrackedTurn'
import { useContext, useLayoutEffect, useEffect, useId, useRef, useState } from 'react'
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
import type { Flaw, IndependentSkill, ManualTag, Skill } from '@mutts/core/domain/sheet'
import type { Character } from '@mutts/core/domain/character'
import { isEnemy, sheetTypeName } from '@mutts/core/domain/sheet-type'
import { SheetLayoutView } from './SheetLayoutView'
import type { SheetListRenderers } from './SheetLayoutView'
import { CharacterChangedError } from '../storage/characters'
import { alphabetical } from './alphabetical'
import { displayedTotal, flawLabel, orderedTags, skillLabel, tagLabel } from './sheet-display'

function PlayEntryCard({ action, activation, entry, label, condition, tags, stat, statLabel, mark, openHref, children }: {
  action?: ReactNode
  activation?: ReactNode
  entry: Skill | Flaw
  label: string
  condition?: string
  tags: ManualTag[]
  stat: number | null
  statLabel: string
  mark?: ReactNode
  openHref?: string
  children: ReactNode
}) {
  const summary=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const node=summary.current
    const card=node?.closest<HTMLElement>('.skill-heading-card')
    if(!node||!card)return
    // The details body grows independently. Center controls on the summary only.
    const title=node.querySelector('.entry-title>span')!
    const observer=new ResizeObserver(()=>{
      card.style.setProperty('--summary-center',node.offsetHeight/2+'px')
      card.style.setProperty('--tag-clearance',Math.max(0,42-title.getBoundingClientRect().height)+'px')
    })
    observer.observe(node)
    observer.observe(title)
    return ()=>observer.disconnect()
  },[])
  const conditionId = condition ? 'condition-' + entry.id : undefined
  return <div className={`skill-heading skill-heading-card${action || openHref || activation ? ' playable' : ''}`}>
    {mark}
    <details className="sheet-item" id={'play-entry-' + entry.id}>
      <summary ref={summary} aria-describedby={conditionId} aria-label={label}>
        <span className="entry-title">
          <span>{entry.name}</span>
          {condition && <small className="passive-condition" id={conditionId}>{condition}</small>}
          <span className="tag-chips">
            <small className="function-tag">{'function' in entry ? entry.function : 'Flaw'}</small>
            {tags.map(tag => <small key={tag.id}>{tagLabel(tag).slice(1,-1)}</small>)}
          </span>
        </span>
        <span className="entry-stat">{stat ?? '—'}<small>{statLabel}</small></span>
      </summary>
      <div className="compact-skill-body">{children}</div>
    </details>
    {action}{activation}
    {openHref && <a className="primary-button action-link independent-open" href={openHref}
      title={`Open ${entry.name} Sheet`} aria-label={`Open ${entry.name} Sheet`}>
      <SheetIcon name="Popout" />
    </a>}
  </div>
}

function ModifierNotes({ value }: { value: ModifiedTotal }) {
  if (!value.modifiers.length) return null
  return <ul className="reference-rules modifier-notes">
    {value.modifiers.map(({ name, amount, sources, additive }, index) => (
      <li key={index}>{amount > 0 ? '+' : '−'}{Math.abs(amount)} {name} · {sources.join(', ')}{additive && ' · Additional'}</li>
    ))}
  </ul>
}

function UniversalHeading({ name, base, value }: { name: string; base: number | null; value: ModifiedTotal }) {
  const summaryId = useId()
  const modifier = value.modifiers.reduce((sum, item) => sum + item.amount, 0)
  const sign = modifier < 0 ? '−' : '+'
  return <h3 aria-label={(value.total ?? '—') + ' ' + name} aria-describedby={summaryId}>
    <span className="stat-name">{name}</span><strong>{value.total ?? '—'}</strong>
    <small id={summaryId}>Base {base ?? '—'}{base !== null && ` ${sign}${Math.abs(modifier)}`}</small>
  </h3>
}

function ContextualTotal({ skill, base, state, label = 'Modifier context' }: { skill: ModifierSkill; base: number | null; state: EntityPlay; label?: string }) {
  const [selected, setContext] = useState<'ordinary' | 'other-target'>('ordinary')
  const otherTarget = state.effects.some(effect => isEffectActive(effect) && (
    (!skill.universal && conditionId(effect, conditionCatalogKey) === 'condition.bane.blind') ||
    (effect.automation?.context === 'other-target' && authoredModifier(effect, skill, 'other-target') !== undefined)))
  if (skill.function === 'Expertise' || base === null || !otherTarget) return null
  const value = modifiedTotal(base, skill, state.effects, conditionCatalogKey, selected)
  return <div className="sheet-fields">
    <label>{label}
      <select value={selected} onChange={(event) => {
        const context = event.target.value
        if (context === 'ordinary' || context === 'other-target') setContext(context)
      }}>
        <option value="ordinary">Standard</option>
        <option value="other-target">Targets someone else</option>
      </select>
    </label>
    {selected !== 'ordinary' && <>
      <p>Adjusted total <strong>{value.total ?? '—'}</strong></p>
      <ModifierNotes value={value} />
    </>}
  </div>
}

function ModifierLine({base, adjusted, children}: {base: number | null; adjusted: number | null; children: ReactNode}) {
  return <div className="skill-fact-line skill-modifiers">
    <p>Base <strong>{base ?? '—'}</strong></p>
    {children}
    <p>Adjusted <strong>{adjusted ?? '—'}</strong></p>
  </div>
}

function SkillDetails({ skill, values, modifiers, settings }: {
  skill: Skill
  values: ReturnType<typeof skillBase>
  modifiers: ModifiedTotal
  settings?: NativeFieldSetting[]
}) {
  return <div className="skill-facts">
    <NativeFields section="skills" entryId={skill.id} mode="play" settings={settings} views={{
      bp: (label) => <p>{label ?? 'Build Points'} <strong>{skill.buildPoints ?? '—'}</strong></p>,
      magnitude: (label) => skill.function === 'Passive' && <p>{label ?? 'Static Magnitude'} <strong>{values.magnitude ?? '—'}</strong></p>,
      remainder: (label) => skill.function === 'Passive' && <p>{label ?? 'Remainder BP'} <strong>{values.remainder ?? '—'}</strong></p>,
      total: (label) => skill.function !== 'Passive' && <p>{label ?? (skill.function === 'Independent' ? 'Health' : 'Skill Total')} <strong>{modifiers.total ?? '—'}</strong></p>,
      description: (label) => skill.description && <>{label && <h3>{label}</h3>}<p className="sheet-description">{skill.description}</p></>,
    }} defaults={(draw) => <>
      {draw('description')}
      <div className="skill-fact-line">{draw('bp')}{draw('magnitude')}{draw('remainder')}{draw('total')}</div>
    </>} />
    {!!modifiers.modifiers.length && <ModifierLine base={values.total} adjusted={modifiers.total}>
      {modifiers.modifiers.map(({name, amount, sources, additive}, index) => <p key={index}>
        {name}{sources.length > 0 && ' (' + sources.join(', ') + ')'}{additive && ' · Additional'} <strong>{amount > 0 ? '+' : '−'}{Math.abs(amount)}</strong>
      </p>)}
    </ModifierLine>}
  </div>
}

let pendingJump: {path?:string; jump:()=>void} | undefined

export function PlaySheet({ onActivation, transfer, character, independent, onChange, path, screen, children, onIdentity, heading, onEndScene, beforeReview, temporary = false, enemyAction }: {
  path?: string
  screen?: string
  children?: ReactNode
  onIdentity?: (original: SheetIdentity, draft: SheetIdentity) => Promise<void>
  temporary?: boolean
  transfer?: Transfer
  enemyAction?: ReactNode
  heading?: string
  beforeReview?: () => Promise<Character | undefined>
  onEndScene?: (change: SessionChange) => Promise<void>
  character: Character
  independent?: IndependentSkill
  onActivation?: (choice: ActivationChoice) => Promise<void>
  onChange: ChangePlay
}) {
  const sectionId = useId()
  const [search,setSearch]=useState({tab:'',text:''})
  const [moving,setMoving]=useState<Skill>()
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (path && !window.location.hash.includes('/build/')) {
      titleRef.current?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [path])
  const [error, setError] = useState('')
  const sheet = character.sheet ?? emptySheet()
  const enemy = isEnemy(sheet.sheetType)
  const showWealth = !independent && !enemy
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const flaws = entity ? [...entity.flaws, ...sheet.flaws.filter(inheritedFlaw)] : sheet.flaws.filter(ownerFlaw)
  const playable = availableSkills(sheet.skills, independent)
  const conditionSummaries = new Map<string, string>()
  const play = resolveCorePlay(character.play ?? emptyPlay(), sheet, { owner: independent?.id, entries: conditionSummaries })
  const state = entityPlay(play, independent?.id)
  const removed = temporary && !availableTarget(character, independent?.id)
  const tracked = useContext(TrackedTurn)
  const deploying = !!tracked?.turn && tracked.round===1
  const template = enemy && !temporary
  useFlawNotices(temporary || template || children ? null : [character], false)
  const groups = template || removed ? [] : activationGroups(sheet, play, independent)
  const [receipt, setReceipt] = useState<ActivationReceipt>()
  useEffect(() => {
    if (!receipt) return
    const timeout = setTimeout(() => setReceipt(undefined), 3300)
    return () => clearTimeout(timeout)
  }, [receipt])
  function manage(skill?: string, toggle?: string) {
    if(deploying){setError('Declare active Boons through Deployment.');return}
    activationDialog({ groups, play, skill, toggle, owner: independent, name: independent?.name ?? character.name,
      submit: async (choice, paid) => {
        if (onActivation) await onActivation(choice)
        else await onChange(current => activate(sheet, current, independent, choice), character.revision)
        setReceipt(paid)
      } })
  }
  const activations = new Map(groups.flatMap(g => g.boons.map(e => [e.id, () => manage(g.skill.id,e.id)] as const)))
  function control(id: string) {
    const group = groups.find(g => g.skill.id === id)
    if (!group) return
    const active = group.boons.filter(b => b.active)
    const label = (active.length?'Manage':'Activate')+' Boons · '+group.skill.name+' · '+active.length+' of '+group.boons.length+' active'
    return <button type="button" className={'skill-use-trigger actBtn' + (active.length ? ' on' : '')} disabled={deploying} onClick={() => manage(id)} aria-label={label} title={label} aria-haspopup="dialog">
        <svg viewBox="0 0 24 24" aria-hidden="true" strokeLinecap="round"><path d="M12 3v9M6.3 6.5a8.5 8.5 0 1 0 11.4 0"/></svg>
        <small>{active.length}/{group.boons.length}</small>
      </button>
  }
  function activationDetail(id:string) {
    const group=groups.find(g=>g.skill.id===id)
    if(!group)return null
    const names=group.boons.filter(b=>b.active).map(effectDisplayName)
    const points=activationCost(group,play,independent,'parent').points
    return <small className="activation-detail">{names.length?'Active Boons · '+names.join(' · '):points?points+' AP to Activate':group.label||'Free Action'}</small>
  }
  const lost = lostRewards(coreReference, playable, state)
  const skills = playable.filter(s => !lost.has(s.id) || s.tags.some(t=>t.reference?.definitionId==='reward.uses') || state.skillUses?.some(u => u.id === s.id && !u.result))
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
  const initiative = independent || (enemy && state.defeated) ? null :
    modifiedTotal(displayStamina, staminaSkill, state.effects, conditionCatalogKey, 'initiative').total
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

  function save(action: (play: PlayState) => PlayState, expectedRevision?: number) {
    setError('')
    void onChange(action, expectedRevision).catch((failure) => {
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not save this play change. Try again.')
    })
  }
  const edit: EditEntity = (action) => save((current) => editEntity(current, independent?.id, action))
  const editParent: EditEntity = (action) => save((current) => editEntity(current, undefined, action))

  const tabs = ['Combat', 'Expertise', ...(!independent ? ['Independent'] : []), 'Flaws', 'Effects', ...(temporary ? [] : ['Build'])]
  const tab = tabs.find(label => label.toLowerCase() === (screen === 'independents' ? 'independent' : screen)) ?? tabs[0]
  useEffect(()=>{
    if(tab==='Effects' && pendingJump?.path===path && pendingJump) {
      const {jump}=pendingJump
      pendingJump=undefined
      requestAnimationFrame(jump)
    }
  },[tab,path])
  const query=search.tab===tab?search.text:''
  const matches=(entry: Skill|Flaw) => [entry.name,entry.description,'function' in entry?entry.function:'Flaw',
    ...entry.tags.map(tagLabel),'bane' in entry && entry.bane?tagLabel(entry.bane):''].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const activeByName = alphabetical(conditionGroups(state.effects).filter(group => group.entries.some(isEffectActive)), group => group.name)
  const activeGroups = ['Bane', 'Boon'].flatMap(kind => activeByName.filter(group => group.entries[0].kind === kind))
  const sheetKind = independent ? 'Independent' : sheetTypeName(sheet.sheetType)
  const sectionTitle = ['Combat', 'Expertise', 'Independent'].includes(tab) ? tab + ' Skills'
    : tab === 'Build' ? sheetKind + ' ' + tab : tab
  const protectedIds = permanentSources(sheet, coreReference, independent)
  const conditions = { recipient: independent?.name ?? character.name, protectedIds,
    disableAP:disablePools(play,independent),
    onSpendDisable:(key:string,pool:string)=>save(current=>spendDisable(current,independent,key,protectedIds,pool),character.revision), canAdd: !enemy || temporary, state, edit, targets, bindings, sources, catalog: conditionChoices }
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, fields, entryFields, contains, nativeFields, summaryFields }) => {
      const roster = skills.filter(contains).filter(matches).filter(skill => !path ||
        (tab === 'Combat' ? !['Expertise', 'Independent'].includes(skill.function) : skill.function === tab))
      return <section className={!path ? "panel sheet-fields" : "sheet-fields standard-skills"} aria-labelledby={path ? sectionId : headingId}>
        {!path && <h2 id={headingId}>{title}</h2>}

        {fields}
        {!roster.length && <p className="sheet-note">{query ? 'No matches.' : temporary ? 'No Skills on this sheet.' : 'Add Skills in Build.'}</p>}
        {skillFunctions.map((kind) => {
          const entries = roster.filter((skill) => skill.function === kind)
          if (!entries.length) return null
          return (
            <section className="sheet-group" key={kind}>
              {(!path || tab !== kind) && <h3 aria-label={kind + ' Skills'}>{kind} Skills <small className="group-count">{entries.length}</small></h3>}
              {alphabetical(entries, ({ name }) => name).map((skill) => {
                const tags = orderedTags(skill.tags, categoryOrder[kind])
                const cost = skillCost(coreReference, skill)
                const rules = skillBase(skill, cost, sheet)
                const values = skillBase(skill, cost, sheet, 'display')
                const scope = skill.function === 'Independent' ? entityPlay(play, skill.id) : state
                const identity = { id: skill.function === 'Independent' ? 'health' : skill.id, tags, function: skill.function, universal: skill.function === 'Independent' }
                const value = skill.function === 'Passive' ? { total: null, modifiers: [] } :
                  modifiedTotal(rules.total, identity, scope.effects, conditionCatalogKey)
                const displayed = values.total === rules.total ? value : modifiedTotal(values.total, identity, scope.effects, conditionCatalogKey)
                const shown = displayed.total
                const total = displayedTotal(values.total, shown)
                const parentOwned = independent && sheet.skills.includes(skill)
                const transferable=!lost.has(skill.id)&&!parentOwned && transfer && tags.some(t=>findLinkedTag(coreReference,t)?.id==='reward-unique.transferable')
                const editorPath = parentOwned ? path?.split('/independent/')[0] : path
                const condition = conditionSummaries.get(skill.id)
                const counters = state.trackers.filter(tracker => tracker.automatic && tracker.skillId === skill.id)
                const trackerFields = counters.length > 0 && <PlayCounters readOnly={template} trackers={counters} edit={edit} compact />
                const blocked = tags.some((tag) => {
                  const id = findLinkedTag(coreReference, tag)?.id
                  return id === 'reward-independent.no-improvement' || id === 'reward-restriction.no-improvement'
                })
                return (
                  <div className="skill-card" key={skill.id}>
                    <PlayEntryCard action={!removed && (!enemy || temporary) && ['Action','Reaction','Expertise'].includes(skill.function) ?
                      <SkillUse liveRoster={temporary?transfer?.roster:undefined} inTracker={temporary} total={shown} play={play} owner={independent} skill={skill} character={character} onChange={onChange}/> : null} activation={control(skill.id)} entry={skill} tags={tags.map(t=>attachmentLabel(t,playable))} condition={condition}
                      label={skillLabel(skill, tags, total, values.magnitude, summaryFields?.(skill.id))}
                      stat={skill.function === 'Passive' ? values.magnitude : shown}
                      statLabel={skill.function === 'Passive' ? 'Static Mag.' : skill.function === 'Independent' ? 'Health' : 'Skill Total'}
                      openHref={skill.function === 'Independent'
  ? `${path ?? '#/character/' + character.id}/independent/${skill.id}`
  : undefined}
                      mark={!enemy && <ImprovementMark skill={skill} state={parentOwned ? play.root : state} edit={parentOwned ? editParent : edit} blocked={blocked} />}>
                      <div className="skill-use-tools">
                        {transferable && <ActionButton icon="Transfer" label="Transfer Skill" onClick={()=>setMoving(skill)}/>}
                        {path && !temporary && <a className="secondary-button skill-edit icon-action" aria-label={'Edit Skill · ' + skill.name} title={'Edit Skill · ' + skill.name} href={editorPath + '/build/' + skill.id}><SheetIcon name="Build" /></a>}
                      </div>
                      <SkillDetails skill={skill} values={values} modifiers={displayed} settings={nativeFields} />
                      {activationDetail(skill.id)}
                      {trackerFields && <div className="skill-quick-counters">{trackerFields}</div>}
                      <UseReceipt skill={skill} state={state} use={state.skillUses?.find(item=>item.id===skill.id)}/>
                      <div className="sheet-fields skill-actions">
                        {entryFields(skill.id)}
                        {!cost.result && (values.total !== null || values.magnitude !== null) &&
                          <p className="sheet-note">Using the previously saved base value while Tag costs are unresolved.</p>}
                        {skill.function !== 'Passive' && <ContextualTotal skill={identity} base={rules.total} state={scope} />}
                      </div>
                    </PlayEntryCard>
                  </div>
                )
              })}
            </section>
          )
        })}
      </section>
    },
    flaws: ({ title, headingId, fields, entryFields, contains, nativeFields, summaryFields }) => {
      const roster = flaws.filter(contains).filter(matches)
      return <section className="sheet-fields standard-skills" aria-labelledby={path ? sectionId : headingId}>
        {!path && <h2 id={headingId}>{title}</h2>}
        {fields}
        {!roster.length && <p className="sheet-note">{query ? 'No matches.' : temporary ? 'No Flaws on this sheet.' : 'Add Flaws in Build.'}</p>}
        {alphabetical(roster, ({ name }) => name).map((flaw) => {
          const tags = orderedTags(flaw.tags, ['Flaw'])
          const cost = flawCost(coreReference, flaw)
          const condition = conditionSummaries.get(flaw.id)
          const baseMagnitude = sheetFlawMagnitude(flaw, cost, sheet, 'display')
          const growth = state.trackers.find(t=>t.id===flaw.id && t.skillId===flaw.id)?.count??0
          const source = state.effects.find(e=>e.automatic && e.id==='auto:'+flaw.id+'/'+flaw.bane?.id)
          const magnitude = baseMagnitude===null?null:baseMagnitude+growth+(source?.summonBonus??0)
          const editPath = independent && sheet.flaws.includes(flaw) ? path?.split('/independent/')[0] : path
          const allTags = flaw.bane ? [...tags, flaw.bane] : tags
          return (
            <PlayEntryCard key={flaw.id} entry={flaw} tags={allTags} condition={condition} stat={magnitude} statLabel="Static Mag."
              label={flawLabel(flaw, tags, magnitude, summaryFields?.(flaw.id))}>
              {path && !temporary && <div className="skill-use-tools">
                <a className="secondary-button skill-edit icon-action" aria-label={'Edit Flaw · ' + flaw.name} title={'Edit Flaw · ' + flaw.name} href={editPath + '/build/' + flaw.id}><SheetIcon name="Build" /></a>
              </div>}
              <div className="skill-facts">
                <NativeFields section="flaws" entryId={flaw.id} mode="play" settings={nativeFields} views={{
                  points: (label) => <p>{label ?? 'Flaw Points'} <strong>{flaw.flawPoints ?? '—'}</strong></p>,
                  magnitude: (label) => <p>{label ?? 'Static Magnitude'} <strong>{magnitude ?? '—'}</strong></p>,
                  description: (label) => flaw.description && <>{label && <h3>{label}</h3>}<p className="sheet-description">{flaw.description}</p></>,
                  tags: () => !flaw.bane && <p>No Bane Tag entered.</p>,
                }} defaults={(draw) => <>
                  {draw('description')}<div className="skill-fact-line">{draw('points')}{draw('magnitude')}
                    {source && source.current !== magnitude && <p>Current Magnitude <strong>{source.current}</strong></p>}
                  </div>
                  {magnitude !== null && cost.staticMagnitude === undefined && <p className="sheet-note">Showing the saved Static Magnitude while the cost needs review.</p>}
                  {draw('tags')}
                </>} />
                {(growth > 0 || !!source?.summonBonus) && <ModifierLine base={baseMagnitude} adjusted={magnitude}>
                  {growth > 0 && <p>Accumulated <strong>+{growth}</strong></p>}
                  {!!source?.summonBonus && <p>Deployed Summons <strong>+{source.summonBonus}</strong></p>}
                </ModifierLine>}
              </div>
              {entryFields(flaw.id)}
            </PlayEntryCard>
          )
        })}
      </section>
    },
    banes: (list) => <Conditions {...conditions} kind="Bane" list={list} />,
    boons: (list) => <Conditions {...conditions} activations={activations} kind="Boon" list={list} />,
  }

  const standard: ComponentProps<typeof SheetLayoutView>['standard'] = {
      universal: (nativeFields) => <section className="sheet-fields sheet-grid compact-play-grid universal-strip" aria-label="Universal Skills"><NativeFields section="universal" mode="play" settings={nativeFields} views={{
        health: (label) => <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            {!enemy && <ImprovementMark skill={independent ?? { id: 'health', name: 'Health' }} state={independent ? play.root : state}
              edit={independent ? editParent : edit} blocked={independentTags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'reward-independent.no-improvement')} />}
            <UniversalHeading name={label ?? 'Health'} base={displayHealth} value={shownHealth} />
          </div>
          {independent && <PlayCounters readOnly={template} trackers={play.root.trackers.filter(tracker => tracker.automatic && tracker.skillId === independent.id)} edit={editParent} />}
        </section>,
       stamina: (label) => independent ? null : <section className="panel sheet-fields universal-value">
          <div className="skill-heading">
            {!enemy && <ImprovementMark skill={{ id: 'stamina', name: 'Stamina' }} state={state} edit={edit} />}
            <UniversalHeading name={label ?? 'Stamina'} base={displayStamina} value={shownStamina} />
          </div>
          {initiative !== null && initiative !== shownStamina.total &&
            <small className="initiative-total" title="Stamina for Initiative"><span>Initiative</span> <b>{initiative}</b></small>}
        </section>,
      }} defaults={(draw) => <>{draw('health')}{draw('stamina')}</>} /></section>,
      trackers: (nativeFields) => <PlayControls roll={{sheet,play,owner:independent,name:character.name,revision:character.revision,onChange,health:shownHealth.total,stamina:shownStamina.total,threshold:thresholds.defeat,apCap:thresholds.ap}} settings={nativeFields}
        enemy={!independent && enemy} state={state} play={play} independent={Boolean(independent)} thresholds={thresholds} edit={edit} editParent={editParent}
        pools={independent ? independentPools(coreReference,independent) : {own:true,parent:false}} />,
      wealth: (nativeFields) => showWealth && <section className="panel sheet-fields play-wealth" aria-label="Wealth">
        <NativeFields section="wealth" mode="play" settings={nativeFields} views={{
          wealth: (label) => <PlayNumber icon="Wealth" label={label ?? 'Wealth'} value={play.wealth ?? 0} onChange={(wealth) => save((current) => ({ ...current, wealth }))}
            onStep={(delta) => save((current) => ({ ...current, wealth: stepValue(current.wealth ?? 0, delta) }))} />,
        }} />
      </section>,

  }
  const draw = (sections: ComponentProps<typeof SheetLayoutView>['sections']) =>
    <SheetLayoutView sections={sections} lists={lists} standard={standard} />
  const visible: ComponentProps<typeof SheetLayoutView>['sections'] =
    tab === 'Effects' ? ['banes', 'boons'] :
    tab === 'Flaws' ? ['flaws'] : ['skills']
  return <section className="sheet-fields play-sheet" aria-label="Character sheet">
    {moving&&transfer&&<TransferSkill close={()=>setMoving(undefined)} actor={character} owner={independent?.id} skill={moving} transfer={transfer} combat={temporary}/>}
    <header className="sheet-identity">
      <IdentityEditor kind={temporary && !independent ? (enemy ? 'Temporary Enemy Sheet' : 'Combat Character Sheet') :
        independent ? 'Independent Skill' : sheetKind} value={{name: independent?.name ?? character.name, art, description}}
        titleRef={titleRef} update={onIdentity}>
        {independent && <span className="tag-chips">
  <small className="function-tag">Independent</small>
  {independentTags.map(tag => <small key={tag.id}>{tagLabel(tag).slice(1,-1)}</small>)}
</span>}
        {!independent && <>
          <p>{enemy
            ? `${sheet.enemyProfile?.tier ?? 'Basic'} ${sheet.enemyProfile?.threat ?? 'Foe'}`
            : sheet.creationPackage}</p>
          {!enemy && !temporary && (play.manualCombat ? <small>Manual Combat</small> :
            <button type="button" className="secondary-button" onClick={async()=>{
              if(hasUnresolved(play) && !window.confirm('Start manual combat? Unresolved Skills and effects will be lost.'))return
              try{await onChange(p=>({...combatPlay(p,false),notes:p.notes,manualCombat:true}),character.revision)}
              catch(e){setError((e as Error).message)}
            }}>Start Manual Combat</button>)}
          {enemy || temporary ? enemyAction : <CleanupButton key={tab} action="scene" beforeReview={beforeReview} play={play} sheet={sheet} revision={character.revision}
            onApply={onEndScene ?? ((change, revision) => onChange(current => change(sheet, current).play, revision, undefined, true))} />}
        </>}
        {!temporary && !!groups.length && <button className="secondary-button deploy-boons" type="button" onClick={() => manage()}>Deploy</button>}
      </IdentityEditor>
      {removed&&<small>{awaitingDeployment(character) ? 'Awaiting Deployment' : 'Removed from Combat'}</small>}
      {draw(['universal'])}
    </header>
    {receipt && <aside className="activation-receipt" role="status">
      <button type="button" aria-label="Dismiss" onClick={() => setReceipt(undefined)}>×</button>
      <strong>{receipt.title}</strong>
      {receipt.changes.map((line,i) => <div key={i}>{line}</div>)}
      {receipt.payment && <div className="paid">✓ {receipt.payment}</div>}
    </aside>}
    {error && <p className="notice" role="alert">{error}</p>}
    <nav className="sheet-tabs" aria-label="Sheet sections" data-independent={Boolean(independent) || undefined}>{tabs.map((label, index) =>
      <a key={label} href={index ? path + '/' + (label === 'Independent' ? 'independents' : label.toLowerCase()) : path} aria-current={tab === label ? 'page' : undefined}><SheetIcon name={label} />{label}</a>)}</nav>
    <div className="sheet-spread" data-rail={!enemy || temporary || activeGroups.length>0}>
    <div className="sheet-main sheet-fields">
    <header className="sheet-section-head"><h2 id={sectionId}>{heading ?? sectionTitle}</h2>
      {['Combat','Expertise','Independent','Flaws'].includes(tab) && <input type="search" aria-label={'Search '+sectionTitle}
        placeholder="Name or Tag" value={query} onChange={e=>setSearch({tab,text:e.target.value})}/>}
    </header>
    {!template && !children && !removed && <FlawEvents key={independent?.id??character.id} sheet={sheet} state={state}
      id={character.id} owner={independent?.id} revision={character.revision} onChange={onChange} manual={tab==='Flaws'}/>}
    {children ?? draw(visible)}
    {tab === 'Effects' && <>
      <ContextualTotal skill={healthSkill} base={healthBase} state={state} label="Health modifier context" />
      {!independent && <ContextualTotal skill={staminaSkill} base={enemy && state.defeated ? null : staminaBase}
        state={state} label="Stamina modifier context" />}
    </>}
    </div>
    {(!enemy || temporary || activeGroups.length>0) && <aside className="play-rail">
      {(!enemy || temporary) && <section className="resource-strip" aria-label="Resources"><h2>Resources</h2>{draw(['trackers', 'wealth'])}</section>}
      {activeGroups.length>0 && <section className="active-list"><h2>Active Effects</h2>
        {activeGroups.map(g=><a key={g.key} data-kind={g.entries[0].kind} href={path+'/effects'} onClick={e=>{
          const jump=()=>document.getElementById('effect-'+g.entries[0].id)?.scrollIntoView({block:'center'})
          if(tab==='Effects'){e.preventDefault();jump()}
          else pendingJump={path,jump}
        }}><SheetIcon name={g.entries[0].kind}/><span>{g.name}<small>{g.entries[0].kind} · {g.entries.filter(isEffectActive).length} active</small></span><strong>{g.magnitude}</strong></a>)}
      </section>}
    </aside>}
    </div>
  </section>
}
