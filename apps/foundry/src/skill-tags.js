import { categoryOrder, orderTags, skillFunctions, tagCategories } from '@mutts/core/domain/sheet'
import { bareName, tagDisplayName } from '@mutts/core/domain/bound-name'
import { el } from './controls.js'

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function alphabetical(entries, name = entry => entry.name) {
  return [...entries].sort((a, b) => {
    const left = name(a).trim(), right = name(b).trim()
    return Number(!left) - Number(!right) || collator.compare(left, right)
  })
}

export function sortedTags(tags, categories, label = tagDisplayName, category = tag => tag.category) {
  const order = [...new Set([...categories, ...tagCategories])]
  return orderTags(alphabetical(tags, tag => bareName(label(tag))), order, category)
}

export function entryTags(entry) {
  const tags = entry.bane ? [...entry.tags, entry.bane] : entry.tags ?? []
  return sortedTags(tags, categoryOrder[entry.function] ?? ['Flaw', 'Bane'])
}

export function tagLabels(entry) {
  return entryTags(entry).map(tagDisplayName)
}

export function tagChips(fn,labels){
  const row=el('span')
  row.className='tags mutts-tag-row'
  if(fn==='Flaw' || skillFunctions.includes(fn)){
    const chip=el('span',fn)
    chip.className='tag mutts-function-tag'
    row.append(chip)
  }
  for(const label of labels){
    const chip=el('span',label)
    chip.className='tag'
    row.append(chip)
  }
  return row
}
