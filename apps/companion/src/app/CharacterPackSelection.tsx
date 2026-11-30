import { packLockKey } from '@mutts/core/domain/sheet'
import type { CharacterSheet, PackLock } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { bundledPackEnvironment } from '../library/core'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { PackMigrationPreview } from './PackMigrationPreview'
import type { MigrationAction } from './PackMigrationPreview'

export function CharacterPackSelection({ selected, installed, issues, loadFailed, onChange, sheet, play, migration, title = 'Content Packs' }: {
  title?: string
  selected: PackLock[]
  installed: ContentPack[] | null
  issues: string[]
  loadFailed: boolean
  onChange: (selected: PackLock[]) => void
  sheet: CharacterSheet
  play?: PlayState
  migration: MigrationAction
}) {
  const packIds = new Set([...(installed?.map(({ manifest }) => manifest.packId) ?? []), ...selected.map(({ packId }) => packId)])
  return (
    <details className="sheet-item">
      <summary>{title}{selected.length > 0 ? ` · ${selected.length} selected` : ''}{issues.length > 0 ? ' · Review Needed' : ''}</summary>
      <div className="sheet-fields">
        <p>Choose versions for Add Tag. Existing Tags keep their exact links.</p>
        {loadFailed ? <p role="alert">Could not load installed packs. Reopen Build to retry.</p> :
          installed === null ? <p role="status">Opening installed packs…</p> :
            packIds.size === 0 && <p className="sheet-note">Install a pack in <a href="#/system/packs">System → Content Packs</a> to use it here.</p>}
        {[...packIds].map((packId) => {
          const versions = installed?.filter(({ manifest }) => manifest.packId === packId).map(({ manifest }) => manifest) ?? []
          const picked = selected.find((lock) => lock.packId === packId)
          const value = picked ? packLockKey(picked) : ''
          const unavailable = picked && !versions.some((manifest) => packLockKey(manifest) === value)
          return (
            <label key={packId}>{versions[0] ? `${versions[0].displayName} · ${packId}` : packId}
              <select disabled={installed === null} value={value} onChange={(event) => {
                const next = versions.find((manifest) => packLockKey(manifest) === event.target.value)
                const other = selected.filter((lock) => lock.packId !== packId)
                if (next) {
                  const { packId, contentVersion, rulesRevision } = next
                  onChange([...other, { packId, contentVersion, rulesRevision }])
                } else {
                  onChange(other)
                }
              }}>
                <option value="">No explicit selection</option>
                {unavailable && <option value={value} disabled>{picked.contentVersion} · Unavailable</option>}
                {versions.map((manifest) => (
                  <option key={packLockKey(manifest)} value={packLockKey(manifest)}
                    disabled={manifest.rulesRevision !== bundledPackEnvironment.rulesRevision}>
                    {manifest.contentVersion}{manifest.rulesRevision !== bundledPackEnvironment.rulesRevision ? ' · Different rules revision' : ''}
                  </option>
                ))}
              </select>
            </label>
          )
        })}
        {issues.length > 0 && <ul className="build-review-list">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
        {installed && <PackMigrationPreview sheet={sheet} selected={selected} installed={installed} play={play} action={migration} />}
      </div>
    </details>
  )
}
