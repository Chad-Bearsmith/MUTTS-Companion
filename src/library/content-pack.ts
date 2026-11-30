import type { SheetTypeDefinition } from '../domain/sheet-type.ts'
import type { PackLock } from '../domain/sheet.ts'
import { hasPackIdentity, hasShape, isNamed, isObject, isPackLock, isSheetTypeDefinition } from '../domain/sheet-validation.ts'
import type { ConditionDefinition } from './condition-reference.ts'
import { isConditionDefinition } from './condition-reference.ts'
import { isReferenceTag } from './reference.ts'

const format = 'mutts-content-pack'
const maxBytes = 5 * 1024 * 1024
type Dependency = Pick<PackLock, 'packId' | 'contentVersion'>

export interface AvailablePack extends PackLock {
  dependencies?: readonly Dependency[]
}

export interface PreviewEnvironment {
  rulesRevision: string
  availablePacks: readonly AvailablePack[]
}

export class ContentPackError extends Error {}

function isDependency(value: unknown): value is Dependency {
  return hasShape(value, ['packId', 'contentVersion']) && hasPackIdentity(value)
}

function readManifest(value: unknown) {
  if (!hasShape(value, ['packId', 'displayName', 'kind', 'contentVersion', 'rulesRevision', 'source', 'dependencies'])) {
    throw new ContentPackError('The pack manifest contains missing or unsupported fields.')
  }
  const { packId, displayName, kind, contentVersion, rulesRevision, source, dependencies } = value
  const identity = { packId, contentVersion, rulesRevision }
  if (!isPackLock(identity) || !isNamed(displayName) || (kind !== 'custom' && kind !== 'campaign')) {
    throw new ContentPackError('Check the pack ID, display name, kind, version, and rules revision.')
  }
  if (!hasShape(source, ['title', 'attribution', 'license']) ||
      !isNamed(source.title) || !isNamed(source.attribution) || !isNamed(source.license)) {
    throw new ContentPackError('Provide the source title, attribution, and license as text.')
  }
  if (!Array.isArray(dependencies) || !dependencies.every(isDependency)) {
    throw new ContentPackError('Dependencies must list pack IDs and exact content versions.')
  }
  if (new Set(dependencies.map((dependency) => dependency.packId)).size !== dependencies.length) {
    throw new ContentPackError('List each dependency pack ID once.')
  }
  return {
    ...identity, displayName, kind, dependencies,
    source: { title: source.title, attribution: source.attribution, license: source.license },
  }
}

function readDefinitions<T extends { id: string }>(
  value: unknown, name: string, validate: (entry: unknown) => entry is T,
): T[] {
  if (!Array.isArray(value)) throw new ContentPackError(`Provide ${name} as an array.`)
  const seen = new Set<string>()
  return value.map((entry: unknown, index) => {
    if (!validate(entry)) throw new ContentPackError(`${name} entry ${index + 1} has invalid or unsupported fields.`)
    if (seen.has(entry.id)) throw new ContentPackError(`Duplicate definition ID: ${entry.id}.`)
    seen.add(entry.id)
    return entry
  })
}

function decodeContentPack(text: string) {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new ContentPackError('This file does not contain valid JSON.')
  }
  return validateContentPack(value)
}

export function validateContentPack(value: unknown) {
  if (!isObject(value) || value.format !== format) {
    throw new ContentPackError('Choose a MUTTS content pack JSON file.')
  }
  const { schemaVersion } = value
  if (schemaVersion !== 1 && schemaVersion !== 2 && schemaVersion !== 3 && schemaVersion !== 4 && schemaVersion !== 5 && schemaVersion !== 6 && schemaVersion !== 7) throw new ContentPackError('This pack uses an unsupported schema version.')
  const fields = ['format', 'schemaVersion', 'manifest', 'tags', 'conditions']
  if (schemaVersion >= 2) fields.push('sheetTypes')
  if (!hasShape(value, fields)) {
    throw new ContentPackError('The pack contains missing or unsupported fields.')
  }
  const manifest = readManifest(value.manifest)
  // Portable schema 1 uses the existing reference-only Tag definition shape.
  const tags = readDefinitions(value.tags, 'Tag', (entry) => isReferenceTag(entry, 3))
  const conditions = readDefinitions(value.conditions, 'Condition', (entry): entry is ConditionDefinition => isConditionDefinition(entry, schemaVersion >= 7))
  const sheetTypes = schemaVersion >= 2 ? readDefinitions(value.sheetTypes, 'Sheet type',
    (entry): entry is SheetTypeDefinition => isSheetTypeDefinition(entry, schemaVersion >= 3, schemaVersion >= 4, schemaVersion >= 5, schemaVersion >= 6, schemaVersion >= 7)) : undefined
  if (!tags.length && !conditions.length && !sheetTypes?.length) throw new ContentPackError('Add at least one Tag, condition, or sheet type to the pack.')
  return { format, schemaVersion, manifest, tags, conditions, ...(sheetTypes && { sheetTypes }) }
}

export type ContentPack = ReturnType<typeof validateContentPack>

export function versionKey({ packId, contentVersion }: Dependency) {
  return `${packId}@${contentVersion}`
}

function compatibilityIssues({ manifest }: ContentPack, environment: PreviewEnvironment) {
  const issues = new Set<string>()
  if (manifest.packId.startsWith('mutts.')) issues.add('The mutts namespace is reserved for bundled packs.')
  if (manifest.rulesRevision !== environment.rulesRevision) {
    issues.add('This pack targets a different rules revision from the bundled reference.')
  }
  return [...issues, ...resolvePackDependencies(manifest.dependencies, {
    ...environment, rulesRevision: manifest.rulesRevision,
  }, manifest.packId).issues]
}

export function resolvePackDependencies(dependencies: readonly Dependency[], environment: PreviewEnvironment, ownerId?: string) {
  const issues = new Set<string>()
  const available = new Map(environment.availablePacks.map((pack) => [versionKey(pack), pack]))
  const versions = new Map<string, string>()
  const visiting = new Set<string>()
  const checked = new Set<string>()
  const resolved: AvailablePack[] = []
  const pending = [...dependencies].reverse().map((dependency) => ({ dependency, leaving: false }))

  while (pending.length) {
    const { dependency, leaving } = pending.pop()!
    const { packId, contentVersion } = dependency
    const key = versionKey(dependency)
    const name = `${packId} ${contentVersion}`
    if (leaving) {
      visiting.delete(key)
      checked.add(key)
      continue
    }
    if (packId === ownerId) {
      issues.add('A pack cannot depend on itself.')
      continue
    }
    const selectedVersion = versions.get(packId)
    if (selectedVersion !== undefined && selectedVersion !== contentVersion) {
      issues.add(`Dependencies require competing versions of ${packId}: ${selectedVersion} and ${contentVersion}.`)
      continue
    }
    versions.set(packId, contentVersion)
    if (checked.has(key)) continue
    if (visiting.has(key)) {
      issues.add(`A dependency cycle includes ${name}.`)
      continue
    }
    const pack = available.get(key)
    if (!pack) issues.add(`Dependency unavailable: ${name}.`)
    else if (pack.rulesRevision !== environment.rulesRevision) issues.add(`Dependency uses a different rules revision: ${name}.`)
    else {
      resolved.push(pack)
      visiting.add(key)
      pending.push({ dependency, leaving: true })
      for (const child of [...(pack.dependencies ?? [])].reverse()) pending.push({ dependency: child, leaving: false })
    }
  }
  return { resolved, issues: [...issues] }
}

export function inspectContentPack(text: string, environment: PreviewEnvironment) {
  const pack = decodeContentPack(text)
  return { pack, issues: compatibilityIssues(pack, environment) }
}

function normalizedPayload(payload: unknown) {
  return JSON.stringify(payload, (_key, value: unknown) => isObject(value)
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]))
    : value)
}

export function sameReferenceData(first: unknown, second: unknown) {
  return normalizedPayload(first) === normalizedPayload(second)
}

export function reviewPackInstallation(pack: ContentPack, installed: readonly ContentPack[], environment: PreviewEnvironment) {
  const existing = installed.find(({ manifest }) => versionKey(manifest) === versionKey(pack.manifest))
  const alreadyInstalled = existing !== undefined && sameReferenceData(existing, pack)
  const issues = compatibilityIssues(pack, {
    ...environment,
    availablePacks: [...installed.map(({ manifest }) => manifest), ...environment.availablePacks],
  })
  if (existing && !alreadyInstalled) {
    issues.push('Different content is already installed under this pack ID and version. Use a new version for the changed pack.')
  }
  return { issues, alreadyInstalled }
}

export async function readContentPack(file: Blob) {
  if (file.size > maxBytes) throw new ContentPackError('Choose a content pack file of 5 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ContentPackError('This pack file must use UTF-8 text.')
  }
  return decodeContentPack(text)
}
