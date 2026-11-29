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
  schemaVersion: 1 | 2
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

type ReferenceParameter =
  | { name: string; kind: 'integer'; minimum: number; maximum: number; description: string }
  | { name: string; kind: 'tag'; categories: TagCategory[] }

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
  summary: string
  section: string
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
  return version === 2 && hasShape(value, ['kind', 'expression', 'unit']) && value.kind === 'formula' &&
    isNamed(value.expression) && (value.unit === 'BP' || value.unit === 'Flaw Points')
}

function isParameter(value: unknown): value is ReferenceParameter {
  if (hasShape(value, ['name', 'kind', 'categories']) && value.kind === 'tag') {
    return isNamed(value.name) && hasMembers(value.categories, referenceCategories)
  }
  return hasShape(value, ['name', 'kind', 'minimum', 'maximum', 'description']) && value.kind === 'integer' &&
    isNamed(value.name) && typeof value.minimum === 'number' && typeof value.maximum === 'number' &&
    Number.isSafeInteger(value.minimum) && Number.isSafeInteger(value.maximum) &&
    value.minimum <= value.maximum && isNamed(value.description)
}

function isManifest(value: unknown): value is ReferenceManifest {
  if (!hasShape(value, ['id', 'name', 'schemaVersion', 'contentVersion', 'rulesRevision', 'dependencies', 'source', 'files', 'support'])) return false
  const { id, name, schemaVersion, contentVersion, rulesRevision, dependencies, source, files, support } = value
  return typeof id === 'string' && /^[a-z][a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(id) && isNamed(name) &&
    (schemaVersion === 1 || schemaVersion === 2) && typeof contentVersion === 'string' && /^\d+\.\d+\.\d+$/.test(contentVersion) &&
    typeof rulesRevision === 'string' && /^sha256:[a-f0-9]{64}$/.test(rulesRevision) &&
    Array.isArray(dependencies) && dependencies.length === 0 &&
    hasShape(source, ['title', 'path', 'license']) && isNamed(source.title) && isNamed(source.path) && isNamed(source.license) &&
    Array.isArray(files) && files.length > 0 && new Set(files).size === files.length &&
    files.every((path: unknown) => typeof path === 'string' && /^tags\/[a-z-]+\.json$/.test(path)) &&
    hasShape(support, ['description', 'cost', 'validation', 'tracker', 'execution']) &&
    support.description === 'summary' && support.cost === 'reference' && support.validation === 'manual' &&
    support.tracker === 'manual' && support.execution === 'manual'
}

function isReferenceTag(value: unknown, version: ReferenceManifest['schemaVersion']): value is ReferenceTag {
  return hasShape(value, ['id', 'label', 'category', 'contexts', 'functions', 'cost', 'parameters', 'summary', 'section']) &&
    typeof value.id === 'string' && /^[a-z][a-z0-9-]+\.[a-z][a-z0-9-]+$/.test(value.id) &&
    isNamed(value.label) && referenceCategories.some((category) => category === value.category) &&
    hasMembers(value.contexts, tagContexts) && ((version === 2 && value.functions === null) || hasMembers(value.functions, functions)) &&
    isCost(value.cost, version) && Array.isArray(value.parameters) &&
    (version === 2 || value.parameters.length === 0) && value.parameters.every(isParameter) &&
    new Set(value.parameters.map(({ name }) => name)).size === value.parameters.length &&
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
      if (!isReferenceTag(record, manifest.schemaVersion)) throw new Error(`Invalid Tag definition in ${path}.`)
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
    const searchable = [tag.label, tag.summary, tag.category, ...tag.contexts, ...(tag.functions ?? [])].join(' ').toLowerCase()
    return terms.every((term) => searchable.includes(term))
  })
}
