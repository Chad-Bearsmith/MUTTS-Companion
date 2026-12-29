import { exportFilename } from '@mutts/core/library/library-selection'
import { allowedInZone } from '@mutts/core/domain/environment'
import { useEffect, useState } from 'react'
import { backupFile } from '../storage/backup-file'
import type { EnvironmentalZone } from '../library/environment'
import { environmentalEffect } from '../library/environment'
import { coreConditions, coreReference } from '../library/core'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { corePin } from '@mutts/core/library/official-rules'
import { packLockKey } from '@mutts/core/domain/sheet'
import { conditionTargetKind, skillTargets } from '@mutts/core/library/automatic-play'
type ZoneParticipant = {
  id: string
  name: string
  position?: number
  review?: {children?:Record<string,number|null>}
  sheet?: import('@mutts/core/domain/sheet').CharacterSheet
}
import { LibraryActions } from './CharacterActions'
import { IdentityEditor } from './IdentityEditor'
import { SheetThumbnail } from './SheetThumbnail'
import { ActionButton } from './ActionButton'

type Save = (zone: EnvironmentalZone) => Promise<void>
const localHref = '#/library/combat/environment/'
function participants(rows:ZoneParticipant[]){
  return rows.flatMap(row=>[row,...(row.sheet?.skills??[]).flatMap(skill=>{
    const position=row.review?.children?.[skill.id]
    return skill.function==='Independent'&&position?[{id:row.id+'/'+skill.id,name:row.name+' · '+skill.name,position}]:[]
  })])
}
const positions = [1, 2, 3, 4, 5]
export const zoneLibraryHref = '#/library/environment'

export function downloadZone(zone: EnvironmentalZone) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(backupFile([], undefined, [zone]))
  link.download = exportFilename(zone.name)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export type ZoneAction = (zone: EnvironmentalZone, action: 'duplicate' | 'delete') => Promise<void>

export function ZoneActions({ zone, onAction }: { zone: EnvironmentalZone; onAction: ZoneAction }) {
  return <LibraryActions kind="zone" name={zone.name}
    deleteNote={zone.active ? 'Its effects will also be removed from the local encounter.' : undefined}
    exportButton={disabled => <button type="button" className="secondary-button" disabled={disabled} onClick={() => downloadZone(zone)}>Export</button>}
    onDuplicate={() => onAction(zone, 'duplicate')} onDelete={() => onAction(zone, 'delete')} />
}

export function ZoneList({
  zones,
  rows,
  save,
  href = localHref,
  editable = true,
  loadLibrary,
}: {
  zones: EnvironmentalZone[]
  rows: ZoneParticipant[]
  save: Save
  href?: string
  editable?: boolean
  loadLibrary?: () => Promise<EnvironmentalZone[]>
}) {
  const [open, setOpen] = useState(false)
  const [library, setLibrary] = useState<EnvironmentalZone[]>([])
  const [choice, choose] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    if (!open || !loadLibrary) return
    let mounted = true
    loadLibrary().then(
      (z) => {
        if (mounted) setLibrary(z)
      },
      (cause) => {
        if (mounted) report(String(cause))
      },
    )
    return () => {
      mounted = false
    }
  }, [loadLibrary, open])
  // Hosted encounters have their own revisions and may contain a zone from an earlier GM.
  const choices = new Map(library.map((zone) => [zone.id, { ...zone, revision: 0 }]))
  for (const zone of zones) {
    if (zone.active) choices.delete(zone.id)
    else choices.set(zone.id, zone)
  }
  const available = [...choices.values()].sort((a, b) => a.name.localeCompare(b.name))
  const selected = choices.get(choice) ?? available[0]
  return (
    <section className="zone-panel">
      <header>
        <h3>Environmental Zones</h3>
        {editable && (
          <button className="secondary-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            Add
          </button>
        )}
      </header>
      {open && (
        <form
          className="combat-add zone-picker"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!selected || busy) return
            setBusy(true)
            try {
              await save({ ...selected, active: true })
              setOpen(false)
              choose('')
              report('')
            } catch (cause) {
              report(String(cause))
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Environmental Zone
            <select
              required
              disabled={!available.length || busy}
              value={selected?.id ?? ''}
              onChange={(e) => choose(e.target.value)}
            >
              {!available.length && <option value="">No Available Zones</option>}
              {available.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
          <div className="combat-add-actions">
            <button className="primary-button" disabled={!selected || busy}>
              Add to Encounter
            </button>
            <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          {!available.length && <a href={zoneLibraryHref}>Open Environmental Zone Library</a>}
        </form>
      )}
      {zones
        .filter((z) => z.active)
        .map((z) => (
          <div className="zone-line zone-summary" key={z.id}>
            <SheetThumbnail name={z.name} art={z.art} />
            <div>
              <a href={href + z.id}>{z.name}</a>
              <small>
                Combat Zones {z.coverage.join(', ') || '—'} ·{' '}
                {participants(rows).filter((r) => z.coverage.includes(r.position ?? 0)).length} Affected
              </small>
            </div>
            {editable && (
              <ActionButton
                icon="Trash"
                label={'Remove ' + z.name + ' from Encounter'}
                onClick={() => void save({ ...z, active: false }).catch((e) => report(String(e)))}
              />
            )}
          </div>
        ))}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
export function ZoneSheet({
  zone: z,
  rows,
  save,
  editable = true,
  onLibraryAction,
}: {
  zone: EnvironmentalZone
  rows: ZoneParticipant[]
  save: Save
  onLibraryAction?: ZoneAction
  editable?: boolean
}) {
  const [kind, setKind] = useState(''),
    [defId, setDef] = useState(''),
    [variable, bind] = useState(''),
    [mag, setMag] = useState('1'),
    [error, report] = useState('')
  const [saving, setSaving] = useState(false)
  const def = coreConditions.conditions.find((d) => d.id === defId)
  const targetKind = conditionTargetKind(defId)
  const skills = rows.flatMap(row => row.sheet?.skills ?? [])
  const targets = [
    ...skillTargets(skills).filter(t=>targetKind==='skill'||!t.passive),
    ...coreReference.tags.filter(t => t.category !== 'Function').map(t => ({
      id: 'tag:' + packLockKey(corePin) + '/' + t.id, label: t.label, detail: 'Tag',
    })),
  ].filter(t => targetKind !== 'skill' || (t.detail === 'Skill' && !['skill:health', 'skill:stamina'].includes(t.id)))
  async function update(next: EnvironmentalZone) {
    setSaving(true)
    try {
      await save(next)
      report('')
      return true
    } catch (e) {
      report(String(e))
      return false
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="play-sheet">
      <header className="sheet-identity zone-identity">
        <IdentityEditor kind="Environmental Zone" value={z} busy={saving}
          update={editable ? async (_, next) => {
            setSaving(true)
            try { await save(next); report('') }
            finally { setSaving(false) }
          } : undefined} />
      </header>
      <fieldset disabled={!editable || saving} className="environment-grid">
        <section className="zone-panel">
          <h3>Coverage</h3>
          <small>Affected Combat Zones</small>
          <div className="zone-checks">
            {positions.map((n) => (
              <span key={n}>
                <input
                  type="checkbox"
                  aria-label={'Combat Zone ' + n}
                  checked={z.coverage.includes(n)}
                  onChange={(e) =>
                    void update({
                      ...z,
                      coverage: e.target.checked
                        ? [...z.coverage, n].sort()
                        : z.coverage.filter((v) => v !== n),
                    })
                  }
                />
                <span>{n}</span>
              </span>
            ))}
          </div>
          <span className="tag-chips zone-property">
            <input
              type="checkbox"
              aria-label="Interactable"
              checked={z.interactible}
              onChange={(e) => void update({ ...z, interactible: e.target.checked })}
            />
            <small>Interactable</small>
          </span>
        </section>
        {(['Bane', 'Boon'] as const).map((k) => (
          <section key={k} className="zone-panel">
            <h3>Environmental {k}s</h3>
            {z.effects
              .filter((e) => e.kind === k)
              .sort((a, b) => effectDisplayName(a).localeCompare(effectDisplayName(b)))
              .map((e) => (
                <div className="zone-line" key={e.id}>
                  <b>{effectDisplayName(e)}</b>
                  <span className="zone-strength">
                    {[-1, 0, 1].map((d) =>
                      d ? (
                        <button className="secondary-button"
                          key={d}
                          aria-label={(d > 0 ? 'Increase ' : 'Decrease ') + effectDisplayName(e)}
                          onClick={() =>
                            void update({
                              ...z,
                              effects: z.effects
                                .map((v) => (v.id === e.id ? { ...v, current: v.current + d } : v))
                                .filter((v) => v.current > 0),
                            })
                          }
                        >
                          {d > 0 ? '+' : '−'}
                        </button>
                      ) : (
                        <strong key={d}>{e.current}</strong>
                      ),
                    )}
                  </span>
                </div>
              ))}
            {kind !== k ? (
              <button
                className="secondary-button"
                onClick={() => {
                  setKind(k)
                  setDef('')
                  bind('')
                  setMag('1')
                }}
              >
                Add {k}
              </button>
            ) : (
              <form
                className="sheet-fields"
                onSubmit={async (ev) => {
                  ev.preventDefault()
                  try {
                    const t = targetKind && targets.find(t => t.label.toLowerCase() === variable.trim().toLowerCase())
                    if (!t && /(?:boost|hinder)-x$/.test(defId)) throw new Error('Choose an affected Skill or Tag.')
                    const entry = environmentalEffect(
                      defId,
                      Number(mag),
                      variable,
                      t ? t.id : '',
                    )
                    if (
                      z.effects.some((e) => e.kind === k && effectDisplayName(e) === effectDisplayName(entry))
                    )
                      throw new Error('Adjust the existing source on this sheet.')
                    if (await update({ ...z, effects: [...z.effects, entry] })) setKind('')
                  } catch (err) {
                    report(String(err))
                  }
                }}
              >
                <label>
                  {k}
                  <select
                    required
                    value={defId}
                    onChange={(e) => {
                      setDef(e.target.value)
                      bind('')
                    }}
                  >
                    <option value="">Choose {k}</option>
                    {coreConditions.conditions
                      .filter((d) => d.kind === k && allowedInZone(d.id))
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label}
                        </option>
                      ))}
                  </select>
                </label>
                {def && /\b[XZ]\b/.test(def.label) && (
                  <label>
                    Binding
                    <input
                      required
                      list="zone-bindings"
                      value={variable}
                      onChange={(e) => bind(e.target.value)}
                    />
                    <datalist id="zone-bindings">
                      {[...new Set(targets.map((t) => t.label))].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </datalist>
                  </label>
                )}
                <label>
                  Magnitude
                  <input
                    type="number"
                    min="1"
                    required
                    value={mag}
                    onChange={(e) => setMag(e.target.value)}
                  />
                </label>
                <div>
                  <button className="primary-button">Add {k}</button>{' '}
                  <button type="button" className="secondary-button" onClick={() => setKind('')}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>
        ))}
        <section className="zone-panel zone-occupants">
          <h3>Affected Participants</h3>
          {participants(rows).map((r) => (
            <div className="zone-line" key={r.id}>
              <strong>{r.name}</strong>
              <small>
                {r.position ? 'Zone ' + r.position : '—'} ·{' '}
                {z.active && z.coverage.includes(r.position ?? 0) ? 'Affected' : 'Outside'}
              </small>
            </div>
          ))}
        </section>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <footer className="sheet-footer" aria-label="Sheet actions">
        {onLibraryAction ? <ZoneActions zone={z} onAction={onLibraryAction} /> :
          <button type="button" className="secondary-button" onClick={() => downloadZone(z)}>Export</button>}
      </footer>
    </section>
  )
}
