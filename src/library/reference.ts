import { skillFunctions, tagCategories } from '../domain/sheet.ts'
import { hasShape, isNamed } from '../domain/sheet-validation.ts'

export const referenceCategories = ['Function', ...tagCategories] as const
export const tagContexts = ['Skill', 'Flaw', 'Reward'] as const
const functions = [...skillFunctions, 'Universal', 'Flaw'] as const

type TagCategory = typeof referenceCategories[number]
type TagContext = typeof tagContexts[number]
type TagFunction = typeof functions[number]

interface ReferenceManifest {
  id: string
  name: string
  schemaVersion: 1
  contentVersion: string
  rulesRevision: string
  dependencies: []
  source: { title: string; path: string; license: string }
  files: string[]
  support: {
    description: 'summary'
    cost: 'reference'
    validation: 'manual'
    tracker: 'manual'
    execution: 'manual'
  }
}

export interface ReferenceTag {
  id: string
  label: string
  category: TagCategory
  contexts: TagContext[]
  functions: TagFunction[]
  cost: { kind: 'fixed'; amount: number; unit: 'BP' | 'Flaw Points' } | { kind: 'inherent' }
  parameters: []
  summary: string
  section: string
}

function hasMembers(value: unknown, members: readonly string[]) {
  return Array.isArray(value) && value.length > 0 && value.every((item: unknown) =>
    typeof item === 'string' && members.includes(item),
  ) && new Set(value).size === value.length
}

function isCost(value: unknown): value is ReferenceTag['cost'] {
  return (hasShape(value, ['kind']) && value.kind === 'inherent') ||
    (hasShape(value, ['kind', 'amount', 'unit']) && value.kind === 'fixed' &&
      typeof value.amount === 'number' && Number.isSafeInteger(value.amount) &&
      (value.unit === 'BP' || value.unit === 'Flaw Points'))
}

function isManifest(value: unknown): value is ReferenceManifest {
  if (!hasShape(value, ['id', 'name', 'schemaVersion', 'contentVersion', 'rulesRevision', 'dependencies', 'source', 'files', 'support'])) return false
  const { id, name, schemaVersion, contentVersion, rulesRevision, dependencies, source, files, support } = value
  return typeof id === 'string' && /^[a-z][a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(id) && isNamed(name) &&
    schemaVersion === 1 && typeof contentVersion === 'string' && /^\d+\.\d+\.\d+$/.test(contentVersion) &&
    typeof rulesRevision === 'string' && /^sha256:[a-f0-9]{64}$/.test(rulesRevision) &&
    Array.isArray(dependencies) && dependencies.length === 0 &&
    hasShape(source, ['title', 'path', 'license']) && isNamed(source.title) && isNamed(source.path) && isNamed(source.license) &&
    Array.isArray(files) && files.length > 0 && new Set(files).size === files.length &&
    files.every((path: unknown) => typeof path === 'string' && /^tags\/[a-z-]+\.json$/.test(path)) &&
    hasShape(support, ['description', 'cost', 'validation', 'tracker', 'execution']) &&
    support.description === 'summary' && support.cost === 'reference' && support.validation === 'manual' &&
    support.tracker === 'manual' && support.execution === 'manual'
}

function isReferenceTag(value: unknown): value is ReferenceTag {
  return hasShape(value, ['id', 'label', 'category', 'contexts', 'functions', 'cost', 'parameters', 'summary', 'section']) &&
    typeof value.id === 'string' && /^[a-z][a-z0-9-]+\.[a-z][a-z0-9-]+$/.test(value.id) &&
    isNamed(value.label) && referenceCategories.some((category) => category === value.category) &&
    hasMembers(value.contexts, tagContexts) && hasMembers(value.functions, functions) &&
    isCost(value.cost) && Array.isArray(value.parameters) && value.parameters.length === 0 &&
    isNamed(value.summary) && isNamed(value.section)
}

export function loadReferencePack(manifest: unknown, files: Record<string, unknown>) {
  if (!isManifest(manifest)) throw new Error('The Tag reference pack manifest is invalid.')
  if (Object.keys(files).length !== manifest.files.length) throw new Error('The Tag reference file index is incomplete.')

  const tags: ReferenceTag[] = []
  const seen = new Set<string>()
  for (const path of manifest.files) {
    const records = files[path]
    if (!Array.isArray(records) || !records.length) throw new Error(`Missing Tag reference file: ${path}`)
    for (const record of records) {
      if (!isReferenceTag(record)) throw new Error(`Invalid Tag definition in ${path}.`)
      if (seen.has(record.id)) throw new Error(`Duplicate Tag definition: ${record.id}`)
      seen.add(record.id)
      tags.push(record)
    }
  }

  return { manifest, tags }
}

export function findTags(
  tags: readonly ReferenceTag[],
  query: string,
  category: TagCategory | '',
  context: TagContext | '',
): ReferenceTag[] {
  const terms = query.toLowerCase().replaceAll('[', ' ').replaceAll(']', ' ').trim().split(/\s+/).filter(Boolean)
  return tags.filter((tag) => {
    if (category && tag.category !== category) return false
    if (context && !tag.contexts.includes(context)) return false
    const searchable = [tag.label, tag.summary, tag.category, ...tag.contexts, ...tag.functions].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}
