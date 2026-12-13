import { saveTransfer } from '../storage/transfer'
import {ZoneList,ZoneSheet,zoneLibraryHref,type ZoneAction} from './EnvironmentalZones'
import {listZones,saveZone,positionEnemy} from '../storage/environment'
import type {EnvironmentalZone} from '../library/environment'
import { CombatRow } from './CombatRow'
import type { TrackerPanel } from './SharedTracker'
import { SharedTracker, TrackerHeader } from './SharedTracker'
import { sharedPath } from '../shared/client'
import { useEffect, useRef, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import type { ChangePlay, CombatPlayChange } from '../storage/characters'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { addToCombat, notifyCombat, endCombat, listCombat, removeFromCombat } from '../storage/combat'
import type { CombatEnemy } from '../storage/combat'
import { combatStore } from '../storage/database'
import { savePlay } from '../storage/characters'
import { alphabetical } from './alphabetical'
import { confirmAction } from './confirm-action'
import { PlaySheet } from './PlaySheet'

export const combatHref = '#/library/combat'
type TrackSave = <T>(operation: () => Promise<T>) => Promise<T>

export function AddToCombat({ source, disabled, track }: { source: Character; disabled: boolean; track: TrackSave }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <><button type="button" className="secondary-button" disabled={busy || disabled} onClick={async () => {
    setBusy(true)
    setError('')
    try {
      await track(() => addToCombat(source, 1))
      notifyCombat()
      window.location.hash = combatHref
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add this enemy.')
    } finally { setBusy(false) }
  }}>Add to Combat</button>{error && <p role="alert">{error}</p>}</>
}

type TrackerProps = { path: string; library: Character[]; track: TrackSave; onZoneAction: ZoneAction }

export function CombatTracker({ path, library, track, onZoneAction }: TrackerProps) {
  if (path.startsWith(sharedPath)) {
    const [id, ...segments] = path.slice(sharedPath.length).split('/')
    return <SharedTracker key={id} id={id} segments={segments} library={library} track={track} />
  }
  return <LocalTracker onZoneAction={onZoneAction} path={path} library={library} track={track} />
}

function LocalTracker({ path, library, track, onZoneAction }: TrackerProps) {
  const [rows, setRows] = useState<CombatEnemy[] | null>(null)
  const [zones,setZones]=useState<EnvironmentalZone[]>([])
  const [panel, setPanel] = useState<TrackerPanel>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const enemies = alphabetical(library.filter(record => isEnemy(record.sheet?.sheetType)), record => record.name)
  function reload() {
    const token = ++request.current
    return Promise.all([listCombat(),listZones()]).then(([latest,zones]) => {
      if(token===request.current)setZones(zones)
      if (token === request.current) setRows(alphabetical(latest, row => row.name))
    }, () => {
      if (token === request.current) setError('Could not open the encounter on this device.')
    })
  }
  useEffect(() => {
    const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mutts-combat') : null
    updates?.addEventListener('message', reload)
    window.addEventListener('focus', reload)
    void reload()
    return () => { updates?.close(); window.removeEventListener('focus', reload) }
  }, [])
  async function persist(operation: () => Promise<unknown>) {
    setError('')
    try {
      await track(operation)
      notifyCombat()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the encounter. Try again.')
      throw cause
    } finally { await reload() }
  }
  if (path.startsWith(zoneLibraryHref + '/')) {
    const id = path.slice(zoneLibraryHref.length + 1)
    const zone = zones.find(z=>z.id===id)
    const save = (z: EnvironmentalZone) => persist(()=>saveZone(z))
    return <>{error && <p role="alert">{error}</p>}
      {id && <a className="back-link" href={zoneLibraryHref}>← Environmental Zones</a>}
      {!rows ? <p role="status">Opening Environmental Zones…</p>  :
        zone ? <ZoneSheet onLibraryAction={onZoneAction} key={zone.id} zone={zone} rows={zone.active ? rows : []} save={save}/> : <p role="status">This Environmental Zone could not be found.</p>}
    </>
  }
  const [, id, section, owner, childTab] = path.slice(combatHref.length).split('/')
  const zone=id==='environment'?zones.find(z=>z.id===section):undefined
  const row = rows?.find(enemy => enemy.id === id)
  const independent = section === 'independent' ? row?.sheet?.skills.find((skill): skill is IndependentSkill =>
    skill.id === owner && skill.function === 'Independent') : undefined
  const edit = (enemy: CombatEnemy, change: Parameters<ChangePlay>[0], revision?: number, owner?: string, recipient?: CombatPlayChange) =>
    persist(() => savePlay(enemy.id, owner, change, revision, combatStore, recipient))
  async function remove(enemy: CombatEnemy) {
    if (!await confirmAction('Remove', `Remove ${enemy.name} from combat?`)) return
    setBusy(true)
    try { await persist(() => removeFromCombat(enemy)) }
    catch { /* persist displays the storage error */ } finally { setBusy(false) }
  }
  const base = combatHref + '/' + id
  return <>
    {error && <p className="notice" role="alert">{error}</p>}
    {id && <a className="back-link" href={independent ? base + '/independents' : combatHref}>← {independent ? row?.name : 'Combat Tracker'}</a>}
    {!rows ? <p role="status">Opening encounter…</p> : zone ? <ZoneSheet onLibraryAction={onZoneAction} key={zone.id} zone={zone} rows={rows} save={z=>persist(()=>saveZone(z))}/> : id ?
      row && (section !== 'independent' || independent) ? <PlaySheet temporary
        transfer={{roster:rows,submit:(skill,to,pay)=>persist(()=>saveTransfer(row,to,skill,true,pay))}} key={independent?.id ?? id} character={row}
        path={independent ? base + '/independent/' + independent.id : base} independent={independent}
        screen={independent ? childTab : section} onChange={(change, revision, recipient) => edit(row, change, revision, independent?.id, recipient)} /> :
        <p role="status">This combat sheet is no longer in the encounter.</p> :
      <section className="combat-tracker" aria-label="Combat Tracker">
        <TrackerHeader track={track} panel={panel} onPanel={setPanel} />
        <ZoneList rows={rows} zones={zones} save={z=>persist(()=>saveZone(z))}/>
        <div className="combat-count"><strong>Encounter</strong><span>{rows.length} {rows.length === 1 ? 'Enemy' : 'Enemies'}</span></div>
        {rows.map(row => <CombatRow key={row.id} row={row} zone={{zones, position:row.position, move:n=>persist(()=>positionEnemy(row,n))}} href={combatHref + '/' + row.id} busy={busy} onRemove={() => remove(row)} change={change => edit(row, change)} />)}
        {!rows.length && <p className="sheet-note">{enemies.length ? 'No enemies in this encounter.' : 'Create an Enemy Sheet in Enemies to start an encounter.'}</p>}
        <footer className="sheet-footer encounter-footer">{(!!rows.length || zones.some(z=>z.active)) && <button className="secondary-button" disabled={busy} onClick={async () => {
          if (!await confirmAction('End Scene/Combat', 'Remove all temporary enemy sheets from this encounter? Your library sheets are kept.')) return
          setBusy(true)
          try { await persist(() => endCombat(rows,zones.filter(z=>z.active))); setPanel(null) }
          catch { /* persist displays the storage error */ } finally { setBusy(false) }
        }}>End Scene/Combat</button>}<button className="primary-button" aria-expanded={panel === 'enemies'} disabled={!enemies.length||busy} onClick={()=>setPanel(panel==='enemies'?null:'enemies')}>Add Enemies</button></footer>
        {panel === 'enemies' && <form className="combat-add panel" onSubmit={async e => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const enemy = enemies.find(row => row.id === data.get('enemy'))
          if (!enemy || busy) return
          setBusy(true)
          try { await persist(() => addToCombat(enemy, Number(data.get('quantity')))); setPanel(null) }
          catch { /* persist displays the storage error */ } finally { setBusy(false) }
        }}>
          <label>Enemy Sheet<select name="enemy" required>{enemies.map(enemy => <option key={enemy.id} value={enemy.id}>{enemy.name}</option>)}</select></label>
          <label>Quantity<input type="number" inputMode="numeric" name="quantity" min={1} max={30} defaultValue={1} required /></label>
          <div className="combat-add-actions">
            <button className="primary-button" disabled={busy}>Add to Combat</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setPanel(null)}>Cancel</button>
          </div>
        </form>}
      </section>}
  </>
}
