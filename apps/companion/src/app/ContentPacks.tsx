import { lazy, Suspense, useEffect, useState } from 'react'
import examplePackUrl from '../../examples/sheet-layout-pack.json?url&no-inline'
import { ContentPackError, reviewPackInstallation, versionKey } from '@mutts/core/library/content-pack'
import { readContentPack } from '../storage/content-pack-file'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { bundledPackEnvironment as environment } from '../library/core'
import { referenceCost } from '@mutts/core/library/reference'
import { installContentPack, listInstalledPacks, uninstallContentPack } from '../storage/content-packs'
import layoutGuideUrl from '../../../../docs/SHEET_LAYOUTS.md?url&no-inline'
import { ReferenceParameters } from './ReferenceParameters'

const SheetLayoutEditor = lazy(() => import('./SheetLayoutEditor').then(({ SheetLayoutEditor }) => ({ default: SheetLayoutEditor })))

const pageSize = 20
type PackReview = ReturnType<typeof reviewPackInstallation>

function PackPreview({ pack, review, canInstall, busy, onInstall, onDiscard, onEdit }: {
  pack: ContentPack
  review: PackReview
  canInstall: boolean
  busy: boolean
  onInstall: () => void
  onDiscard: () => void
  onEdit: () => void
}) {
  const { issues, alreadyInstalled } = review
  const { manifest, tags, conditions } = pack
  const { source, dependencies } = manifest
  const definitions = [...tags, ...conditions]
  const [visibleCount, setVisibleCount] = useState(pageSize)

  return (
    <section className="panel sheet-fields pack-preview" aria-labelledby="pack-preview-title">
      <h3 id="pack-preview-title" className="section-heading">Pack Preview</h3>
      {issues.length > 0 ? (
        <div role="alert">
          <p>Review these pack issues.</p>
          <ul className="reference-rules">
            {issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
        </div>
      ) : <p role="status">{alreadyInstalled ? 'This version is installed locally.' : 'Pack passed the preview checks.'}</p>}

      <h3>{manifest.displayName}</h3>
      <dl className="tag-parameters">
        <div><dt>Pack ID</dt><dd>{manifest.packId}</dd></div>
        <div><dt>Version</dt><dd>{manifest.contentVersion}</dd></div>
        <div><dt>Type</dt><dd>{manifest.kind === 'custom' ? 'Custom' : 'Campaign'}</dd></div>
        <div><dt>Rules revision</dt><dd>{manifest.rulesRevision}</dd></div>
        <div><dt>Source</dt><dd>{source.title} · {source.attribution} · {source.license}</dd></div>
        <div><dt>Dependencies</dt><dd>{dependencies.length
          ? dependencies.map(({ packId, contentVersion }) => `${packId} ${contentVersion}`).join(', ')
          : 'None'}</dd></div>
      </dl>
      <p>{tags.length} {tags.length === 1 ? 'Tag' : 'Tags'} · {conditions.length} {conditions.length === 1 ? 'condition' : 'conditions'}</p>
      {!!pack.sheetTypes?.length && <section className="sheet-fields" aria-labelledby="pack-sheet-types">
        <h4 id="pack-sheet-types">Sheet Types</h4>
        <ul className="reference-rules">{pack.sheetTypes.map(({ id, plural, base, layout }) =>
          <li key={id}>{plural} · {base === 'enemy' ? 'Enemy rules' : 'Character rules'}{layout && ' · Custom layout'}</li>)}</ul>
      </section>}
      {definitions.slice(0, visibleCount).map((definition) => {
        const tag = 'category' in definition ? definition : undefined
        return (
          <details className="sheet-item" key={definition.id}>
            <summary>{definition.label} · {'kind' in definition ? definition.kind : `${definition.category} Tag`}</summary>
            <div className="sheet-fields">
              <p className="sheet-description">{definition.ruleText}</p>
              {tag && (
                <>
                  {tag.decisionNote && <p className="sheet-description">{tag.decisionNote}</p>}
                  <p className="sheet-note">{tag.cost.kind === 'formula' ? 'Formula text' : 'Reference cost'} · {referenceCost(tag)}</p>
                  <p className="sheet-note">Context · {tag.contexts.join(', ')}{tag.functions ? ` · ${tag.functions.join(', ')}` : ''}</p>
                  <ReferenceParameters parameters={tag.parameters} />
                  <p className="sheet-note">Source section · {tag.section}</p>
                </>
              )}
              <p className="sheet-note">Definition ID · {definition.id}</p>
            </div>
          </details>
        )
      })}
      {visibleCount < definitions.length && (
        <button type="button" className="secondary-button" onClick={() => setVisibleCount((count) => count + pageSize)}>
          Show More Definitions
        </button>
      )}
      <div className="tag-add-actions">
        {!alreadyInstalled && (
          <button type="button" className="primary-button" disabled={!canInstall || busy || issues.length > 0} onClick={onInstall}>
            {busy ? 'Installing…' : 'Install Pack'}
          </button>
        )}
        <button type="button" className="secondary-button" disabled={busy} onClick={onEdit}>Edit Pack</button>
        <button type="button" className="text-button" disabled={busy} onClick={onDiscard}>
          {alreadyInstalled ? 'Close Preview' : 'Discard Preview'}
        </button>
      </div>
    </section>
  )
}

export function ContentPacks() {
  const [editor, setEditor] = useState<{ id: string; source?: ContentPack } | null>(null)
  const [preview, setPreview] = useState<ContentPack | null>(null)
  const [installed, setInstalled] = useState<ContentPack[] | null>(null)
  const [busy, setBusy] = useState<'reading' | 'installing' | 'removing' | null>(null)
  const [error, setError] = useState('')
  const [libraryError, setLibraryError] = useState('')
  const [removePrompt, setRemovePrompt] = useState<string | null>(null)
  const [removeBlockers, setRemoveBlockers] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const review = preview && reviewPackInstallation(preview, installed ?? [], environment)

  useEffect(() => {
    let active = true
    listInstalledPacks().then(
      (packs) => { if (active) setInstalled(packs) },
      () => { if (active) setLibraryError('Could not open the installed pack library. Reopen Content Packs to retry.') },
    )
    return () => { active = false }
  }, [])

  async function selectFile(file: File) {
    setBusy('reading')
    setPreview(null)
    setError('')
    setMessage('')
    try {
      setPreview(await readContentPack(file))
    } catch (failure) {
      setError(failure instanceof ContentPackError ? failure.message : 'Could not read the pack file. Try again.')
    } finally {
      setBusy(null)
    }
  }

  async function install() {
    if (!preview || !installed || busy) return
    setBusy('installing')
    setError('')
    setMessage('')
    try {
      const result = await installContentPack(preview, environment)
      setInstalled(result.installed)
      if (result.status !== 'blocked') {
        const { displayName, contentVersion } = preview.manifest
        setMessage(result.status === 'installed'
          ? `Installed ${displayName} ${contentVersion}.`
          : `${displayName} ${contentVersion} is already installed.`)
        setPreview(null)
      }
    } catch {
      setError('Could not install the pack. Check available browser storage and try again.')
    } finally {
      setBusy(null)
    }
  }

  async function uninstall(pack: ContentPack) {
    if (busy) return
    setBusy('removing')
    setRemoveBlockers([])
    setError('')
    setMessage('')
    try {
      const result = await uninstallContentPack(pack.manifest)
      setInstalled(result.installed)
      if (result.blockedBy.length) {
        setRemoveBlockers(result.blockedBy)
        return
      }
      setRemovePrompt(null)
      setPreview((current) => current && versionKey(current.manifest) === versionKey(pack.manifest) ? null : current)
      setMessage(`Uninstalled ${pack.manifest.displayName} ${pack.manifest.contentVersion}.`)
    } catch {
      setError('Could not uninstall this pack. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="sheet-fields" aria-labelledby="content-packs-title">
      <h2 id="content-packs-title">Content Packs</h2>
      <p>Preview a local JSON pack before installing that version on this device.</p>
      <div className="panel sheet-fields">
        <label>Content Pack File
          <input type="file" accept=".json,application/json" disabled={busy !== null} onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void selectFile(file)
          }} />
        </label>
        <div className="inline-actions">
          <a className="pack-example-link secondary-button" href={examplePackUrl} download="mutts-example-pack.json">Download Example Pack</a>
          <a className="pack-example-link secondary-button" href={layoutGuideUrl} download="MUTTS-Sheet-Layouts.md">Download Sheet Layout Guide</a>
        </div>
        <button type="button" className="secondary-button" disabled={!!editor} onClick={() => setEditor({ id: crypto.randomUUID() })}>Create New Pack</button>
      </div>
      {busy === 'reading' && <p role="status">Reading content pack…</p>}
      {error && <p role="alert" className="notice">{error}</p>}
      {message && <p role="status">{message}</p>}
      {editor && <Suspense fallback={<p role="status">Opening New Pack Editor…</p>}>
        <SheetLayoutEditor key={editor.id} source={editor.source} onClose={() => setEditor(null)}
          onSave={(pack) => { setPreview(pack); setMessage(''); setError('') }} />
      </Suspense>}
      {preview && review && <PackPreview key={`${preview.manifest.packId}@${preview.manifest.contentVersion}`}
        pack={preview} review={review} canInstall={installed !== null}
        busy={busy !== null} onInstall={() => void install()} onDiscard={() => setPreview(null)}
        onEdit={() => {
          if (editor && !window.confirm('Replace the open layout draft with a copy of this pack?')) return
          setEditor({ id: crypto.randomUUID(), source: preview })
          setPreview(null)
        }} />}
      <section className="panel sheet-fields pack-preview" aria-labelledby="installed-packs-title">
        <h3 id="installed-packs-title" className="section-heading">Installed Packs</h3>
        {libraryError ? (
          <p role="alert" className="notice">{libraryError}</p>
        ) : installed === null ? (
          <p role="status">Opening installed packs…</p>
        ) : installed.length === 0 ? (
          <p className="sheet-note">No local packs installed.</p>
        ) : installed.map((pack) => {
          const { packId, displayName, contentVersion } = pack.manifest
          const key = versionKey(pack.manifest)
          const removing = removePrompt === key
          return (
            <div key={`${packId}@${contentVersion}`} className="sheet-fields">
              <p><strong>{displayName} {contentVersion}</strong> · {packId}</p>
              <div className="inline-actions">
                <button type="button" className="secondary-button" disabled={busy !== null}
                  onClick={() => {
                    setError('')
                    setMessage('')
                    setPreview(pack)
                  }}
                >Review {displayName} {contentVersion}</button>
                <button type="button" className="secondary-button" disabled={busy !== null}
                  aria-label={`Uninstall ${displayName} ${contentVersion}`} aria-expanded={removing}
                  onClick={() => {
                    setRemovePrompt(removing ? null : key)
                    setRemoveBlockers([])
                  }}>Uninstall</button>
              </div>
              {removing && <div className="sheet-fields">
                <p>Uninstall this version from this browser? You can reinstall it from its JSON file.</p>
                {removeBlockers.length > 0 && <div role="alert">
                  <p>This version is still used by:</p>
                  <ul className="reference-rules">{removeBlockers.map((blocker, index) => <li key={index}>{blocker}</li>)}</ul>
                </div>}
                <button type="button" className="secondary-button" disabled={busy !== null}
                  onClick={() => void uninstall(pack)}>Confirm Uninstall</button>
              </div>}
            </div>
          )
        })}
      </section>
    </section>
  )
}
