import { releasePin } from '../../../data/rulebook.ts'
import { officialCharges } from '../../../data/charges.ts'
import { tagDisplayName } from '../domain/bound-name.ts'
import { skillFunctions, tagCategories } from '../domain/sheet.ts'
import type { ManualTag, SkillFunction, TagReference } from '../domain/sheet.ts'
import { containsOnly, hasShape, isNamed, isObject } from '../domain/sheet-validation.ts'

export const referenceCategories = ['Function', ...tagCategories] as const
export const tagContexts = ['Skill', 'Flaw', 'Reward'] as const
const functions = [...skillFunctions, 'Universal', 'Flaw'] as const

type TagCategory = typeof referenceCategories[number]
type TagContext = typeof tagContexts[number]
type TagFunction = typeof functions[number]

interface ReferenceManifest {
  id: string
  name: string
  schemaVersion: 1 | 2 | 3
  contentVersion: string
  rulesRevision: string
  dependencies: []
  source: { title: string; path: string; license: string; attribution?: string }
  sections?: Record<string, string>
  files: string[]
  support: {
    description: 'summary' | 'rulebook'
    cost: 'reference'
    validation: 'manual'
    tracker: 'manual'
    execution: 'manual'
  }
}

export type ReferenceParameter =
  | { name: string; kind: 'integer'; minimum: number | null; maximum: number | null; description: string }
  | { name: string; kind: 'tag'; categories: TagCategory[] }
  | { name: string; kind: 'text'; description: string }

export interface ReferenceTag {
  id: string
  label: string
  category: TagCategory
  contexts: TagContext[]
  functions: TagFunction[] | null
  cost:
    | { kind: 'fixed'; amount: number; unit: 'BP' | 'Flaw Points' }
    | { kind: 'formula'; expression: string; unit: 'BP' | 'Flaw Points' }
    | { kind: 'inherent' }
  parameters: ReferenceParameter[]
  summary?: string
  ruleText?: string
  decisionNote?: string
  section: string
}

export function canUseTagDefinition(tag: ReferenceTag, categories: readonly TagCategory[], kind?: SkillFunction) {
  return tag.category !== 'Function' && categories.includes(tag.category) && (kind
    ? (tag.contexts.includes('Skill') || tag.contexts.includes('Reward')) && (!tag.functions || tag.functions.includes(kind))
    : tag.contexts.includes('Flaw'))
}

function hasMembers(value: unknown, members: readonly string[]) {
  return Array.isArray(value) && value.length > 0 && value.every((item: unknown) =>
    typeof item === 'string' && members.includes(item),
  ) && new Set(value).size === value.length
}

function isCost(value: unknown, version: ReferenceManifest['schemaVersion']): value is ReferenceTag['cost'] {
  if (hasShape(value, ['kind']) && value.kind === 'inherent') return true
  if (hasShape(value, ['kind', 'amount', 'unit']) && value.kind === 'fixed') {
    return typeof value.amount === 'number' && Number.isSafeInteger(value.amount) &&
      (value.unit === 'BP' || value.unit === 'Flaw Points')
  }
  return version > 1 && hasShape(value, ['kind', 'expression', 'unit']) && value.kind === 'formula' &&
    isNamed(value.expression) && (value.unit === 'BP' || value.unit === 'Flaw Points')
}

function isParameter(value: unknown, version: ReferenceManifest['schemaVersion']): value is ReferenceParameter {
  if (hasShape(value, ['name', 'kind', 'categories']) && value.kind === 'tag') {
    return isNamed(value.name) && hasMembers(value.categories, referenceCategories)
  }
  if (version >= 3 && hasShape(value, ['name', 'kind', 'description']) && value.kind === 'text') {
    return isNamed(value.name) && isNamed(value.description)
  }
  if (!hasShape(value, ['name', 'kind', 'minimum', 'maximum', 'description']) ||
      value.kind !== 'integer' || !isNamed(value.name) || !isNamed(value.description)) return false
  if (version >= 3 && value.minimum === null && value.maximum === null) return true
  return typeof value.minimum === 'number' && typeof value.maximum === 'number' &&
    Number.isSafeInteger(value.minimum) && Number.isSafeInteger(value.maximum) && value.minimum <= value.maximum
}

function isManifest(value: unknown): value is ReferenceManifest {
  if (!isObject(value)) return false
  const { id, name, schemaVersion, contentVersion, rulesRevision, dependencies, source, files, support, sections } = value
  const fields = ['id', 'name', 'schemaVersion', 'contentVersion', 'rulesRevision', 'dependencies', 'source', 'files', 'support']
  if (!hasShape(value, schemaVersion === 3 ? [...fields, 'sections'] : fields)) return false
  if (schemaVersion === 3 && (!isObject(sections) || !Object.values(sections).every(isNamed))) return false
  return typeof id === 'string' && /^[a-z][a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(id) && isNamed(name) &&
    (schemaVersion === 1 || schemaVersion === 2 || schemaVersion === 3) && typeof contentVersion === 'string' && /^\d+\.\d+\.\d+$/.test(contentVersion) &&
    typeof rulesRevision === 'string' && /^sha256:[a-f0-9]{64}$/.test(rulesRevision) &&
    Array.isArray(dependencies) && dependencies.length === 0 &&
    hasShape(source, schemaVersion === 3 ? ['title', 'path', 'license', 'attribution'] : ['title', 'path', 'license']) && isNamed(source.title) && isNamed(source.path) && isNamed(source.license) && (schemaVersion !== 3 || isNamed(source.attribution)) &&
    Array.isArray(files) && files.length > 0 && new Set(files).size === files.length &&
    files.every((path: unknown) => typeof path === 'string' && /^tags\/[a-z-]+\.json$/.test(path)) &&
    hasShape(support, ['description', 'cost', 'validation', 'tracker', 'execution']) &&
    support.description === (schemaVersion === 3 ? 'rulebook' : 'summary') && support.cost === 'reference' && support.validation === 'manual' &&
    support.tracker === 'manual' && support.execution === 'manual'
}

export function isReferenceTag(value: unknown, version: ReferenceManifest['schemaVersion']): value is ReferenceTag {
  if (!isObject(value)) return false
  const fields = ['id', 'label', 'category', 'contexts', 'functions', 'cost', 'parameters', 'section']
  const hasText = version >= 3
    ? containsOnly(value, [...fields, 'ruleText', 'decisionNote']) && isNamed(value.ruleText) &&
      (value.decisionNote === undefined || isNamed(value.decisionNote))
    : hasShape(value, [...fields, 'summary']) && isNamed(value.summary)
  return hasText &&
    typeof value.id === 'string' && /^[a-z][a-z0-9-]+\.[a-z][a-z0-9-]+$/.test(value.id) &&
    isNamed(value.label) && referenceCategories.some((category) => category === value.category) &&
    hasMembers(value.contexts, tagContexts) && ((version > 1 && value.functions === null) || hasMembers(value.functions, functions)) &&
    isCost(value.cost, version) && Array.isArray(value.parameters) &&
    (version > 1 || value.parameters.length === 0) && value.parameters.every((parameter) => isParameter(parameter, version)) &&
    new Set(value.parameters.map(({ name }) => name)).size === value.parameters.length && isNamed(value.section)
}

export function loadReferencePack(manifest: unknown, files: Record<string, unknown>) {
  if (!isManifest(manifest)) throw new Error('The Tag reference pack manifest is invalid.')
  if (Object.keys(files).length !== manifest.files.length) throw new Error('The Tag reference file index is incomplete.')

  const tags: ReferenceTag[] = []
  const seen = new Set<string>()
  for (const path of manifest.files) {
    const records = files[path]
    if (!Array.isArray(records)) throw new Error(`Missing Tag reference file: ${path}`)
    for (const record of records) {
      if (!isReferenceTag(record, manifest.schemaVersion)) throw new Error(`Invalid Tag definition in ${path}.`)
      if (seen.has(record.id)) throw new Error(`Duplicate Tag definition: ${record.id}`)
      seen.add(record.id)
      tags.push(record)
    }
  }

  return { manifest, tags }
}

export type ReferencePack = ReturnType<typeof loadReferencePack>

export function isPublishedCore(pack: ReferencePack) {
  const { id, contentVersion, rulesRevision } = pack.manifest
  const current = releasePin ?? officialCharges.manifest
  return id === officialCharges.manifest.id && contentVersion === current.contentVersion && rulesRevision === current.rulesRevision
}

export function findLinkedTag(pack: ReferencePack, tag: ManualTag) {
  const { reference } = tag
  const { id, contentVersion, rulesRevision } = pack.manifest
  if (!reference || reference.packId !== id) return
  const current = pack.tags.find(definition => definition.id === reference.definitionId && definition.category === tag.category)
  if (reference.contentVersion === contentVersion && reference.rulesRevision === rulesRevision) return current
  if (!current || !isPublishedCore(pack)) return
  const charges = officialCharges.history.get(reference.contentVersion + '/' + reference.rulesRevision)
  if (!charges) return
  if (current.id !== 'restriction.charges') return current
  return isReferenceTag(charges, 3) ? charges : undefined
}

export function tagVariableValue(tag: ManualTag, name: string) {
  if (name === 'X' && tag.nestedTag) return tagDisplayName(tag.nestedTag)
  const matches = tag.variables.filter((variable) => variable.name === name)
  return matches.length === 1 ? matches[0].value.trim() : ''
}

export function hasTagBinding(value: string, parameter: ReferenceParameter) {
  if (parameter.kind !== 'integer') return value !== ''
  if (!/^[+-]?\d+$/.test(value)) return false
  const number = Number(value)
  // Skill Tags → Tag Variables. Explicit bounds take precedence over the N default.
  const minimum = parameter.minimum ?? (parameter.name === 'N' ? 1 : null)
  return Number.isSafeInteger(number) && (minimum === null || number >= minimum) &&
    (parameter.maximum === null || number <= parameter.maximum)
}

export function referenceSearchTerms(query: string) {
  return query.toLowerCase().replaceAll('[', ' ').replaceAll(']', ' ').trim().split(/\s+/).filter(Boolean)
}

export function rankedMatches<T extends { label: string }>(entries: T[], query: string) {
  const term = referenceSearchTerms(query).join(' ')
  const rank = (entry: T) => {
    const label = entry.label.toLowerCase()
    return label === term ? 0 : label.startsWith(term) ? 1 : label.includes(term) ? 2 : 3
  }
  const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
  return [...entries].sort((a, b) => rank(a) - rank(b) || names.compare(a.label, b.label))
}

export function findTags<T extends ReferenceTag>(
  tags: readonly T[],
  query: string,
  category: TagCategory | '',
  context: TagContext | '',
): T[] {
  const terms = referenceSearchTerms(query)
  return tags.filter((tag) => {
    if (category && tag.category !== category) return false
    if (context && !tag.contexts.includes(context)) return false
    const searchable = [tag.label, tag.ruleText ?? tag.summary, tag.category, ...tag.contexts, ...(tag.functions ?? [])].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}

export function referenceCost(tag: ReferenceTag): string {
  const { cost } = tag
  if (cost.kind === 'inherent') return 'Inherent'
  const value = cost.kind === 'fixed' ? String(cost.amount).replace(/^-/, '−') : cost.expression
  const unit = tag.contexts.includes('Skill') && tag.contexts.includes('Flaw') ? 'BP or Flaw Points' : cost.unit
  return `${value} ${unit}`
}

export function tagSnapshot(tag: ReferenceTag, attribution: string): TagReference['snapshot'] {
  return {
    label: tag.label,
    description: tag.ruleText ?? tag.summary ?? '',
    section: tag.section,
    printedCost: referenceCost(tag),
    attribution,
  }
}
