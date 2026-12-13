import {ZoneList,ZoneSheet} from './EnvironmentalZones'
import {listZones} from '../storage/environment'
import {zonePlay} from '../library/environment'
import {projectedActor} from '../shared/zone-commands'
import { ActionButton } from './ActionButton'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { isId } from '@mutts/core/domain/sheet-validation'
import { resolveCorePlay } from '../library/core'
import { subscribeRoom, cacheView, openByCode, forgetRoom, readRoom, recentRoom, rememberRoom, sendCommand, sharedPath, watchRecentRoom } from '../shared/client'
import { encounterCode, codeHint } from '../shared/encounter-code'
import { applyUpdate } from '../shared/parts'
import type { Update } from '../shared/parts'
import { SharedCombat } from '../shared/context'
import { ordered, stamina } from '../shared/model'
import type { Command, View } from '../shared/model'
import { PlaySheet } from './PlaySheet'
import { CombatRow } from './CombatRow'
import { confirmAction } from './confirm-action'
import { alphabetical } from './alphabetical'

const tracker = '#/library/combat'
type Track = <T>(operation: () => Promise<T>) => Promise<T>
export type TrackerPanel = 'enemies' | 'host' | 'join' | null
export function TrackerHeader({track, panel, onPanel}: {
  track: Track; panel: TrackerPanel; onPanel: (panel: TrackerPanel) => void
}) {
  const [hosting, setHosting] = useState(false)
  const [error, setError] = useState('')
  const hostButton = useRef<HTMLButtonElement>(null)
  const joinButton = useRef<HTMLButtonElement>(null)
  const room = useSyncExternalStore(watchRecentRoom, recentRoom)
  useEffect(() => {
    if (!room) return
    // The older bookmark could also refer to a room this browser only viewed.
    let revision = 0, gm = false
    return subscribeRoom(room, {
      revision: () => revision,
      snapshot: view => {
        cacheView(room, view)
        revision = view.revision
        gm = view.gm
        if (!gm && !view.owned.length) forgetRoom(room)
      },
      update: patch => {
        if (!revision || patch.revision !== revision + 1) return false
        revision = patch.revision
        if (!gm && patch.owned?.length === 0) forgetRoom(room)
        return true
      },
      // A disconnected seat can resume when it comes back online.
      status: () => {}, ended: () => forgetRoom(room),
    })
  }, [room])
  function cancelEntry() {
    if (hosting) return
    onPanel(null)
    setError('')
    const trigger = panel === 'host' ? hostButton : joinButton
    trigger.current?.focus()
  }
  async function enter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (hosting || recentRoom()) return
    const input = String(new FormData(e.currentTarget).get('room') ?? '').trim()
    const creating = panel === 'host'
    // Existing rooms can still be joined with the identifier from their original invitation.
    if (!creating && isId(input)) { window.location.hash = sharedPath + input; return }
    const code = encounterCode(input)
    if (!code) { setError(codeHint); return }
    setHosting(true)
    setError('')
    try { window.location.hash = sharedPath + await track(() => openByCode(code, creating)) }
    catch (e) { setError((e as Error).message) } finally { setHosting(false) }
  }
  return <>
    <header className="page-heading tracker-header">
      <div className="encounter-actions">{room ?
        <button type="button" className="secondary-button" onClick={() => { window.location.hash = sharedPath + room }}>Resume Encounter</button> :
        <>
          <button type="button" className="secondary-button" disabled={hosting} ref={hostButton} aria-expanded={panel === 'host'}
            onClick={() => { setError(''); onPanel(panel === 'host' ? null : 'host') }}>Host Encounter</button>
          <button type="button" className="secondary-button" ref={joinButton} disabled={hosting}
            aria-expanded={panel === 'join'} onClick={() => { setError(''); onPanel(panel === 'join' ? null : 'join') }}>Join Encounter</button>
        </>}

      </div>
    </header>
    {(panel === 'host' || panel === 'join') && !room && <form key={panel} className="panel sheet-fields encounter-join" aria-label={panel === 'host' ? 'Host Encounter' : 'Join Encounter'} onSubmit={enter}
      onKeyDown={e => { if (e.key === 'Escape') cancelEntry() }}>
      <label>Encounter Code<input name="room" autoFocus required readOnly={hosting} autoComplete="off" autoCapitalize="characters" spellCheck={false}
        onChange={() => setError('')} /></label>
      <div className="encounter-actions"><button className="primary-button" disabled={hosting}>{panel === 'host' ? 'Create Encounter' : 'Join'}</button>
        <button type="button" className="secondary-button" disabled={hosting} onClick={cancelEntry}>Cancel</button></div>
    </form>}
    {error && <p className="notice" role="alert">{error}</p>}
  </>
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
  const inviteCode = id.split('~')[0]
  const [rawView, setView] = useState<View | null>(null)
  const view=rawView?.zones ? {...rawView,actors:rawView.actors.map(a=>projectedActor(a,rawView.zones!))} : rawView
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
      const wasMember = latest.current?.gm || latest.current?.owned.length
      cacheView(id, data)
      latest.current = data
      setView(data)
      if (!data.gm && !data.owned.length) forgetRoom(id)
      else if (!wasMember) rememberRoom(id)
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
    ended: () => { ended.current = true; latest.current = null; setView(null); forgetRoom(id); setConnection('This encounter has ended or is unavailable.') },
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
  const zone=actorId==='environment'?view?.zones?.find(z=>z.id===section):undefined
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
  const sheetForm = <form className="combat-add panel" onSubmit={add}>
    <label>{panel === 'enemy' ? 'Enemy Sheet' : 'Character'}<select name="sheet" required>{choices.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Initiative<input type="number" name="initiative" required defaultValue={0} /></label>
    {panel === 'enemy' && <label>Quantity<input type="number" name="quantity" min={1} max={30} required defaultValue={1} /></label>}
    <div className="combat-add-actions"><button disabled={busy || !choices.length} className="primary-button">{panel === 'enemy' ? 'Add to Combat' : 'Join Encounter'}</button>
    <button type="button" className="secondary-button" onClick={() => setPanel('')}>Cancel</button></div>
    {!choices.length && <small>Create or import a sheet in your library first.</small>}
  </form>
  return <section className="combat-tracker shared-tracker" aria-label="Shared Combat Tracker">
    <a className="back-link" href={actorId ? (independent ? base + '/' + actorId + '/independents' : base) : tracker}>← {actorId ? (independent ? actor?.name : 'Shared Encounter') : 'Local Tracker'}</a>
    {connection && <p className="notice" role="status">{connection}</p>}{error && <p role="alert" className="notice">{error}</p>}
    {!view ? !connection && <p role="status">Opening shared encounter…</p> : zone ? <ZoneSheet key={zone.id} zone={zone} rows={view.actors} editable={view.gm} save={z=>send({type:'zone',zone:z})}/> : actorId ?
      canEdit && actor && (section !== 'independent' || independent?.function === 'Independent') ?
        <SharedCombat.Provider value={{view, send}}><PlaySheet temporary
          transfer={{roster:view.actors.filter(a=>view.gm||view.owned.includes(a.id)),submit:(skill,to,pay)=>send({type:'transfer',id:actor.id,skill,to:to.id,recipientPays:pay})}}
          character={actor} independent={independent?.function === 'Independent' ? independent : undefined}
          path={base + '/' + actorId + (independent ? '/independent/' + child : '')} screen={independent ? tab : section}
          onChange={async (change, revision) => {
            if (revision !== undefined && revision !== actor.revision) throw new Error('Review the current sheet and try again.')
            await send({type:'play', id:actor.id, play:zonePlay(change(resolveCorePlay(actor.play ?? emptyPlay(), actor.sheet!)),[])})
          }} /></SharedCombat.Provider> : <p>This combat sheet is unavailable to this seat.</p> :
    <>
      <header className="page-heading tracker-header"><div className="encounter-actions">
        {view.gm ? <>
          <button className="secondary-button" onClick={() => toggle('invite')}>Invite Players</button>

        </> : !view.actors.some(a => view.owned.includes(a.id) && !isEnemy(a.sheet?.sheetType)) &&
          <button className="secondary-button" onClick={() => toggle('character')}>Join</button>}
      </div></header>
      {panel === 'invite' && <div className="panel shared-actions"><label>Encounter Code<input readOnly value={inviteCode} onFocus={e => e.currentTarget.select()} /></label>
        <ActionButton icon={copied ? 'Check' : 'Copy'} label="Copy Code" onClick={async () => { try { await navigator.clipboard.writeText(inviteCode); setCopied(true) }
          catch {setError('Select and copy the encounter code.')} }} /><span role="status">{copied ? 'Copied' : ''}</span></div>}
      {panel === 'character' && sheetForm}
      <ZoneList loadLibrary={listZones} zones={view.zones??[]} rows={view.actors} editable={view.gm} href={base+'/environment/'} save={z=>send({type:'zone',zone:z})}/>
      <section className="panel shared-turn"><div><small>Round {view.round} · {view.round === 1 ? 'Deployment' : view.round === 2 ? 'Surprise' : 'Normal Round'}</small>
        <h3>{current ? current.name + '’s Turn' : 'Ready for Deployment'}</h3></div>
        {view.gm && <button className="primary-button" disabled={!view.actors.length || busy} onClick={() => void send({type:'advance'}).catch(() => {})}>{current ? 'Next Turn' : 'Start Combat'}</button>}</section>
      <header className="page-heading"><h3>Initiative Order</h3>{view.gm && !!view.actors.length && <ActionButton icon="Build" label="Edit Initiative" aria-expanded={panel === 'order'} onClick={() => toggle('order')} />}</header>
      {panel === 'order' && <InitiativeForm key={view.actors.map(a => a.id).join('/')} view={view} save={send} busy={busy} cancel={() => setPanel('')} />}
      {ordered(view).map(a => {
        const owned = view.gm || view.owned.includes(a.id)
        return <CombatRow key={a.id} row={a} zone={{zones:view.zones??[], position:a.position, move:owned ? n=>send({type:'position',id:a.id,position:n??null}) : undefined}} href={owned ? base + '/' + a.id : undefined} busy={busy}
          initiative={{value:a.initiative, stamina:stamina(a)}} current={a.id === view.turn}
          change={owned ? change => send({type:'play', id:a.id, play:zonePlay(change(a.play ?? emptyPlay()),[])}) : undefined}
          onRemove={owned ? async () => {
            if (await confirmAction('Remove', 'Remove ' + a.name + ' from this encounter?')) void send({type:'remove',id:a.id}).catch(() => {})
          } : undefined} />
      })}
      {view.gm && <footer className="sheet-footer encounter-footer"><button className="secondary-button" disabled={busy} onClick={async () => {
        if (await confirmAction('End Shared Encounter','End combat for everyone and remove all encounter copies?')) void send({type:'end'}).catch(() => {})
      }}>End Shared Encounter</button><button className="primary-button" aria-expanded={panel === 'enemy'} disabled={busy} onClick={()=>toggle('enemy')}>Add Enemies</button></footer>}
      {view.gm && panel === 'enemy' && sheetForm}
    </>}
  </section>
}
