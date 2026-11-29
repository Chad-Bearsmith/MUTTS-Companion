import { packLockKey } from '../domain/sheet.ts'
import type { PackLock } from '../domain/sheet.ts'
import { resolvePackDependencies } from './content-pack.ts'
import type { ContentPack, PreviewEnvironment } from './content-pack.ts'

export class CharacterPackError extends Error {}

export function reviewCharacterPacks(
  selected: readonly PackLock[],
  linked: readonly PackLock[],
  installed: readonly ContentPack[],
  bundled: PreviewEnvironment,
) {
  const local = new Map(installed.map((pack) => [packLockKey(pack.manifest), pack]))
  const environment = {
    ...bundled,
    availablePacks: [...installed.map(({ manifest }) => manifest), ...bundled.availablePacks],
  }
  const roots = new Map([...selected, ...linked.filter(({ packId }) => !packId.startsWith('mutts.'))]
    .map((lock) => [packLockKey(lock), lock]))
  const issues = new Set<string>()
  const exact = new Map<string, PackLock>()
  for (const [key, lock] of roots) {
    const existing = exact.get(lock.packId)
    if (existing && packLockKey(existing) !== key) {
      issues.add(`This character uses versions ${existing.contentVersion} and ${lock.contentVersion} of ${lock.packId}. Review its linked Tags and pack selections.`)
    }
    exact.set(lock.packId, lock)
    if (!local.has(key)) issues.add(`Pack version unavailable: ${lock.packId} ${lock.contentVersion}.`)
  }
  // Include linked Tags so hiding a pack in the picker cannot bypass its dependency pins.
  const combined = resolvePackDependencies([...roots].filter(([key]) => local.has(key)).map(([, lock]) => lock), environment)
  for (const issue of combined.issues) issues.add(issue)
  for (const resolved of combined.resolved) {
    const pinned = exact.get(resolved.packId)
    if (pinned && packLockKey(pinned) !== packLockKey(resolved)) {
      issues.add(`Dependencies require a different version of ${resolved.packId} than the character uses.`)
    }
  }

  const pickerPacks = new Map<string, ContentPack>()
  for (const lock of selected) {
    if (!local.has(packLockKey(lock))) continue
    const closure = resolvePackDependencies([lock], environment)
    if (closure.issues.length) continue
    for (const dependency of closure.resolved) {
      const key = packLockKey(dependency)
      const pack = local.get(key)
      if (pack) pickerPacks.set(key, pack)
    }
  }
  return { issues: [...issues], pickerPacks: [...pickerPacks.values()], resolvedPacks: combined.resolved }
}
