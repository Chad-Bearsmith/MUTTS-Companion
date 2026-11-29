import { tagDisplayName } from '../domain/bound-name'
import { orderTags } from '../domain/sheet'
import type { Flaw, ManualTag, Skill, TagCategory } from '../domain/sheet'
import { alphabetical } from './alphabetical'

export function orderedTags(tags: readonly ManualTag[], categories: readonly TagCategory[], sortKey = (tag: ManualTag) => tag) {
  return orderTags(alphabetical(tags, (tag) => tagDisplayName(sortKey(tag))), categories, (tag) => sortKey(tag).category)
}

export function tagLabel(tag: ManualTag) {
  const label = tagDisplayName(tag)
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

export function displayedTotal(base: number | null, adjusted = base) {
  return base !== null && adjusted !== null && base !== adjusted ? `${base} (${adjusted})` : String(base ?? '—')
}

export function skillLabel(skill: Skill, tags: ManualTag[], total: string, magnitude: number | null) {
  if (!skill.name.trim()) return 'New Skill'
  const name = `${skill.name} [${skill.function}]`
  const named = tags.filter(({ label }) => label.trim())
  if (skill.function === 'Passive') {
    const leading = named.filter((tag) => tag.category === 'Unique' || tag.category === 'Restriction')
    const trailing = named.filter((tag) => !leading.includes(tag))
    return [name, ...leading.map(tagLabel), '–', `Magnitude ${magnitude ?? '—'}`, ...trailing.map(tagLabel)].join(' ')
  }
  return [total, name, ...(named.length ? ['–', ...named.map(tagLabel)] : [])].join(' ')
}

export function flawLabel(flaw: Flaw, tags: ManualTag[], magnitude: number | null) {
  if (!flaw.name.trim()) return 'New Flaw'
  return [
    `${flaw.name} [Flaw]`, ...tags.filter(({ label }) => label.trim()).map(tagLabel), '–', `Magnitude ${magnitude ?? '—'}`,
    ...(flaw.bane?.label.trim() ? [tagLabel(flaw.bane)] : []),
  ].join(' ')
}
