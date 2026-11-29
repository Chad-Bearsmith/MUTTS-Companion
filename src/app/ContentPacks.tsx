import { useState } from 'react'
import examplePackUrl from '../../data/examples/content-pack.json?url&no-inline'
import { ContentPackError, readContentPack } from '../library/content-pack'
import { coreConditions, coreReference } from '../library/core'
import { referenceCost } from '../library/reference'
import { ReferenceParameters } from './ReferenceParameters'

const environment = {
  rulesRevision: coreReference.manifest.rulesRevision,
  availablePacks: [coreReference.manifest, coreConditions].map(({ id, contentVersion, rulesRevision }) =>
    ({ packId: id, contentVersion, rulesRevision }),
  ),
}
const pageSize = 20
type Preview = Awaited<ReturnType<typeof readContentPack>>

function PackPreview({ preview, onDiscard }: { preview: Preview; onDiscard: () => void }) {
  const { pack, issues } = preview
  const { manifest, tags, conditions } = pack
  const { source, dependencies } = manifest
  const definitions = [...tags, ...conditions]
  const [visibleCount, setVisibleCount] = useState(pageSize)

  return (
    <section className="panel sheet-fields pack-preview" aria-labelledby="pack-preview-title">
      <h3 id="pack-preview-title">Pack preview</h3>
      {issues.length > 0 ? (
        <div role="alert">
          <p>Resolve these issues before installation.</p>
          <ul className="reference-rules">
            {issues.map((issue) => <li key={issue}>{issue}</li>)}
          </ul>
        </div>
      ) : <p role="status">Pack passed the preview checks.</p>}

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
          Show more definitions
        </button>
      )}
      <button type="button" className="text-button" onClick={onDiscard}>Discard preview</button>
    </section>
  )
}

export function ContentPacks() {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function selectFile(file: File) {
    setBusy(true)
    setPreview(null)
    setError('')
    try {
      setPreview(await readContentPack(file, environment))
    } catch (failure) {
      setError(failure instanceof ContentPackError ? failure.message : 'Could not read the pack file. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="sheet-fields" aria-labelledby="content-packs-title">
      <h2 id="content-packs-title">Content packs</h2>
      <p>Preview a local JSON pack and check it against the bundled references.</p>
      <div className="panel sheet-fields">
        <label>Content pack file
          <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void selectFile(file)
          }} />
        </label>
        <a className="pack-example-link" href={examplePackUrl} download="mutts-example-pack.json">Download example pack</a>
      </div>
      {busy && <p role="status">Reading content pack…</p>}
      {error && <p role="alert" className="notice">{error}</p>}
      {preview && <PackPreview preview={preview} onDiscard={() => setPreview(null)} />}
    </section>
  )
}
