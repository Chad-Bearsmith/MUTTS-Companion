import { useEffect, useState } from 'react'
import type { EnvironmentalZone } from '../library/environment'
import { environmentalEffect, exportZone, importZone, newZone } from '../library/environment'
import { coreConditions, coreReference } from '../library/core'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { corePin } from '@mutts/core/library/official-rules'
import { packLockKey } from '@mutts/core/domain/sheet'
import { conditionTargetKind, skillTargets } from '@mutts/core/library/automatic-play'
type ZoneParticipant = {
  id: string
  name: string
  position?: number
  sheet?: import('@mutts/core/domain/sheet').CharacterSheet
}
import { ActionButton } from './ActionButton'

type Save = (zone: EnvironmentalZone) => Promise<void>
const localHref = '#/library/combat/environment/'
const positions = [1, 2, 3, 4, 5]
export const zoneLibraryHref = '#/library/environment'

export function ZoneLibrary({ zones, save }: { zones: EnvironmentalZone[]; save: Save }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, report] = useState('')
  async function create(source: EnvironmentalZone) {
    setBusy(true)
    try {
      await save({ ...source, active: false })
      window.location.hash = zoneLibraryHref + '/' + source.id
    } catch (cause) {
      report(String(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label="Environmental Zone Library">
      <header className="page-heading">
        <h1>Environmental Zones</h1>
      </header>
      <form
        className="combat-add panel zone-picker"
        onSubmit={(event) => {
          event.preventDefault()
          void create(newZone(name))
        }}
      >
        <label>
          Zone Name
          <input required maxLength={300} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="combat-add-actions">
          <button className="primary-button" disabled={busy || !name.trim()}>
            Create Zone
          </button>
          <label className="secondary-button zone-import">
            Import Zone
            <input
              type="file"
              accept=".json"
              className="visually-hidden"
              disabled={busy}
              onChange={async (e) => {
                const input = e.currentTarget,
                  file = input.files?.[0]
                input.value = ''
                if (file)
                  try {
                    await create(importZone(JSON.parse(await file.text())))
                  } catch (cause) {
                    report(String(cause))
                  }
              }}
            />
          </label>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {zones.length > 0 && (
        <div className="zone-panel">
          {zones.map((z) => (
            <div className="zone-line" key={z.id}>
              <a href={zoneLibraryHref + '/' + z.id}>{z.name}</a>
              <small>{z.active ? 'In Local Encounter' : ''}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  )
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
            Add Environmental Zone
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
          <div className="zone-line" key={z.id}>
            <div>
              <a href={href + z.id}>{z.name}</a>
              <small>
                Combat Zones {z.coverage.join(', ') || '—'} ·{' '}
                {rows.filter((r) => z.coverage.includes(r.position ?? 0)).length} Affected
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
}: {
  zone: EnvironmentalZone
  rows: ZoneParticipant[]
  save: Save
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
    ...skillTargets(skills),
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
      <header className="sheet-identity">
        <div>
          <small>Environmental Zone</small>
          <h1>{z.name}</h1>
        </div>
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
                />{' '}
                {n}
              </span>
            ))}
          </div>
          <input
            type="checkbox"
            aria-label="Interactible"
            checked={z.interactible}
            onChange={(e) => void update({ ...z, interactible: e.target.checked })}
          />{' '}
          Interactible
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
                  <span>
                    {[-1, 0, 1].map((d) =>
                      d ? (
                        <button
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
                      .filter((d) => d.kind === k)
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
          {rows.map((r) => (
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
      <footer className="sheet-footer">
        <button
          className="secondary-button"
          onClick={() => {
            const a = document.createElement('a')
            a.href = URL.createObjectURL(
              new Blob([JSON.stringify(exportZone(z), null, 2)], { type: 'application/json' }),
            )
            a.download = z.name + '.json'
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 1000)
          }}
        >
          Export Zone
        </button>
      </footer>
    </section>
  )
}
