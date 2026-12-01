import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { endScene, endSession } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, Skill } from '@mutts/core/domain/sheet'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { skillBase, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { coreReference } from './core'

export type SessionChange = (sheet: CharacterSheet, play: PlayState) => { sheet: CharacterSheet; play: PlayState }

export function cleanupPlay(play: PlayState, sheet: CharacterSheet, endingSession: boolean): PlayState {
  const resetIds = new Set(sheet.skills.filter(skill => skill.function === 'Independent' &&
    skill.tags.some(tag => findLinkedTag(coreReference, tag)?.id === 'independent.reset')).map(skill => skill.id))
  const clean = endingSession ? endSession : endScene
  return { ...play, root: clean(play.root, false),
    independent: play.independent.map(({ id, state }) => ({ id, state: clean(state, resetIds.has(id)) })),
    ...(play.enemyDamageLocked && { enemyDamageLocked: false }), startedAt: endingSession ? null : play.startedAt }
}

// Skill Improvement, including the Passive Skill's invested Magnitude BP and remainder.
function skillValues(skill: Skill, sheet: CharacterSheet, packs: readonly ContentPack[]) {
  const cost = skillCost(coreReference, skill, packs)
  const base = skillBase(skill, cost, sheet)
  const target = skill.function === 'Passive' && base.magnitude !== null && base.remainder !== null
    ? base.magnitude * 5 + base.remainder : base.total
  return { target, before: skill.buildPoints ?? (cost.total !== null && target !== null ? cost.total + target : null),
    manual: cost.total === null }
}

export function pendingImprovements(sheet: CharacterSheet, play: PlayState, packs: readonly ContentPack[]) {
  const entries = [{ owner: '', state: play.root }, ...play.independent.map(({ id, state }) => ({ owner: id, state }))]
  return entries.flatMap(({ owner, state }) => {
    const parent = sheet.skills.find(skill => skill.id === owner)
    const skills = owner ? parent?.function === 'Independent' ? parent.entity?.skills ?? [] : [] : sheet.skills
    return state.improvement.filter(mark => mark.status === 'pending').flatMap(({ skillId }) => {
      const universal = !owner && (skillId === 'health' || skillId === 'stamina') ? skillId : undefined
      const skill = skills.find(s => s.id === skillId)
      if (!universal && (!skill || skill.tags.some(t => findLinkedTag(coreReference, t)?.id.endsWith('.no-improvement')))) return []
      const name = universal ? universal === 'health' ? 'Health' : 'Stamina' : skill!.name
      const target = universal ? sheetUniversalTotal(sheet, universal) : skillValues(skill!, sheet, packs).target
      return [{ key: JSON.stringify([owner, skillId]), owner, skillId, label: parent ? parent.name + ' · ' + name : name, target }]
    })
  })
}

function awardSkill(sheet: CharacterSheet, owner: string, id: string) {
  const parent = sheet.skills.find(skill => skill.id === owner)
  const list = owner ? parent?.function === 'Independent' ? parent.entity?.skills : undefined : sheet.skills
  return { list, skill: list?.find(skill => skill.id === id) }
}

export function applyAward(sheet: CharacterSheet, owner: string, id: string, gain: number, packs: readonly ContentPack[], draft = sheet) {
  if (!Number.isSafeInteger(gain) || gain < 0) throw new Error('Enter a nonnegative whole BP gain.')
  if (gain === 0) return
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
  const { before, manual } = skillValues(skill, sheet, packs)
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
