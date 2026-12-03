import { referenceCategories } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { coreReference } from '../library/core'

export interface LinkSource {
  origin: string
  chapter: string
  section: string
}

const definitionIds = new Set(coreReference.tags.map(tag => tag.id))
const labels = new Map<string, ReferenceTag[]>()
for (const tag of coreReference.tags) {
  const matches = labels.get(tag.label)
  if (matches) matches.push(tag)
  else labels.set(tag.label, [tag])
}

function catalog(path: string, source: LinkSource, filters: Record<string, string> = {}) {
  return path + '?' + new URLSearchParams({ ...filters, reader: source.origin })
}

function tagCategory(title: string) {
  return referenceCategories.find(category => title === category + ' Tags')
}

function chapterContext(chapter: string) {
  if (chapter === 'wealth-rewards') return 'Reward'
  if (['flaw-rules', 'flaw-tags', 'example-flaws'].includes(chapter)) return 'Flaw'
  if (['skill-rules', 'skill-tags', 'example-skills'].includes(chapter)) return 'Skill'
}

export function headingCatalog(title: string, level: number, source: LinkSource) {
  if (source.chapter === 'banes-boons') {
    if (level === 1) return catalog('#/system/conditions', source)
    if (title === 'Banes' || title === 'Boons') return catalog('#/system/conditions', source, { kind: title === 'Banes' ? 'Bane' : 'Boon' })
  }
  if (level !== 2 || !['skill-tags', 'flaw-tags', 'wealth-rewards'].includes(source.chapter)) return
  const category = tagCategory(title)
  const context = chapterContext(source.chapter)
  if (category && context) return catalog('#/system', source, { category, context })
}

export function tagCatalog(label: string, source: LinkSource, paragraph: string, definitionId?: string) {
  if (definitionId && definitionIds.has(definitionId)) return catalog('#/system', source, { entry: definitionId })
  const matches = labels.get(label)
  if (!matches?.length) return
  if (matches.length === 1) return catalog('#/system', source, { entry: matches[0].id })

  const context = paragraph.includes('[Flaw]') ? 'Flaw' : chapterContext(source.chapter)
  const category = tagCategory(source.section)
  const contextual = matches.filter(tag => !context || tag.contexts.some(c => c === context))
  let possible = contextual.length ? contextual : matches
  const inCategory = possible.filter(tag => tag.category === category)
  if (inCategory.length) possible = inCategory

  // A concrete reward Skill identifies the applicable variant even outside the category list.
  if (possible.length > 1 && context === 'Reward') {
    const kind = paragraph.match(/\[(Independent|Action|Reaction|Passive|Expertise)\]/)?.[1]
    if (kind) {
      const specialized = possible.filter(tag => tag.functions?.some(f => f === kind))
      const applicable = specialized.length ? specialized : possible.filter(tag => !tag.functions)
      if (applicable.length) possible = applicable
    }
  }
  if (possible.length === 1) return catalog('#/system', source, { entry: possible[0].id })

  // No evidence distinguishes these entries. Offer the exact-name matches with their contexts.
  return catalog('#/system', source, { label,
    ...(context && contextual.length ? { context } : {}),
    ...(category && inCategory.length ? { category } : {}),
  })
}
