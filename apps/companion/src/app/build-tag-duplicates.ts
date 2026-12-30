import { summonBinding, summonChoice } from '@mutts/core/library/summon-flaws'
import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import type { Flaw, ManualTag, Skill } from '@mutts/core/domain/sheet'
import { hasTagBinding, tagVariableValue } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { coreReference } from '../library/core.ts'

const definitions = new Map(coreReference.tags.map(tag => [tag.id, tag]))

// R28: fixed Tags, numeric-only Tags and Attached To X are single-use definitions.
// Other parameterized Tags can repeat for distinct named choices on the same entry.
function choiceParameters(tag: ReferenceTag) {
  return tag.id === 'reward-unique.attached-to-x' ? [] : tag.parameters.filter(parameter => parameter.kind !== 'integer')
}

function namedChoice(definition: ReferenceTag, tag: ManualTag, skills: readonly Skill[]) {
  const values = []
  for (const parameter of choiceParameters(definition)) {
    const value = tagVariableValue(tag, parameter.name)
    if (!hasTagBinding(value, parameter)) return undefined
    values.push(summonBinding(definition.id) ? summonChoice(tag, skills) : bareName(value).toLowerCase())
  }
  return JSON.stringify([definition.id, ...values])
}

export function alreadyAddedTag(definition: ReferenceTag, tags: readonly ManualTag[]) {
  const single = choiceParameters(definition).length === 0
  return tags.some(tag => tag.reference?.packId === coreReference.manifest.id &&
    tag.reference.definitionId === definition.id && (single || namedChoice(definition, tag, []) === undefined))
}

function tagGroups(tags: readonly ManualTag[]) {
  const groups = new Map<ReferenceTag, ManualTag[]>()
  for (const tag of tags) {
    if (tag.reference?.packId !== coreReference.manifest.id) continue
    const definition = definitions.get(tag.reference.definitionId)
    if (!definition) continue
    const group = groups.get(definition)
    if (group) group.push(tag)
    else groups.set(definition, [tag])
  }
  return groups
}

type Entry = Skill | Flaw

export function newDuplicateTag(entries: readonly Entry[], originalEntries: readonly Entry[], skills: readonly Skill[] = []) {
  const originals = new Map(originalEntries.map(entry => [entry.id, entry]))
  for (const entry of entries) {
    const previous = originals.get(entry.id)?.tags
    if (entry.tags === previous) continue
    const originalGroups = tagGroups(previous ?? [])
    for (const [definition, tags] of tagGroups(entry.tags)) {
      if (tags.length === 1) continue
      // Allow unchanged legacy duplicates, including unfinished bindings.
      const previousTags = originalGroups.get(definition) ?? []
      const counts = new Map<string | undefined, number>()
      if (previousTags.length > 1) {
        for (const tag of previousTags) {
          const key = namedChoice(definition, tag, skills)
          counts.set(key, (counts.get(key) ?? 0) + 1)
        }
      }
      for (const tag of tags) {
        const key = namedChoice(definition, tag, skills)
        const remaining = counts.get(key) ?? (key === undefined ? 0 : 1)
        if (remaining === 0) return key === undefined
          ? `Choose a distinct value for each ${definition.label} Tag on ${entry.name}.`
          : `${tagDisplayName(tag)} is already added to ${entry.name}. Change the Tag or remove the extra copy.`
        counts.set(key, remaining - 1)
      }
    }
  }
}
