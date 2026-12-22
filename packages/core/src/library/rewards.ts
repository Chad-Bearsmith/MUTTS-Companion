import { incomingSkill } from './build-cost.ts'
import type { Skill } from '../domain/sheet.ts'
import type { EntityPlay } from '../domain/play.ts'
import { bareName } from '../domain/bound-name.ts'
import { findLinkedTag, tagVariableValue, type ReferencePack } from './reference.ts'

// Wealth & Rewards → Attached To X. Never cascade from an ambiguous name.
export function attachments(pack: ReferencePack, skills: readonly Skill[], root: Skill) {
  const transferable = (s: Skill) => s.tags.some((t) => findLinkedTag(pack, t)?.id === 'reward-unique.transferable')
  if (!transferable(root)) return []
  const unique = skills.filter((s) => transferable(s) && s.name === root.name).length === 1
  return skills.filter(
    (s) =>
      s.id !== root.id &&
      s.tags.some((t) => {
        if (findLinkedTag(pack, t)?.id !== 'reward-unique.attached-to-x') return false
        const x = bareName(tagVariableValue(t, 'X'))
        return x !== '' && (x === root.id || (unique && x === root.name))
      }),
  )
}

// Keep build entries and counters for exchange and review, even after the last use.
export function lostRewards(pack: ReferencePack, skills: readonly Skill[], state: EntityPlay) {
  const lost = new Set<string>()
  for (const skill of skills) {
    const spent = skill.tags.some(
      (t) =>
        findLinkedTag(pack, t)?.id === 'reward.uses' &&
        state.trackers.some((c) => c.id === 'auto:' + skill.id + '/' + t.id && c.automatic && c.count === 0),
    )
    const exhausted =
      skill.tags.some((t) => findLinkedTag(pack, t)?.id === 'reward-restriction.no-reset') &&
      skill.tags.some((t) =>
        state.effects.some((e) => e.id === 'auto:' + skill.id + '/' + t.id && e.noReset && !e.current),
      ) &&
      !skill.tags.some((t) =>
        state.effects.some((e) => e.id === 'auto:' + skill.id + '/' + t.id && e.noReset && e.current),
      )
    if (!spent && !exhausted) continue
    lost.add(skill.id)
    for (const item of attachments(pack, skills, skill)) lost.add(item.id)
  }
  return lost
}

export function rewardPoints(points: number, amount: number) {
  const result = points + Math.abs(amount)
  if (!Number.isSafeInteger(result)) throw new Error('Reward exceeds the Build Point limit.')
  return result
}

// Wealth & Rewards → Unique Tags. The selector keys are portable Skill IDs,
// never indexes, display labels or native Item IDs.
export type AttachmentChoices = Record<string, string>
export function transferPlan(pack: ReferencePack, skills: readonly Skill[], id: string, choices: AttachmentChoices = {}) {
  const plan = attachmentPlan(pack, skills, id, choices)
  return { ...plan, entries: plan.entries.map(skill => incomingSkill(pack, skill)) }
}

function attachmentPlan(
  pack: ReferencePack,
  skills: readonly Skill[],
  id: string,
  choices: AttachmentChoices = {},
) {
  const has = (s: Skill, rule: string) => s.tags.some((t) => findLinkedTag(pack, t)?.id === rule)
  const root = skills.find((s) => s.id === id)
  if (!root || !has(root, 'reward-unique.transferable') || has(root, 'reward-unique.attached-to-x'))
    throw new Error('This Skill is unavailable for transfer.')
  const parents = skills.filter((s) => s.name === root.name && has(s, 'reward-unique.transferable'))
  const pick: Skill[] = [],
    entries = [root],
    remaining: Skill[] = []
  for (const skill of skills) {
    if (skill === root) continue
    const tag = skill.tags.find((t) => findLinkedTag(pack, t)?.id === 'reward-unique.attached-to-x')
    const x = tag && bareName(tagVariableValue(tag, 'X'))
    if (!tag || !x || (x !== root.id && x !== root.name)) {
      remaining.push(skill)
      continue
    }
    const parent = x === root.id || parents.length === 1 ? root : parents.find((s) => s.id === choices[skill.id])
    if (x !== root.id && parents.length > 1) pick.push(skill)
    if (!parent) {
      remaining.push(skill)
      continue
    }
    const linked = {
      ...skill,
      tags: skill.tags.map((t) => (t === tag ? { ...t, variables: t.variables.map((v) => ({ ...v })) } : t)),
    }
    const binding = linked.tags.find((t) => t.id === tag.id)!.variables.find((v) => v.name === 'X')
    if (!binding || tag.nestedTag) throw new Error('Review the attachment on ' + skill.name + '.')
    binding.value = parent.id
    ;(parent === root ? entries : remaining).push(linked)
  }
  const pending = pick.some((skill) => !parents.some((p) => p.id === choices[skill.id]))
  const invalid = entries.find(
    (s) => !has(s, 'reward-restriction.no-improvement') && !has(s, 'reward-independent.no-improvement'),
  )
  return {
    entries,
    remaining,
    pick,
    parents,
    pending,
    problem: invalid ? invalid.name + ' needs [No Improvement].' : undefined,
  }
}

// Pin existing name links before introducing a namesake into a new scope.
export function prepareDestination(pack: ReferencePack, skills: readonly Skill[], incoming: Skill[]) {
  if (skills.some((s) => incoming.some((i) => i.id === s.id))) throw new Error('The recipient already has this Skill.')
  const parents = skills.filter(
    (s) =>
      s.name === incoming[0].name && s.tags.some((t) => findLinkedTag(pack, t)?.id === 'reward-unique.transferable'),
  )
  if (!parents.length) return [...skills]
  const plan = attachmentPlan(pack, skills, parents[0].id)
  if (plan.pending) throw new Error('Review the recipient’s matching attachment names first.')
  return skills.map((s) => plan.entries.find((e) => e.id === s.id) ?? s)
}

export function transferCounters(state: EntityPlay, skills: Skill[]) {
  const ids = new Set(skills.map((s) => s.id))
  return {
    trackers: state.trackers.filter((t) => t.skillId && ids.has(t.skillId)),
    improvement: state.improvement.filter((m) => ids.has(m.skillId)),
    effects: state.effects.filter((e) => e.automatic && skills.some((s) => e.id.startsWith('auto:' + s.id + '/'))),
    skillUses: (state.skillUses ?? []).filter((u) => ids.has(u.id)),
  }
}

export function counterText(state: EntityPlay, skill: Skill) {
  return state.trackers
    .filter((t) => t.automatic && t.skillId === skill.id)
    .map((t) => t.count + ' of ' + t.resetTo + ' ' + t.name.replace(/^\d+\s*/, ''))
    .join(' · ')
}

// A stored ID is stable across renames. Render its current name on the play sheet.
export function attachmentLabel(tag: Skill['tags'][number], skills: readonly Skill[]) {
  if (tag.reference?.definitionId !== 'reward-unique.attached-to-x') return tag
  const id = tagVariableValue(tag, 'X')
  const owner =
    skills.find((s) => s.id === id) ??
    skills.flatMap((s) => (s.function === 'Independent' ? (s.entity?.skills ?? []) : [])).find((s) => s.id === id)
  return owner
    ? { ...tag, variables: tag.variables.map((v) => (v.name === 'X' ? { ...v, value: owner.name } : v)) }
    : tag
}
