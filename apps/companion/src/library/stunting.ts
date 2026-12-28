import { orderedTags } from '@mutts/core/domain/tag-display'
import { coreReference } from './core.ts'
import { tagSnapshot, canUseTagDefinition, hasTagBinding } from '@mutts/core/library/reference'
import { editableTagCost, skillCost } from '@mutts/core/library/build-cost'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { newDuplicateTag } from '../app/build-tag-duplicates.ts'

import type { ManualTag, Skill } from '@mutts/core/domain/sheet'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { isId } from '@mutts/core/domain/sheet-validation'
export type StuntTag = ManualTag & { stuntPrice?: number }
export interface StuntDraft {
  tags: StuntTag[]
  omit: string[]
}
export function eligibleTag(d: ReferenceTag, skill: Skill) {
  return (
    d.id !== 'unique.deployment' && d.contexts.includes('Skill') &&
    !(d.id === 'unique.delay' && skill.tags.some(t => t.reference?.definitionId === 'restriction.delayed-n')) &&
    canUseTagDefinition(d, categoryOrder[skill.function], skill.function) &&
    !['Function', 'Trigger', 'Restriction', 'Expertise', 'Independent'].includes(d.category) &&
    (d.category !== 'Range' || d.id === 'range.any')
  )
}
export const cost = (t: StuntTag) =>
  t.category === 'Damage' ? 10 : (t.stuntPrice ?? editableTagCost(coreReference, t))
export const name = (t: ManualTag) => '[' + tagDisplayName(t) + ']'
const core = coreReference.manifest
export function makeTag(d: ReferenceTag, variables: Record<string, string> = {}, id = 'candidate'): StuntTag {
  if (d.category === 'Function') throw new Error('Choose a non-Function Tag.')
  return {
    id,
    label: d.label,
    category: d.category,
    variables: d.parameters.map((p) => ({ name: p.name, value: variables[p.name] ?? '' })),
    reference: {
      packId: core.id,
      contentVersion: core.contentVersion,
      rulesRevision: core.rulesRevision,
      definitionId: d.id,
      snapshot: tagSnapshot(d, 'MUTTS Core'),
    },
  }
}
export const mayStunt = (s: Skill) =>
  ['Action', 'Reaction'].includes(s.function) &&
  !s.tags.some(
    (t) =>
      ['restriction.automatic', 'reward-restriction.no-stunt'].includes(t.reference?.definitionId ?? '') ||
      ['automatic', 'no stunt'].includes(t.label.trim().toLowerCase()),
  )
export const fresh = (): StuntDraft => ({ tags: [], omit: [] })
export function effective(s: Skill, draft: StuntDraft): Skill {
  const free = draft.tags.find(t => t.reference?.definitionId === 'unique.n-free')
  return { ...s, ...(free && {stuntedFreeId: free.id}), tags: [...s.tags, ...draft.tags].filter((t) => !draft.omit.includes(t.id)) }
}
export function receipt(s: Skill, draft: StuntDraft, base: number) {
  const penalty = draft.tags.length ? 10 + draft.tags.reduce((n, t) => n + (cost(t) ?? 0), 0) : 0
  const lines = draft.omit.length ? skillCost(coreReference, s).lines : []
  const ignored = s.tags
    .filter((t) => t.category === 'Restriction' && draft.omit.includes(t.id))
    .reduce((n, t) => n + Math.max(0, -(lines.find(line => line.id === t.id)?.amount ?? 0)), 0)
  return {
    base,
    penalty,
    ignored,
    total: base - penalty - ignored,
    names: orderedTags(draft.tags, categoryOrder[s.function]).map(name),
    omissions: orderedTags([...s.tags, ...draft.tags], categoryOrder[s.function]).filter((t) => draft.omit.includes(t.id)).map(name),
  }
}

// Rebuild temporary instances against the bundled catalog at both payment entry points.
export function checkedDraft(skill: Skill, draft: StuntDraft): StuntDraft {
  if (
    !Array.isArray(draft.tags) ||
    !Array.isArray(draft.omit) ||
    (!mayStunt(skill) && draft.tags.length)
  )
    throw new Error('This Skill cannot use that stunt.')
  const ids = new Set(skill.tags.map((t) => t.id))
  const tags = draft.tags.map((t) => {
    const d = coreReference.tags.find((d) => d.id === t.reference?.definitionId)
    if (!d || !eligibleTag(d, skill) || !isId(t.id) || ids.has(t.id))
      throw new Error('Choose an eligible temporary Tag.')
    ids.add(t.id)
    const vars = Object.fromEntries(t.variables.map((v) => [v.name, v.value]))
    if (d.parameters.some((p) => typeof vars[p.name] !== 'string' || !hasTagBinding(vars[p.name].trim(), p)))
      throw new Error('Complete the Tag variables.')
    const tag = makeTag(d, vars, t.id)
    if (cost(tag) === null) {
      if (!Number.isSafeInteger(t.stuntPrice) || t.stuntPrice! < 0) throw new Error('Enter a valid Tag cost.')
      tag.stuntPrice = t.stuntPrice
    }
    return tag
  })
  const all = [...skill.tags, ...tags]
  const duplicate = newDuplicateTag([{ ...skill, tags: all }], [skill])
  if (duplicate) throw new Error(duplicate)
  for (const id of draft.omit) {
    const t = all.find((t) => t.id === id)
    if (
      !t || t.reference?.definitionId === 'reward.uses' ||
      !all.some(
        (a) => a.reference?.definitionId === (t.category === 'Restriction' ? 'unique.ignore' : 'unique.versatile'),
      ) ||
      ['unique.ignore', 'unique.versatile'].includes(t.reference?.definitionId ?? '') ||
      (t.category === 'Restriction' && editableTagCost(coreReference, t) === null)
    )
      throw new Error('Choose a Tag eligible for omission.')
  }
  return { tags, omit: [...new Set(draft.omit)] }
}
