import { bareName, tagDisplayName } from './bound-name.ts'
import { categoryOrder, tagCategories, type ManualTag, type TagCategory } from './sheet.ts'

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

// Display copies only. Stored order identifies the first full-price Damage Tag.
export function orderedTags<T extends ManualTag>(tags: readonly T[], categories: readonly TagCategory[],
  key: (tag: T) => ManualTag = tag => tag) {
  const order = [...new Set([...categories, ...tagCategories])]
  const rank = (tag: ManualTag) => tag.category === null ? order.length : order.indexOf(tag.category)
  const name = (tag: ManualTag) => bareName(tagDisplayName(tag))
  return [...tags].sort((left, right) => {
    const a = key(left), b = key(right)
    const group = rank(a) - rank(b)
    if (group) return group
    const first = name(a), second = name(b)
    return Number(!first) - Number(!second) || names.compare(first, second)
  })
}

export function displayTags(entry: {function?: keyof typeof categoryOrder; tags: readonly ManualTag[]; bane?: ManualTag | null}) {
  return orderedTags(entry.bane ? [...entry.tags, entry.bane] : entry.tags,
    entry.function ? categoryOrder[entry.function] : ['Flaw', 'Bane'])
}

export function costDisplayOrder(tags: readonly ManualTag[]) {
  return ['function', ...tags.flatMap(({ id, category }, index) =>
    category === 'Trigger' && tags[index + 1]?.category !== 'Trigger' ? [id, 'trigger-cap'] : [id])]
}
