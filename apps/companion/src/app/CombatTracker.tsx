import {hasUnresolved} from '../library/combat-copy'
import { useFlawNotices } from './FlawEvents'
import {Reactions} from './Reactions'
import {TrackedTurn} from './TrackedTurn'
import {TurnControls} from './TurnControls'
import type {Advance,TaskCommand} from '../shared/turn-review'
import type {OrderCommand} from '../shared/model'
import {ordered,stamina} from '../shared/model'
import {SheetDialog} from './SheetDialog'
import {Check} from './Check'
import {cleanupParticipants} from '../storage/combat'
import { AddParticipants } from './AddParticipants'
import { saveTransfer } from '../storage/transfer'
import {ZoneList,ZoneSheet,zoneLibraryHref,type ZoneAction} from './EnvironmentalZones'
import {listZones,saveZone} from '../storage/environment'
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
import { localOrder,advanceLocal, addToCombat, notifyCombat, endCombat, listCombat, removeFromCombat } from '../storage/combat'
import type { CombatParticipant } from '../storage/combat'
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

type TrackerProps = { updateLibrary:(rows:Character[])=>void; path: string; library: Character[]; track: TrackSave; onZoneAction: ZoneAction }

export function CombatTracker({ path, library, track, updateLibrary, onZoneAction }: TrackerProps) {
  if (path.startsWith(sharedPath)) {
    const [id, ...segments] = path.slice(sharedPath.length).split('/')
    return <SharedTracker updateLibrary={updateLibrary} key={id} id={id} segments={segments} library={library} track={track} />
  }
  return <LocalTracker updateLibrary={updateLibrary} onZoneAction={onZoneAction} path={path} library={library} track={track} />
}

function LocalTracker({ path, library, track, updateLibrary, onZoneAction }: TrackerProps) {
  const [rows, setRows] = useState<CombatParticipant[] | null>(null)
  useFlawNotices(rows)
  const [review,setReview]=useState<{participants:CombatParticipant[];active:EnvironmentalZone[];selected:string[]}>()
  const [zones,setZones]=useState<EnvironmentalZone[]>([])
  const [panel, setPanel] = useState<TrackerPanel>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef(0)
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
  const order=localOrder(rows??[],zones)
  const {actors,round,turn}=order
  const sorted=!!turn||rows?.some(r=>r.initiative!==undefined)
  async function advance(command:OrderCommand|Advance|TaskCommand){
    if(!rows||busy)throw new Error('Wait for the tracker to finish saving.')
    setBusy(true)
    try{await persist(()=>advanceLocal(rows,command))}
    finally{setBusy(false)}
  }
  if (path.startsWith(zoneLibraryHref + '/')) {
    const id = path.slice(zoneLibraryHref.length + 1)
    const zone = zones.find(z=>z.id===id)
    const save = (z: EnvironmentalZone) => persist(()=>saveZone(z))
    return <>{error && <p role="alert">{error}</p>}
      {turn&&round>1&&<Reactions zones={zones} actors={actors} round={round} send={advance} edit={(a,o)=>(change,revision,recipient)=>edit(a as CombatParticipant,change,revision,o,recipient)}/>}
    {id && <a className="back-link" href={zoneLibraryHref}>← Environmental Zones</a>}
      {!rows ? <p role="status">Opening Environmental Zones…</p>  :
        zone ? <ZoneSheet onLibraryAction={onZoneAction} key={zone.id} zone={zone} rows={zone.active ? rows : []} save={save}/> : <p role="status">This Environmental Zone could not be found.</p>}
    </>
  }
  const [, id, section, owner, childTab] = path.slice(combatHref.length).split('/')
  const zone=id==='environment'?zones.find(z=>z.id===section):undefined
  const row = rows?.find(row => row.id === id)
  const independent = section === 'independent' ? row?.sheet?.skills.find((skill): skill is IndependentSkill =>
    skill.id === owner && skill.function === 'Independent') : undefined
  const edit = (participant: CombatParticipant, change: Parameters<ChangePlay>[0], revision?: number, owner?: string, recipient?: CombatPlayChange) =>
    persist(() => savePlay(participant.id, owner, change, revision, combatStore, recipient))
  function returned(records:Character[]){
    updateLibrary(records)
    if(records.some(r=>r.name.endsWith('(Combat Recovery)')))setError('The original sheet was missing or had conflicting edits. Combat progress was saved separately as Combat Recovery.')
  }
  async function remove(participant: CombatParticipant) {
    if (!await confirmAction('Remove', `Remove ${participant.name} from combat?`)) return
    setBusy(true)
    try { await persist(async () => returned(await removeFromCombat(participant))) }
    catch { /* persist displays the storage error */ } finally { setBusy(false) }
  }
  const base = combatHref + '/' + id
  return <>
    {error && <p className="notice" role="alert">{error}</p>}
    {turn&&round>1&&<Reactions zones={zones} actors={actors} round={round} send={advance} edit={(a,o)=>(change,revision,recipient)=>edit(a as CombatParticipant,change,revision,o,recipient)}/>}
    {id && <a className="back-link" href={independent ? base + '/independents' : combatHref}>← {independent ? row?.name : 'Combat Tracker'}</a>}
    {!rows ? <p role="status">Opening encounter…</p> : zone ? <ZoneSheet onLibraryAction={onZoneAction} key={zone.id} zone={zone} rows={rows} save={z=>persist(()=>saveZone(z))}/> : id ?
      row && (section !== 'independent' || independent) ? <TrackedTurn.Provider value={{actor:actors.find(a=>a.id===row.id)!,turn,round,send:advance,edit:(a,o)=>(change,revision,recipient)=>edit(a as CombatParticipant,change,revision,o,recipient)}}><PlaySheet temporary
        transfer={{roster:rows,saved:key=>library.some(s=>s.id===rows.find(r=>r.id===key)?.sourceId),
          submit:offer=>persist(async()=>updateLibrary(await saveTransfer(row,rows.find(r=>r.id===offer.to)!,offer,true,library)))}} key={independent?.id ?? id} character={row}
        path={independent ? base + '/independent/' + independent.id : base} independent={independent}
        screen={independent ? childTab : section} onChange={(change, revision, recipient) => edit(row, change, revision, independent?.id, recipient)} /></TrackedTurn.Provider> :
        <p role="status">This combat sheet is no longer in the encounter.</p> :
      <section className="combat-tracker" aria-label="Combat Tracker">
        <TrackerHeader track={track} panel={panel} onPanel={setPanel} />
        <ZoneList rows={rows} zones={zones} save={z=>persist(()=>saveZone(z))}/>
        {!!rows.length&&<TurnControls areas={zones} round={round} turn={turn} actors={actors} busy={busy} send={advance} edit={(a,o)=>(change,revision,recipient)=>edit(a as CombatParticipant,change,revision,o,recipient)}/>}
        <div className="combat-count"><strong>Encounter</strong><span>{rows.length} {rows.length === 1 ? 'Participant' : 'Participants'}</span></div>
        {(sorted?ordered({actors}):actors).map(row => <CombatRow tracked={turn?{actor:actors.find(a=>a.id===row.id)!,turn,round,busy,send:advance,areas:zones}:undefined} current={row.id===turn} initiative={sorted?{value:row.pendingInitiative?null:row.initiative,stamina:stamina(row)}:undefined} key={row.id} row={row} zone={{zones, position:turn?row.position:undefined}} href={combatHref + '/' + row.id} busy={busy} onRemove={() => remove(row)} change={change => edit(row, change)} />)}
        {!rows.length && <p className="sheet-note">{library.length ? 'No participants in this encounter.' : 'Create or import a Character or Enemy Sheet to start an encounter.'}</p>}
        <AddParticipants library={library} present={rows.filter(a => !isEnemy(a.sheet?.sheetType)).map(a => a.sourceId)}
          busy={busy} panel={panel} select={setPanel} add={async (source, count) => {
            setBusy(true)
            try { await persist(() => addToCombat(source, count)) }
            finally { setBusy(false) }
          }}>
          {(!!rows.length || zones.some(z=>z.active)) && <button className="secondary-button" disabled={busy}
            onClick={()=>setReview({participants:rows,active:zones.filter(z=>z.active),selected:rows.map(r=>r.id)})}>End Scene/Combat</button>}
        </AddParticipants>
        {review && <SheetDialog caption="Combat Tracker" title="End Scene/Combat" busy={busy} onClose={()=>setReview(undefined)}>
          {!!review.participants.length && <>
            <h3>Review Cleanup</h3>
            <p className="sheet-note">Reset AP, temporary effects and scene counters on selected combat copies. Keep the encounter open.</p>
            <div className="scene-selection">{review.participants.map(row=><Check key={row.id} label={row.name} caption={row.name}
              checked={review.selected.includes(row.id)} disabled={busy} onChange={checked=>setReview({...review,
                selected:checked?[...review.selected,row.id]:review.selected.filter(id=>id!==row.id)})}/>)}</div>
            <button type="button" className="secondary-button" disabled={busy||!review.selected.length} onClick={async()=>{
              setBusy(true)
              try {await persist(()=>cleanupParticipants(review.participants.filter(row=>review.selected.includes(row.id))))}
              catch { /* persist reports stale copies */ }
              finally {setBusy(false);setReview(undefined)}
            }}>Resolve All Selected</button>
          </>}
          {review.participants.some(r=>review.selected.includes(r.id)&&(hasUnresolved(r.play)||r.review?.former?.length)) &&
            <p role="alert">Unresolved Skills and effects will be lost.</p>}
          <p className="sheet-note pending-footer">Ending combat saves Character progress after cleanup, removes encounter copies and deactivates the Zones.</p>
          <div className="condition-actions">
            <button type="button" className="secondary-button" disabled={busy} onClick={()=>setReview(undefined)}>Cancel</button>
            <button type="button" className="primary-button" disabled={busy || review.selected.length!==review.participants.length} onClick={async()=>{
              setBusy(true)
              try {await persist(async()=>returned(await endCombat(review.participants,review.active)));setPanel(null)}
              catch { /* persist reports stale copies */ }
              finally {setBusy(false);setReview(undefined)}
            }}>Confirm</button>
          </div>
        </SheetDialog>}
      </section>}
  </>
}
