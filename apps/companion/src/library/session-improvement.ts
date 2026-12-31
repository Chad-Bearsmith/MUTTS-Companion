import { deactivateRestricted, frozenBoons } from '@mutts/core/library/activation'
import { isUniversalId, universalAdvancement, universalRow, universalStatus } from '@mutts/core/library/universal-improvement'
import { trainingCost } from '@mutts/core/library/training'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { endScene, endSession, entityPlay } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, Skill } from '@mutts/core/domain/sheet'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { skillBase } from '@mutts/core/library/skill-totals'
import { coreReference } from './core.ts'

export type SessionChange = (sheet: CharacterSheet, play: PlayState) => { sheet: CharacterSheet; play: PlayState }

export function cleanupPlay(play: PlayState, sheet: CharacterSheet, endingSession: boolean): PlayState {
  const resetIds = new Set(sheet.skills.filter(skill => skill.function === 'Independent' &&
    skill.tags.some(tag => findLinkedTag(coreReference, tag)?.id === 'independent.reset')).map(skill => skill.id))
  const clean = (state: PlayState['root'], reset: boolean, id?: string) => {
    const owner = sheet.skills.find(s => s.id === id)
    const frozen = frozenBoons([...sheet.skills,...(owner?.function === 'Independent' ? owner.entity?.skills ?? [] : [])],state)
    return deactivateRestricted([...sheet.skills,...(owner?.function === 'Independent' ? owner.entity?.skills ?? [] : [])],
      endingSession ? endSession(state,reset,frozen) : endScene(state,reset,false,frozen))
  }
  const next = {...play}
  delete next.manualCombat
  return { ...next, root: clean(play.root, false),
    independent: play.independent.map(({ id, state }) => ({ id, state: clean(state, resetIds.has(id),id) })),
    ...(play.enemyDamageLocked && { enemyDamageLocked: false }), startedAt: endingSession ? null : play.startedAt }
}

// Skill Improvement, including the Passive Skill's invested Magnitude BP and remainder.
function skillValues(skill: Skill, sheet: CharacterSheet) {
  const cost = skillCost(coreReference, skill)
  const base = skillBase(skill, cost, sheet)
  const target = skill.function === 'Passive' && base.magnitude !== null && base.remainder !== null
    ? base.magnitude * 5 + base.remainder : base.total
  return { target, before: skill.buildPoints ?? (cost.total !== null && target !== null ? cost.total + target : null),
    manual: cost.total === null, needsApproval: cost.approvalNeeded }
}

export function pendingImprovements(sheet: CharacterSheet, play: PlayState) {
  if (isEnemy(sheet.sheetType)) return []
  const entries = [{ owner: '', state: play.root }, ...play.independent.map(({ id, state }) => ({ owner: id, state }))]
  const pending = entries.flatMap(({ owner, state }) => {
    const parent = sheet.skills.find(skill => skill.id === owner)
    const skills = owner ? parent?.function === 'Independent' ? parent.entity?.skills ?? [] : [] : sheet.skills
    return state.improvement.filter(mark => mark.status === 'pending').flatMap(({ skillId }) => {
      if (!owner && isUniversalId(skillId)) return []
      const skill = skills.find(s => s.id === skillId)
      if (!skill || skill.tags.some(t => findLinkedTag(coreReference, t)?.id.endsWith('.no-improvement'))) return []
      const name = skill.name
      const target = skillValues(skill, sheet).target
      return [{ key: JSON.stringify([owner, skillId]), owner, skillId, label: parent ? parent.name + ' · ' + name : name, target }]
    })
  })
  if (universalStatus(play.root.improvement) === 'pending') pending.unshift({ ...universalRow, owner: '', target: null })
  return pending
}

type TrainingOption = ReturnType<typeof pendingImprovements>[number] & { price: number | null; before: number | null }

// Skill Rules → Training a Skill. Price uses the investment before this session's award.
export function trainingOptions(sheet: CharacterSheet, play: PlayState): TrainingOption[] {
  if (isEnemy(sheet.sheetType)) return []
  const options: TrainingOption[] = []
  function add(owner: string, skillId: string, label: string, target: number | null, before: number | null) {
    if (entityPlay(play, owner).improvement.some(mark => mark.skillId === skillId)) return
    options.push({ owner, skillId, key: JSON.stringify([owner, skillId]), label, target,
      before, price: target === null ? null : trainingCost(before) })
  }
  if (!universalStatus(play.root.improvement)) {
    const { before, price, problem } = universalAdvancement(sheet)
    options.push({ ...universalRow, owner: '', target: null, before, price: problem ? null : price })
  }
  function addSkill(skill: Skill, parent?: Skill) {
    if (skill.tags.some(tag => findLinkedTag(coreReference, tag)?.id.endsWith('.no-improvement'))) return
    const { before, target, needsApproval } = skillValues(skill, sheet)
    add(parent?.id ?? '', skill.id, parent ? parent.name + ' · ' + skill.name : skill.name, target, needsApproval ? null : before)
  }
  for (const skill of sheet.skills) {
    addSkill(skill)
    if (skill.function === 'Independent') for (const child of skill.entity?.skills ?? []) addSkill(child, skill)
  }
  return options.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base', numeric: true }))
}

export function payForTraining(sheet: CharacterSheet, play: PlayState, selected: readonly TrainingOption[]): PlayState {
  if (!selected.length) return play
  const available = trainingOptions(sheet, play)
  if (new Set(selected.map(row => row.key)).size !== selected.length) throw new Error('Train each Skill only once per session.')
  let cost = 0
  for (const row of selected) {
    const current = available.find(option => option.key === row.key)
    if (!current || current.price === null || current.before !== row.before || current.price !== row.price || current.target !== row.target)
      throw new Error('Save the Build changes for ' + row.label + ' before Training.')
    cost += current.price
  }
  if (!Number.isSafeInteger(cost) || cost > (play.wealth ?? 0)) throw new Error('Insufficient Wealth for the selected Training.')
  return { ...play, wealth: (play.wealth ?? 0) - cost }
}

function awardSkill(sheet: CharacterSheet, owner: string, id: string) {
  const parent = sheet.skills.find(skill => skill.id === owner)
  const list = owner ? parent?.function === 'Independent' ? parent.entity?.skills : undefined : sheet.skills
  return { list, skill: list?.find(skill => skill.id === id) }
}

export function applyAward(sheet: CharacterSheet, owner: string, id: string, gain: number, draft = sheet) {
  if (!Number.isSafeInteger(gain) || gain < 0) throw new Error('Enter a nonnegative whole BP gain.')
  if (gain === 0 || isEnemy(sheet.sheetType)) return
  function add(before: number) {
    if (!Number.isSafeInteger(before + gain)) throw new Error('The resulting BP exceeds the supported range.')
    return before + gain
  }
  if (!owner && (id === 'health' || id === 'stamina')) {
    sheet[id].buildPoints = add(sheet[id].buildPoints ?? sheet[id].total ?? 0)
    return
  }
  const saved = awardSkill(sheet, owner, id)
  let skill = saved.skill
  if (!skill) {
    const entry = awardSkill(draft, owner, id).skill
    if (!entry || !saved.list) throw new Error('The marked Skill could not be found.')
    skill = structuredClone(entry)
    saved.list.push(skill)
    if (!isCharacterSheet(sheet)) throw new Error('Complete the new marked Skill before applying its BP.')
  }
  const { before, manual } = skillValues(skill, sheet)
  // Legacy manual sheets may have a saved total but no reconstructible investment.
  const legacy = manual && before === null && (skill.function === 'Passive' ? skill.magnitude !== null : skill.total !== null)
  if (!legacy) skill.buildPoints = add(before ?? 0)
  if (manual) {
    if (skill.function === 'Passive' && skill.magnitude !== null) {
      const invested = add(skill.magnitude * 5 + (skill.remainder ?? 0))
      skill.magnitude = Math.floor(invested / 5)
      skill.remainder = invested % 5
    } else if (skill.function !== 'Passive' && skill.total !== null) skill.total = add(skill.total)
  }
}
