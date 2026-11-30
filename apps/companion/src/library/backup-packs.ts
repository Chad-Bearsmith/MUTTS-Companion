import { playPackLocks } from '@mutts/core/domain/play'
import type { LibraryFolder } from '../domain/library-folders.ts'
import type { Character } from '@mutts/core/domain/character'
import { emptySheet, packLockKey, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { PackLock } from '@mutts/core/domain/sheet'
import { reviewCharacterPacks } from '@mutts/core/library/character-packs'
import { resolvePackDependencies, sameReferenceData, versionKey } from '@mutts/core/library/content-pack'
import type { ContentPack, PreviewEnvironment } from '@mutts/core/library/content-pack'

type CharacterPacks = Pick<Character, 'selectedPacks' | 'sheet' | 'play'>

function backupRoots(characters: readonly CharacterPacks[], folders: readonly LibraryFolder[]) {
  return [...characters, ...folders.flatMap(({ type }) => type ? [{ sheet: { ...emptySheet(), sheetType: type } }] : [])]
}

function linkedPacks(character: CharacterPacks): PackLock[] {
  return character.sheet ? sheetPackLocks(character.sheet) : []
}

function resolveBackupRoots(
  characters: readonly CharacterPacks[], available: readonly ContentPack[], bundled: PreviewEnvironment,
) {
  const local = new Map(available.map((pack) => [packLockKey(pack.manifest), pack]))
  const environment = {
    ...bundled,
    availablePacks: [...available.map(({ manifest }) => manifest), ...bundled.availablePacks],
  }
  const roots = new Map(characters
    .flatMap((character) => {
      const type = character.sheet?.sheetType
      return [...(character.selectedPacks ?? []), ...playPackLocks(character.play), ...linkedPacks(character), ...(typeof type === 'object' ? [type] : [])]
    })
    .filter(({ packId }) => !packId.startsWith('mutts.'))
    .map((lock) => [packLockKey(lock), lock]))

  return [...roots].map(([key, root]) => {
    const pack = local.get(key)
    if (!pack) return { root, packs: [], issues: [`Pack version unavailable: ${versionKey(root)}.`] }
    const { resolved, issues } = resolvePackDependencies([root], environment)
    const packs = new Map([[key, pack]])
    for (const dependency of resolved) {
      const dependencyKey = packLockKey(dependency)
      const match = local.get(dependencyKey)
      if (match) packs.set(dependencyKey, match)
    }
    return { root, packs: [...packs.values()], issues }
  })
}

export function collectBackupPacks(
  characters: readonly CharacterPacks[], installed: readonly ContentPack[], bundled: PreviewEnvironment,
  folders: readonly LibraryFolder[] = [],
) {
  const packs = new Map<string, ContentPack>()
  const unavailable: string[] = []
  for (const { root, packs: closure, issues } of resolveBackupRoots(backupRoots(characters, folders), installed, bundled)) {
    if (issues.length) {
      unavailable.push(versionKey(root))
      continue
    }
    for (const pack of closure) packs.set(packLockKey(pack.manifest), pack)
  }
  return { contentPacks: [...packs.values()], unavailable }
}

export function planBackupPackRestore(
  characters: readonly CharacterPacks[], embedded: readonly ContentPack[],
  installed: readonly ContentPack[], bundled: PreviewEnvironment, folders: readonly LibraryFolder[] = [],
) {
  const roots = backupRoots(characters, folders)
  const originals = new Map(installed.map((pack) => [versionKey(pack.manifest), pack]))
  const incoming = new Map(embedded.map((pack) => [packLockKey(pack.manifest), pack]))
  const combined = [...installed, ...embedded]
  const needed = new Set<string>()
  const issues = new Set<string>()
  const unavailable: string[] = []
  const packsToInstall: ContentPack[] = []

  for (const { root, packs, issues: dependencyIssues } of resolveBackupRoots(roots, combined, bundled)) {
    const includesEmbedded = packs.some(({ manifest }) => incoming.has(packLockKey(manifest)))
    for (const { manifest } of packs) needed.add(packLockKey(manifest))
    if (includesEmbedded) {
      for (const issue of dependencyIssues) issues.add(issue)
    } else if (dependencyIssues.length) {
      unavailable.push(versionKey(root))
    }
  }

  for (const pack of embedded) {
    const { manifest } = pack
    const key = versionKey(manifest)
    const saved = originals.get(key)
    if (!needed.has(packLockKey(manifest))) {
      issues.add(`Embedded pack ${key} is outside the restored characters’ pack dependencies.`)
    }
    if (saved) {
      if (!sameReferenceData(saved, pack)) issues.add(`Different content is already installed for ${key}.`)
    } else {
      packsToInstall.push(pack)
    }
  }

  for (const { sheet } of roots) {
    const type = sheet?.sheetType
    if (typeof type !== 'object') continue
    const pack = combined.find(({ manifest }) => packLockKey(manifest) === packLockKey(type))
    if (pack && !sameReferenceData(pack.sheetTypes?.find(({ id }) => id === type.definition.id), type.definition)) {
      issues.add(`Sheet type ${type.definition.name} does not match its pinned pack ${versionKey(type)}.`)
    }
  }

  if (embedded.length) {
    for (const character of characters) {
      const { selectedPacks = [] } = character
      const linked = linkedPacks(character)
      const prior = new Set(reviewCharacterPacks(selectedPacks, linked, installed, bundled).issues)
      for (const issue of reviewCharacterPacks(selectedPacks, linked, combined, bundled).issues) {
        if (!prior.has(issue)) issues.add(issue)
      }
    }
  }
  return { issues: [...issues], unavailable, packsToInstall }
}
