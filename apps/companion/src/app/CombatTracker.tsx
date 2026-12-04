import { SharedEntry, SharedTracker } from './SharedTracker'
import { sharedPath } from '../shared/client'
import { SheetThumbnail } from './SheetThumbnail'
import { useEffect, useRef, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import { emptyPlay } from '@mutts/core/domain/play'
import type { ChangePlay, CombatPlayChange } from '../storage/characters'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { effectiveThresholds, modifiedTotal, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, resolveCorePlay } from '../library/core'
import { addToCombat, notifyCombat, endCombat, listCombat, removeFromCombat } from '../storage/combat'
import type { CombatEnemy } from '../storage/combat'
import { combatStore } from '../storage/database'
import { savePlay } from '../storage/characters'
import { alphabetical } from './alphabetical'
import { confirmAction } from './confirm-action'
import { PlaySheet } from './PlaySheet'
import { PlayNumber, stepValue } from './PlayNumber'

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



function CombatRow({ row, change, onRemove, busy }: { row: CombatEnemy; change: ChangePlay; onRemove: () => void; busy: boolean }) {
  const sheet = row.sheet!
  const { root } = resolveCorePlay(row.play ?? emptyPlay(), sheet)
  const stat = (id: 'health' | 'stamina') => modifiedTotal(sheetUniversalTotal(sheet, id), { id, universal: true }, root.effects, conditionCatalogKey)
  const thresholds = effectiveThresholds(root, stat('health'), stat('stamina'), sheet, 'display')
  function adjust(key: 'damage' | 'ap', value: (current: number) => number) {
    void change(play => ({ ...play, root: { ...play.root, [key]: key === 'ap' && play.root.defeated ? 0 : value(play.root[key] ?? 0) } })).catch(() => {})
  }
  return <article className="combat-row" aria-label={row.name}>
    <header className="combat-identity">
      <a className="combat-name" href={combatHref + '/' + row.id}>
        <SheetThumbnail art={sheet.art} name={row.name.replace(/ \d+$/u, '')} />
        <span>{row.name} <span aria-hidden="true">›</span></span>
      </a>
      <div className="combat-row-actions">
        <span className="combat-status">{root.defeated ? 'Defeated' : 'Active'}</span>
        <button type="button" className="secondary-button" disabled={busy} onClick={onRemove}>Remove</button>
      </div>
    </header>
    <div><PlayNumber label="Damage Value" value={root.damage} max={thresholds.defeat ?? undefined} onChange={n => adjust('damage', () => n)}
      onStep={delta => adjust('damage', n => stepValue(n, delta))} /><small>Defeat Threshold <strong>{thresholds.defeat ?? '—'}</strong></small></div>
    <div><PlayNumber label="Action Points" value={root.ap ?? 0} disabled={root.defeated} onChange={n => adjust('ap', () => n)}
      onStep={delta => adjust('ap', n => stepValue(n, delta))} /><small>Action Point Threshold <strong>{thresholds.ap ?? '—'}</strong></small></div>
  </article>
}

export function CombatTracker({ path, library, track }: { path: string; library: Character[]; track: TrackSave }) {
  if (path.startsWith(sharedPath)) {
    const [id, ...segments] = path.slice(sharedPath.length).split('/')
    return <SharedTracker key={id} id={id} segments={segments} library={library} track={track} />
  }
  return <LocalTracker path={path} library={library} track={track} />
}

function LocalTracker({ path, library, track }: { path: string; library: Character[]; track: TrackSave }) {
  const [rows, setRows] = useState<CombatEnemy[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
  const enemies = alphabetical(library.filter(record => isEnemy(record.sheet?.sheetType)), record => record.name)
  function reload() {
    const token = ++request.current
    return listCombat().then(latest => {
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
  const [, id, section, owner, childTab] = path.slice(combatHref.length).split('/')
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
    {!rows ? <p role="status">Opening encounter…</p> : id ?
      row && (section !== 'independent' || independent) ? <PlaySheet temporary key={independent?.id ?? id} character={row}
        path={independent ? base + '/independent/' + independent.id : base} independent={independent}
        screen={independent ? childTab : section} onChange={(change, revision, recipient) => edit(row, change, revision, independent?.id, recipient)} /> :
        <p role="status">This combat sheet is no longer in the encounter.</p> :
      <section className="combat-tracker" aria-label="Combat Tracker">
        <header className="page-heading"><h2>Combat Tracker</h2><button className="primary-button" disabled={!enemies.length || busy}
          aria-expanded={adding} onClick={() => setAdding(!adding)}>+ Add Enemies</button></header>
        <SharedEntry track={track} />
        {adding && <form className="combat-add panel" onSubmit={async e => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const enemy = enemies.find(row => row.id === data.get('enemy'))
          if (!enemy || busy) return
          setBusy(true)
          try { await persist(() => addToCombat(enemy, Number(data.get('quantity')))); setAdding(false) }
          catch { /* persist displays the storage error */ } finally { setBusy(false) }
        }}>
          <label>Enemy Sheet<select name="enemy" required>{enemies.map(enemy => <option key={enemy.id} value={enemy.id}>{enemy.name}</option>)}</select></label>
          <label>Quantity<input type="number" inputMode="numeric" name="quantity" min={1} max={30} defaultValue={1} required /></label>
          <div className="combat-add-actions">
            <button className="primary-button" disabled={busy}>Add to Combat</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>}
        <div className="combat-count"><strong>Encounter</strong><span>{rows.length} {rows.length === 1 ? 'Enemy' : 'Enemies'}</span></div>
        {rows.map(row => <CombatRow key={row.id} row={row} busy={busy} onRemove={() => remove(row)} change={change => edit(row, change)} />)}
        {!rows.length && <p className="sheet-note">{enemies.length ? 'No enemies in this encounter.' : 'Create an Enemy Sheet in Enemies to start an encounter.'}</p>}
        {!!rows.length && <footer className="sheet-footer"><button className="secondary-button" disabled={busy} onClick={async () => {
          if (!await confirmAction('End Scene/Combat', 'Remove all temporary enemy sheets from this encounter? Your library sheets are kept.')) return
          setBusy(true)
          try { await persist(() => endCombat(rows)); setAdding(false) }
          catch { /* persist displays the storage error */ } finally { setBusy(false) }
        }}>End Scene/Combat</button></footer>}
      </section>}
  </>
}
