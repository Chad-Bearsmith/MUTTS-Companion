// SRD · Reaction Skills, Trigger Tags, Restriction Tags. One event per
// declaration, even when several of its Tags or targets match.
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { Skill } from '../domain/sheet.ts'
import { linked } from './skill-payment.ts'
import { tagVariableValue } from './reference.ts'
import type { Trigger } from './targeting.ts'

const norm = (name: string) => bareName(name).toLowerCase()
const binding = (tag: Skill['tags'][number]) => norm(String(tagVariableValue(tag, 'X') ?? ''))

// Store only trigger facts from the effective declaration, never the whole sheet.
export function eventTags(skill: Skill, damage?: string) {
  const keys = new Set<string>([skill.function === 'Action' ? 'action' : skill.function === 'Reaction' ? 'reaction' : 'other'])
  for (const {id, tag} of linked(skill)) {
    const name = norm(tagDisplayName(tag))
    if (tag.category === 'Damage' && damage && name !== norm(damage)) continue
    if (id?.startsWith('effect.') || id?.startsWith('opposition.')) {
      if (id === 'effect.remove-specific') keys.add('remove-x:' + binding(tag))
      else keys.add(id.split('.')[1])
    }
    if (['Damage', 'Bane', 'Boon'].includes(tag.category ?? '')) keys.add(tag.category!.toLowerCase())
    if (['Damage', 'Bane', 'Boon', 'Unique', 'Restriction'].includes(tag.category ?? ''))
      keys.add('x:' + name)
  }
  return [...keys]
}

export function acceptsEvent(skill: Skill, self: string, event: Trigger, sourceSkill: string | undefined, keys: string[]) {
  const own = event.source === self
  if (own && sourceSkill === skill.id) return false
  const targeted = event.recipients.includes(self)
  let matches = false
  for (const { id, tag } of linked(skill)) {
    if (id === 'restriction.reactive' && own || id === 'restriction.self-active' && !own ||
        id === 'restriction.if-targeted' && !targeted || id === 'restriction.if-not-targeted' && targeted) return false
    if (!id?.startsWith('trigger.on-')) continue
    const key = id.slice('trigger.on-'.length)
    if (key === 'all' || keys.includes(key.endsWith('x') ? key + ':' + binding(tag) : key)) matches = true
  }
  return matches
}
