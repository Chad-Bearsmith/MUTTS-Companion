import { reviewPackInstallation } from '../library/content-pack'
import type { ContentPack, PreviewEnvironment } from '../library/content-pack'
import { contentPackStore, transact } from './database'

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
