import type { SummaryPosition } from '@mutts/core/domain/sheet-layout'
import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { orderTags, tagCategories } from '@mutts/core/domain/sheet'
import type { Flaw, ManualTag, Skill, TagCategory } from '@mutts/core/domain/sheet'
import { alphabetical } from './alphabetical'

export function orderedTags(tags: readonly ManualTag[], categories: readonly TagCategory[], sortKey = (tag: ManualTag) => tag) {
  // Old entries can retain Tags from a previous Function. Keep those grouped too.
  const order = [...categories, ...tagCategories.filter(category => !categories.includes(category))]
  return orderTags(alphabetical(tags, tag => bareName(tagDisplayName(sortKey(tag)))), order, tag => sortKey(tag).category)
}

export function tagLabel(tag: ManualTag) {
  const label = tagDisplayName(tag)
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

export function displayedTotal(base: number | null, adjusted = base) {
  return base !== null && adjusted !== null && base !== adjusted ? `${base} (${adjusted})` : String(base ?? '—')
}

export type SummaryFields = Partial<Record<SummaryPosition, string[]>>
type SummaryPart = 'total' | 'name' | 'function' | 'tags' | 'magnitude' | 'punctuation'

export function summaryText(parts: [SummaryPart, string][], fields: SummaryFields = {}) {
  const included = new Set<string>()
  const result = [...(fields.start ?? [])]
  for (const [index, [part, content]] of parts.entries()) {
    if (!included.has(part)) result.push(...(fields[`before-${part}` as SummaryPosition] ?? []))
    included.add(part)
    if (content) result.push(content)
    if (!parts.slice(index + 1).some(([later]) => later === part)) result.push(...(fields[`after-${part}` as SummaryPosition] ?? []))
  }
  for (const part of ['total', 'name', 'function', 'tags', 'magnitude'] as const) {
    if (!included.has(part)) result.push(...(fields[`before-${part}`] ?? []), ...(fields[`after-${part}`] ?? []))
  }
  return [...result, ...(fields.end ?? [])].join(' ')
}

export function skillLabel(skill: Skill, tags: ManualTag[], total: string, magnitude: number | null, fields?: SummaryFields) {
  if (!skill.name.trim()) return 'New Skill'
  const named = tags.filter(({ label }) => label.trim())
  const identity: [SummaryPart, string][] = [['name', skill.name], ['function', `[${skill.function}]`]]
  if (skill.function === 'Passive') {
    const leading = named.filter((tag) => tag.category === 'Unique' || tag.category === 'Restriction')
    const trailing = named.filter((tag) => !leading.includes(tag))
    return summaryText([...identity, ['tags', leading.map(tagLabel).join(' ')], ['punctuation', '–'],
      ['magnitude', `Magnitude ${magnitude ?? '—'}`], ['tags', trailing.map(tagLabel).join(' ')]], fields)
  }
  return summaryText([['total', total], ...identity, ['punctuation', named.length ? '–' : ''], ['tags', named.map(tagLabel).join(' ')]], fields)
}

export function flawLabel(flaw: Flaw, tags: ManualTag[], magnitude: number | null, fields?: SummaryFields) {
  if (!flaw.name.trim()) return 'New Flaw'
  return summaryText([
    ['name', flaw.name], ['function', '[Flaw]'], ['tags', tags.filter(({ label }) => label.trim()).map(tagLabel).join(' ')],
    ['punctuation', '–'], ['magnitude', `Magnitude ${magnitude ?? '—'}`], ['tags', flaw.bane?.label.trim() ? tagLabel(flaw.bane) : ''],
  ], fields)
}
