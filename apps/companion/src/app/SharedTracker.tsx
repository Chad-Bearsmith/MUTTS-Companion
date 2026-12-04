import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { isId } from '@mutts/core/domain/sheet-validation'
import { effectiveThresholds, modifiedTotal, sheetUniversalTotal } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, resolveCorePlay } from '../library/core'
import { subscribeRoom, createRoom, forgetRoom, readRoom, recentRoom, rememberRoom, sendCommand, sharedPath } from '../shared/client'
import { applyUpdate } from '../shared/parts'
import type { Update } from '../shared/parts'
import { SharedCombat } from '../shared/context'
import { ordered, stamina } from '../shared/model'
import type { Command, View } from '../shared/model'
import { PlaySheet } from './PlaySheet'
import { SheetThumbnail } from './SheetThumbnail'
import { confirmAction } from './confirm-action'
import { alphabetical } from './alphabetical'
import { PlayNumber, stepValue } from './PlayNumber'

const tracker = '#/library/combat'
type Track = <T>(operation: () => Promise<T>) => Promise<T>
export function SharedEntry({track}: {track: Track}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const previous = recentRoom()
  return <div className="shared-entry"><button className="secondary-button" onClick={() => setOpen(!open)} aria-expanded={open}>Shared Combat</button>
    {open && <section className="panel sheet-fields" aria-label="Shared Combat">
      {previous && <a className="secondary-button" href={sharedPath + previous}>Resume Encounter</a>}
      <button disabled={busy} className="primary-button" onClick={async () => {
        setBusy(true); setError('')
        try { location.hash = sharedPath + await track(createRoom) }
        catch (e) { setError((e as Error).message) } finally { setBusy(false) }
      }}>Host Encounter</button>
      <form className="shared-actions" onSubmit={e => {
        e.preventDefault()
        const value = String(new FormData(e.currentTarget).get('room')).trim()
        const id = value.includes(sharedPath) ? value.split(sharedPath)[1]?.split('/')[0] : value
        if (isId(id)) location.hash = sharedPath + id
        else setError('Enter a valid encounter link or code.')
      }}><label>Encounter Link or Code<input name="room" required /></label><button className="secondary-button">Join Encounter</button></form>
      {error && <p role="alert">{error}</p>}
    </section>}</div>
}

function InitiativeForm({view, save, cancel, busy}: {view: View; save: (cmd: Command) => Promise<void>; cancel: () => void; busy: boolean}) {
  return <form className="panel sheet-fields shared-order" onSubmit={async e => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    try { await save({type:'order', entries: view.actors.map(a => ({id:a.id, initiative:Number(data.get(a.id)), surprise:data.has('surprise-' + a.id), tie:Number(data.get('tie-' + a.id))}))}); cancel() } catch { /* shown at room level */ }
  }}><h3>Edit Initiative</h3>{ordered(view).map(a => <div key={a.id} className="shared-order-row"><strong>{a.name}</strong>
    <label>Initiative<input type="number" name={a.id} required defaultValue={a.initiative} /></label>
    <label>Tie Order<input type="number" min="0" name={'tie-' + a.id} required defaultValue={a.tie} /></label>
    <div><input aria-label={'Surprise Turn for ' + a.name} type="checkbox" name={'surprise-' + a.id} defaultChecked={a.surprise} /> Surprise Turn</div>
  </div>)}<div className="shared-actions"><button disabled={busy} className="primary-button">Save Initiative</button><button type="button" onClick={cancel} className="secondary-button">Cancel</button></div></form>
}

export function SharedTracker({id, segments, library, track}: {id: string; segments: string[]; library: Character[]; track: Track}) {
  const base = sharedPath + id
  const [view, setView] = useState<View | null>(null)
  const latest = useRef<View | null>(null)
  const ended = useRef(false)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('')
  const [panel, setPanel] = useState('')
  const [copied, setCopied] = useState(false)
  const accept = useCallback((data: View) => {
    if (!ended.current && (latest.current?.revision ?? 0) <= data.revision) {
      latest.current = data
      setView(data)
      rememberRoom(id)
    }
  }, [id])
  const receive = useCallback((patch: Update) => {
    const current = latest.current
    if (!current) return false
    if (patch.revision <= current.revision) return true
    if (patch.revision !== current.revision + 1) return false
    accept(applyUpdate(current, patch))
    return true
  }, [accept])
  useEffect(() => subscribeRoom(id, {
    revision: () => latest.current?.revision ?? 0, update: receive, snapshot: accept, status: setConnection,
    ended: () => { ended.current = true; latest.current = null; setView(null); forgetRoom(id); setConnection('This encounter has ended or its invite link is invalid.') },
  }), [id, accept, receive])
  async function send(command: Command) {
    if (!view || lock.current) throw new Error('Wait for the current update.')
    lock.current = true; setBusy(true); setError('')
    try {
      const data = await track(() => sendCommand(id, view.revision, command))
      if ('ended' in data) { forgetRoom(id); window.location.assign(tracker) }
      else if (!receive(data)) {
        const state = await readRoom(id, latest.current?.revision ?? 0)
        if (state) accept(state)
      }
    } catch (e) {
      setError((e as Error).message)
      try { const data = await readRoom(id, latest.current?.revision ?? 0); if (data) accept(data) } catch { /* keep the last confirmed view */ }
      throw e
    } finally { lock.current = false; setBusy(false) }
  }
  const [actorId, section, child, tab] = segments
  const actor = view?.actors.find(a => a.id === actorId)
  const independent = section === 'independent' ? actor?.sheet?.skills.find(s => s.id === child && s.function === 'Independent') : undefined
  const canEdit = view && actor && (view.gm || view.owned.includes(actor.id))
  const current = view?.actors.find(a => a.id === view.turn)
  const toggle = (name: string) => { setPanel(panel === name ? '' : name); setCopied(false) }
  const choices = alphabetical(library.filter(a => isEnemy(a.sheet?.sheetType) === (panel === 'enemy')), a => a.name)
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const source = choices.find(a => a.id === fields.get('sheet'))
    if (!source) return
    const sheet = {id: source.id, name: source.name, sheet: source.sheet ?? emptySheet(), play: {...(source.play ?? emptyPlay()), notes: ''},
      createdAt: source.createdAt, updatedAt: source.updatedAt, revision: source.revision}
    try { await send({type:'add', sheet, initiative:Number(fields.get('initiative')), quantity:Number(fields.get('quantity') ?? 1)}); setPanel('') }
    catch { /* displayed above */ }
  }
  return <section className="combat-tracker shared-tracker" aria-label="Shared Combat Tracker">
    <a className="back-link" href={actorId ? (independent ? base + '/' + actorId + '/independents' : base) : tracker}>← {actorId ? (independent ? actor?.name : 'Shared Encounter') : 'Local Tracker'}</a>
    {connection && <p className="notice" role="status">{connection}</p>}{error && <p role="alert" className="notice">{error}</p>}
    {!view ? !connection && <p role="status">Opening shared encounter…</p> : actorId ?
      canEdit && actor && (section !== 'independent' || independent?.function === 'Independent') ?
        <SharedCombat.Provider value={{view, send}}><PlaySheet temporary character={actor} independent={independent?.function === 'Independent' ? independent : undefined}
          path={base + '/' + actorId + (independent ? '/independent/' + child : '')} screen={independent ? tab : section}
          onChange={async (change, revision) => {
            if (revision !== undefined && revision !== actor.revision) throw new Error('Review the current sheet and try again.')
            await send({type:'play', id:actor.id, play:change(resolveCorePlay(actor.play ?? emptyPlay(), actor.sheet!))})
          }} /></SharedCombat.Provider> : <p>This combat sheet is unavailable to this seat.</p> :
    <>
      <header className="page-heading"><h2>Combat Tracker</h2><div className="shared-actions">
        {view.gm && <button className="secondary-button" onClick={() => toggle('invite')}>Invite Players</button>}
        {view.gm && <button className="primary-button" onClick={() => toggle('enemy')}>+ Add Enemies</button>}
        {!view.actors.some(a => view.owned.includes(a.id) && !isEnemy(a.sheet?.sheetType)) && <button className="secondary-button" onClick={() => toggle('character')}>Join with Character</button>}
      </div></header>
      {panel === 'invite' && <div className="panel shared-actions"><label>Player Invite Link<input readOnly value={location.href.split('#')[0] + base} onFocus={e => e.currentTarget.select()} /></label>
        <button className="secondary-button" onClick={async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0] + base); setCopied(true) }
          catch {setError('Select and copy the invite link.')} }}>{copied ? 'Copied' : 'Copy Link'}</button></div>}
      {(panel === 'character' || panel === 'enemy') && <form className="combat-add panel" onSubmit={add}>
        <label>{panel === 'enemy' ? 'Enemy Sheet' : 'Character'}<select name="sheet" required>{choices.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Initiative<input type="number" name="initiative" required defaultValue={0} /></label>
        {panel === 'enemy' && <label>Quantity<input type="number" name="quantity" min={1} max={30} required defaultValue={1} /></label>}
        <div className="combat-add-actions"><button disabled={busy || !choices.length} className="primary-button">{panel === 'enemy' ? 'Add to Combat' : 'Join Encounter'}</button>
        <button type="button" className="secondary-button" onClick={() => setPanel('')}>Cancel</button></div>
        <small>{choices.length ? 'Shares a temporary copy of this sheet for the encounter.' : 'Create or import a sheet in your library first.'}</small></form>}
      <section className="panel shared-turn"><div><small>Round {view.round} · {view.round === 1 ? 'Deployment' : view.round === 2 ? 'Surprise' : 'Normal Round'}</small>
        <h3>{current ? current.name + '’s Turn' : 'Ready for Deployment'}</h3></div>
        {view.gm && <button className="primary-button" disabled={!view.actors.length || busy} onClick={() => void send({type:'advance'}).catch(() => {})}>{current ? 'Next Turn' : 'Start Combat'}</button>}</section>
      <header className="page-heading"><h3>Initiative Order</h3>{view.gm && !!view.actors.length && <button className="secondary-button" onClick={() => toggle('order')}>Edit Initiative</button>}</header>
      {panel === 'order' && <InitiativeForm key={view.actors.map(a => a.id).join('/')} view={view} save={send} busy={busy} cancel={() => setPanel('')} />}
      {ordered(view).map(a => {
        const owned = view.gm || view.owned.includes(a.id)
        const stat = (id: 'health' | 'stamina') => modifiedTotal(sheetUniversalTotal(a.sheet!, id), {id, universal:true}, a.play!.root.effects, conditionCatalogKey)
        const limits = effectiveThresholds(a.play!.root, stat('health'), stat('stamina'), a.sheet, 'display')
        const name = <><SheetThumbnail name={a.name} art={a.sheet?.art}/><span>{a.name}<small>{isEnemy(a.sheet?.sheetType) ? 'Enemy' : 'Character'}{a.play?.root.defeated ? ' · Defeated' : ''}</small></span></>
        return <article key={a.id} className="shared-row" data-current={a.id === view.turn || undefined}>
          <strong aria-label={'Initiative ' + a.initiative} title={'Stamina ' + stamina(a)}>{a.initiative}</strong>
          {owned ? <a className="combat-name" href={base + '/' + a.id}>{name}</a> : <div className="combat-name">{name}</div>}
          {owned && isEnemy(a.sheet?.sheetType) ? <PlayNumber label="Damage Value" value={a.play!.root.damage} disabled={busy}
            onChange={n => void send({type:'play', id:a.id, play:{...a.play!, root:{...a.play!.root, damage:n}}}).catch(() => {})}
            onStep={d => void send({type:'play', id:a.id, play:{...a.play!, root:{...a.play!.root, damage:stepValue(a.play!.root.damage,d)}}}).catch(() => {})}/> :
            <small>Damage <b>{a.play?.root.damage ?? 0}</b></small>}
          <small aria-label="Action Points and Threshold">AP <b>{a.play?.root.ap ?? 0} / {limits.ap ?? '—'}</b></small>
          {owned && <button className="secondary-button" disabled={busy} aria-label={'Remove ' + a.name} onClick={async () => {
            if (await confirmAction('Remove', 'Remove ' + a.name + ' from this encounter?')) void send({type:'remove',id:a.id}).catch(() => {})
          }}>Remove</button>}
        </article>
      })}
      {view.gm && <footer className="sheet-footer"><button className="secondary-button" disabled={busy} onClick={async () => {
        if (await confirmAction('End Shared Encounter','End combat for everyone and remove all encounter copies?')) void send({type:'end'}).catch(() => {})
      }}>End Shared Encounter</button></footer>}
    </>}
  </section>
}
