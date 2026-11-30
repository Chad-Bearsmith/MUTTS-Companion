import type { Character } from '@mutts/core/domain/character'
import type { LibraryFolder } from '../domain/library-folders'
import { sheetPackLocks } from '@mutts/core/domain/sheet'
import type { PackLock } from '@mutts/core/domain/sheet'
import { versionKey } from '@mutts/core/library/content-pack'
import { reviewPackInstallation } from '@mutts/core/library/content-pack'
import type { ContentPack, PreviewEnvironment } from '@mutts/core/library/content-pack'
import { characterStore, contentPackStore, folderStore, transact, transactStores } from './database'

export function listInstalledPacks(): Promise<ContentPack[]> {
  return transact(contentPackStore, 'readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result)
  })
}

interface InstallationResult {
  status: 'blocked' | 'already-installed' | 'installed'
  installed: ContentPack[]
}

export function installContentPack(pack: ContentPack, environment: PreviewEnvironment): Promise<InstallationResult> {
  // Read dependencies and compare the exact version inside the same serialized transaction as the write.
  return transact(contentPackStore, 'readwrite', (store, done, abort) => {
    const request = store.getAll()
    request.onsuccess = () => {
      const installed: ContentPack[] = request.result
      try {
        const { issues, alreadyInstalled } = reviewPackInstallation(pack, installed, environment)
        if (issues.length) {
          done({ status: 'blocked', installed })
        } else if (alreadyInstalled) {
          done({ status: 'already-installed', installed })
        } else {
          store.add(pack)
          done({ status: 'installed', installed: [...installed, pack] })
        }
      } catch (error) {
        abort(error instanceof Error ? error : new Error('Could not install the pack.'))
      }
    }
  })
}

export function uninstallContentPack(version: Pick<PackLock, 'packId' | 'contentVersion'>): Promise<{
  installed: ContentPack[]
  blockedBy: string[]
}> {
  const key = versionKey(version)
  return transactStores([characterStore, contentPackStore, folderStore], 'readwrite', (transaction, done) => {
    const store = transaction.objectStore(contentPackStore)
    const packs = store.getAll()
    const sheets = transaction.objectStore(characterStore).getAll()
    const folders = transaction.objectStore(folderStore).getAll()
    folders.onsuccess = () => {
      const installed = packs.result as ContentPack[]
      const remaining = installed.filter(({ manifest }) => versionKey(manifest) !== key)
      const blockedBy: string[] = []
      if (installed.length !== remaining.length) {
        const matches = (lock: Pick<PackLock, 'packId' | 'contentVersion'>) => versionKey(lock) === key
        for (const { manifest } of remaining) {
          if (manifest.dependencies.some(matches)) blockedBy.push(`Pack · ${manifest.displayName} ${manifest.contentVersion}`)
        }
        for (const { type, name } of folders.result as LibraryFolder[]) {
          if (type && matches(type)) blockedBy.push(`Folder · ${name}`)
        }
        for (const { name, sheet, selectedPacks, play } of sheets.result as Character[]) {
          const type = sheet?.sheetType
          const states = play ? [play.root, ...play.independent.map(({ state }) => state)] : []
          if ((typeof type === 'object' && matches(type)) || selectedPacks?.some(matches) ||
            (sheet && sheetPackLocks(sheet).some(matches)) ||
            states.some(({ effects }) => effects.some(({ catalog }) => catalog && matches(catalog)))) {
            blockedBy.push(`Sheet · ${name}`)
          }
        }
        if (!blockedBy.length) store.delete([version.packId, version.contentVersion])
      }
      done({ installed: blockedBy.length ? installed : remaining, blockedBy })
    }
  })
}
