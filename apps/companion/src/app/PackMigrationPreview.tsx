import { Check } from './Check'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { useState } from 'react'
import type { PlayState } from '@mutts/core/domain/play'
import { packLockKey, sheetPackLocks } from '@mutts/core/domain/sheet'
import type { CharacterSheet, PackLock } from '@mutts/core/domain/sheet'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { bundledPackEnvironment } from '../library/core'
import { migrationTagKey, preparePackMigration, previewPackMigration } from '../library/pack-migration'
import type { PackMigrationRequest } from '../library/pack-migration'
import { referenceCost } from '@mutts/core/library/reference'
import { ExportBackupButton } from './Backups'
import { ReferenceParameters } from './ReferenceParameters'

type Migration = ReturnType<typeof previewPackMigration>

export interface MigrationAction {
  characterId: string
  revision: number
  canApply: boolean
  onApply: (request: PackMigrationRequest) => Promise<void>
}

function DefinitionChanges({ title, diff }: { title: string; diff: Migration['tagCatalog'] | Migration['conditions'] }) {
  if (!diff) return null
  const lists = [
    { label: 'Added', definitions: diff.added },
    { label: 'Removed', definitions: diff.removed },
    { label: 'Changed', definitions: diff.changed },
  ]
  return (
    <details className="sheet-item">
      <summary>{title} · {diff.added.length} added · {diff.removed.length} removed · {diff.changed.length} changed</summary>
      <div className="sheet-fields">
        {lists.filter(({ definitions }) => definitions.length > 0).map(({ label, definitions }) => (
          <section className="sheet-fields" key={label}>
            <h4>{label}</h4>
            <ul className="reference-rules">
              {definitions.map((definition) => <li key={definition.id}>{definition.label} · {definition.id}</li>)}
            </ul>
          </section>
        ))}
        {lists.every(({ definitions }) => definitions.length === 0) && <p>No definition changes.</p>}
      </div>
    </details>
  )
}

function MigrationComparison({ result, sheet, selected, source, target, installed, action }: {
  result: Migration
  sheet: CharacterSheet
  selected: readonly PackLock[]
  source: PackLock
  target: ContentPack
  installed: readonly ContentPack[]
  action: MigrationAction
}) {
  const [manualTagKeys, setManualTagKeys] = useState<string[]>([])
  const [backupPrepared, setBackupPrepared] = useState(false)
  const { packId, contentVersion, rulesRevision } = target.manifest
  const request = { source, target: { packId, contentVersion, rulesRevision }, manualTagKeys }
  const plan = preparePackMigration(sheet, selected, request, installed, bundledPackEnvironment)

  function apply() {
    if (!action.canApply || !backupPrepared || plan.issues.length) return
    if (window.confirm(`Apply migration for ${packId} from ${source.contentVersion} to ${contentVersion}?`)) {
      void action.onApply(request)
    }
  }

  return (
    <section className="sheet-fields pack-preview" aria-labelledby="pack-comparison-title">
      <h3 id="pack-comparison-title" className="section-heading">{source.packId} · {source.contentVersion} → {target.manifest.contentVersion}</h3>
      {!result.sourcePack && <p className="notice">The source pack file is unavailable. This comparison uses saved Tag snapshots and partial dependency information.</p>}
      {result.prospectiveIssues.length > 0 && (
        <div className="sheet-fields">
          <h4>Proposed Pack Issues</h4>
          <ul className="reference-rules">{result.prospectiveIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
        </div>
      )}
      {result.currentIssues.length > 0 && (
        <details className="sheet-item">
          <summary>Current Pack Issues</summary>
          <div className="sheet-fields">
            <ul className="reference-rules">{result.currentIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
          </div>
        </details>
      )}
      <section className="sheet-fields" aria-labelledby="migration-dependencies-title">
        <h4 id="migration-dependencies-title">Dependency Changes</h4>
        {result.dependencies.length ? (
          <ul className="reference-rules">
            {result.dependencies.map(({ packId, previous, target: next }) =>
              <li key={packId}>{packId} · {previous?.contentVersion ?? 'Absent'} → {next?.contentVersion ?? 'Absent'}</li>,
            )}
          </ul>
        ) : <p>No changes in resolved dependencies.</p>}
      </section>
      <DefinitionChanges title="Tag Definitions" diff={result.tagCatalog} />
      <DefinitionChanges title="Condition Definitions" diff={result.conditions} />
      <section className="sheet-fields" aria-labelledby="migration-tags-title">
        <h4 id="migration-tags-title">Linked Tags on this Sheet</h4>
        {result.tags.length === 0 && <p>This version has no linked Tags on the sheet.</p>}
        {result.tags.map(({ use, source: previous, target: definition, changes, review, blockers }) => {
          const snapshot = use.tag.reference!.snapshot
          const tagKey = migrationTagKey(use)
          const label = `${use.independent ? `${use.independent.name} / ` : ''}${use.owner.name} · ${tagDisplayName(use.tag)}`
          return (
            <details className="sheet-item" key={tagKey}>
              <summary>{label} · {definition
                ? changes.length || review.length || blockers.length ? 'Review' : 'Same definition'
                : 'Missing in target'}</summary>
              <div className="sheet-fields">
                <p className="sheet-note">Definition ID · {use.tag.reference!.definitionId}</p>
                {changes.length > 0 && <p>Changes · {changes.join(', ')}</p>}
                {use.tag.variables.length > 0 && (
                  <p>Saved variables · {use.tag.variables.map(({ name, value }) => `${name} = ${value || '—'}`).join(', ')}</p>
                )}
                <dl className="tag-parameters">
                  <div><dt>Saved reference cost</dt><dd>{snapshot.printedCost}</dd></div>
                  {definition && <div><dt>Target reference cost</dt><dd>{referenceCost(definition)}</dd></div>}
                </dl>
                {definition && changes.includes('Library label') && <p>Library label · {snapshot.label} → {definition.label}</p>}
                {definition && changes.includes('Category') && <p>Category · {use.tag.category ?? 'Uncategorized'} → {definition.category}</p>}
                {changes.includes('Rule text') && definition && (
                  <>
                    <p><strong>Saved rule</strong> · {snapshot.description}</p>
                    <p><strong>Target rule</strong> · {definition.ruleText ?? definition.summary}</p>
                  </>
                )}
                {definition && changes.includes('Variables') && (
                  <>
                    <p><strong>Saved variable requirements</strong></p>
                    {previous?.parameters.length ? <ReferenceParameters parameters={previous.parameters} /> : <p>None</p>}
                    <p><strong>Target variable requirements</strong></p>
                    {definition.parameters.length ? <ReferenceParameters parameters={definition.parameters} /> : <p>None</p>}
                  </>
                )}
                {review.length > 0 && <ul className="reference-rules">{review.map((item) => <li key={item}>{item}</li>)}</ul>}
                {blockers.length > 0 && (
                  <>
                    <ul className="reference-rules">{blockers.map((item) => <li key={item}>{item}</li>)}</ul>
                    <Check label="Keep as manual Tag and unlink from the library" caption="Keep as manual Tag and unlink from the library"
                      checked={manualTagKeys.includes(tagKey)} onChange={(checked) => setManualTagKeys(checked
                        ? [...manualTagKeys, tagKey] : manualTagKeys.filter((key) => key !== tagKey))} />
                  </>
                )}
              </div>
            </details>
          )
        })}
      </section>
      {result.trackers.length > 0 && (
        <section className="sheet-fields" aria-labelledby="migration-trackers-title">
          <h4 id="migration-trackers-title">Trackers to Review</h4>
          <ul className="reference-rules">{result.trackers.map(({ key, label, tracker }) =>
            <li key={key}>{label} · {tracker.name} · {tracker.count} ({tracker.scope})</li>,
          )}</ul>
        </section>
      )}
      {result.manualEffects > 0 && <p>Review the {result.manualEffects} manually tracked effects with your table if a condition definition applies to them.</p>}
      <section className="sheet-fields" aria-labelledby="migration-apply-title">
        <h4 id="migration-apply-title">Apply Migration</h4>
        {action.canApply ? (
          <>
            {plan.issues.length > 0 && <ul className="reference-rules">{plan.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
            <ExportBackupButton characterId={action.characterId} label="Download Pre-Migration Backup"
              expectedRevision={action.revision} filename={`mutts-before-migration-${action.characterId}.json`}
              onPrepared={() => setBackupPrepared(true)} />
            {backupPrepared && <p role="status">Backup download started.</p>}
            <div><button className="primary-button" type="button" disabled={!backupPrepared || plan.issues.length > 0}
              onClick={apply}>Apply Migration</button></div>
          </>
        ) : <p>Save or discard Build edits, then reopen the preview to apply a migration to the saved character.</p>}
      </section>
    </section>
  )
}

export function PackMigrationPreview({ sheet, selected, installed, play, action }: {
  sheet: CharacterSheet
  selected: readonly PackLock[]
  installed: readonly ContentPack[]
  play?: PlayState
  action: MigrationAction
}) {
  const [sourceKey, setSourceKey] = useState('')
  const [targetKey, setTargetKey] = useState('')
  const sources = new Map([...selected, ...sheetPackLocks(sheet)]
    .filter((lock) => installed.some(({ manifest }) => manifest.packId === lock.packId && packLockKey(manifest) !== packLockKey(lock)))
    .map((lock) => [packLockKey(lock), lock]))
  const source = sources.get(sourceKey)
  const targets = source ? installed.filter(({ manifest }) => manifest.packId === source.packId && packLockKey(manifest) !== sourceKey) : []
  const target = targets.find(({ manifest }) => packLockKey(manifest) === targetKey)
  if (!sources.size) return null

  return (
    <details className="sheet-item">
      <summary>Preview Pack Migration</summary>
      <div className="sheet-fields">
        <p>Compare installed versions against the current Build.</p>
        <label>Current Pack Version
          <select value={source ? sourceKey : ''} onChange={(event) => {
            setSourceKey(event.target.value)
            setTargetKey('')
          }}>
            <option value="">Choose a pack version</option>
            {[...sources].map(([key, lock]) => <option key={key} value={key}>{lock.packId} {lock.contentVersion}</option>)}
          </select>
        </label>
        <label>Target Pack Version
          <select disabled={!source} value={target ? targetKey : ''} onChange={(event) => setTargetKey(event.target.value)}>
            <option value="">Choose another version</option>
            {targets.map(({ manifest }) =>
              <option key={packLockKey(manifest)} value={packLockKey(manifest)}>{manifest.contentVersion}</option>,
            )}
          </select>
        </label>
        {source && target && <MigrationComparison key={JSON.stringify([sourceKey, targetKey, action.revision, action.canApply])}
          sheet={sheet} selected={selected} source={source} target={target} installed={installed} action={action}
          result={previewPackMigration(sheet, selected, source, target, installed, bundledPackEnvironment, play)} />}
      </div>
    </details>
  )
}
