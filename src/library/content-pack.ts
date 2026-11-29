import type { PackLock } from '../domain/sheet.ts'
import { hasPackIdentity, hasShape, isNamed, isObject, isPackLock } from '../domain/sheet-validation.ts'
import { isConditionDefinition } from './condition-reference.ts'
import { isReferenceTag } from './reference.ts'

const format = 'mutts-content-pack'
const schemaVersion = 1
const maxBytes = 5 * 1024 * 1024
type Dependency = Pick<PackLock, 'packId' | 'contentVersion'>

interface PreviewEnvironment {
  rulesRevision: string
  availablePacks: readonly PackLock[]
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

export function inspectContentPack(text: string, environment: PreviewEnvironment) {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new ContentPackError('This file does not contain valid JSON.')
  }
  if (!isObject(value) || value.format !== format) {
    throw new ContentPackError('Choose a MUTTS content pack JSON file.')
  }
  if (value.schemaVersion !== schemaVersion) throw new ContentPackError('This pack uses an unsupported schema version.')
  if (!hasShape(value, ['format', 'schemaVersion', 'manifest', 'tags', 'conditions'])) {
    throw new ContentPackError('The pack contains missing or unsupported fields.')
  }
  const manifest = readManifest(value.manifest)
  // Portable schema 1 uses the existing reference-only Tag definition shape.
  const tags = readDefinitions(value.tags, 'Tag', (entry) => isReferenceTag(entry, 3))
  const conditions = readDefinitions(value.conditions, 'Condition', isConditionDefinition)
  if (!tags.length && !conditions.length) throw new ContentPackError('Add at least one Tag or condition to the pack.')

  const issues: string[] = []
  if (manifest.packId.startsWith('mutts.')) issues.push('The mutts namespace is reserved for bundled packs.')
  if (manifest.rulesRevision !== environment.rulesRevision) {
    issues.push('This pack targets a different rules revision from the bundled reference.')
  }
  for (const dependency of manifest.dependencies) {
    if (dependency.packId === manifest.packId) {
      issues.push('A pack cannot depend on itself.')
      continue
    }
    // The preview can resolve only the bundled packs available in this build.
    const bundled = environment.availablePacks.find(({ packId, contentVersion }) =>
      packId === dependency.packId && contentVersion === dependency.contentVersion,
    )
    const name = `${dependency.packId} ${dependency.contentVersion}`
    if (!bundled) issues.push(`Dependency unavailable: ${name}.`)
    else if (bundled.rulesRevision !== manifest.rulesRevision) issues.push(`Dependency uses a different rules revision: ${name}.`)
  }
  return { pack: { format, schemaVersion, manifest, tags, conditions }, issues }
}

export async function readContentPack(file: Blob, environment: PreviewEnvironment) {
  if (file.size > maxBytes) throw new ContentPackError('Choose a content pack file of 5 MiB or less.')
  const bytes = await file.arrayBuffer()
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ContentPackError('This pack file must use UTF-8 text.')
  }
  return inspectContentPack(text, environment)
}
