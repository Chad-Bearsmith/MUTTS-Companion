import {hostedElsewhere,joinOnce} from '../storage/combat-return'
import {isEnemy} from '@mutts/core/domain/sheet-type'
import {CombatSync,useCombatRoute} from './CombatSync'
import {PlayNotice} from './PlayNotice'
import { EntryContext } from './entry-context'
import { EntryActions } from './EntryLibrary'
import { entryKind, editorRecord, newEntry, type SavedEntry } from '../domain/saved-entries'
import { addEntries, changeEntry, listEntries } from '../storage/saved-entries'
import { copyEntries, type BuildEntry, type EntryKind } from '@mutts/core/library/item-exchange'
import { flushSync } from 'react-dom'
import { saveTransfer } from '../storage/transfer'
import type { SheetIdentity } from '../storage/characters'
import { AppearanceControl } from './AppearanceControl'
import { listZones, changeZone, saveZone } from '../storage/environment'
import { newZone, type EnvironmentalZone } from '../library/environment'
import { ZoneActions, zoneLibraryHref } from './EnvironmentalZones'
import { LibraryTree } from './LibraryTree'
import { listFolders, saveOrganization } from '../storage/library-folders'
import type { LibraryFolder } from '../domain/library-folders'
import { sheetTypeName, sheetTypePlural, sheetTypeKey } from '@mutts/core/domain/sheet-type'
import { libraryHref, sheetTypes as types } from './sheet-types'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { SessionChange } from '../library/session-improvement'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, IndependentSkill } from '@mutts/core/domain/sheet'
import { CharacterChangedError, createCharacter, deleteCharacter, duplicateCharacter, getCharacter, listCharacters, saveCharacter, saveIdentity, savePlay } from '../storage/characters'
import { notifyCombat } from '../storage/combat'
import { SheetIcon } from './SheetIcon'
import { Backups } from './Backups'
import { restoreBackup } from '../storage/backup-library'
import { CharacterActions } from './CharacterActions'
import { AddToCombat, CombatTracker, combatHref } from './CombatTracker'
import { PlaySheet } from './PlaySheet'
import { ReferenceDesk, systemPages } from './SystemReference'
import { BuildLoadBoundary } from './BuildLoadBoundary'
import { useCompanionRoute } from './use-companion-route'
import { OfflineStatus } from './OfflineStatus'
import { InstallApp } from './InstallApp'

const SrdReader = lazy(() => import('./SrdReader'))
const BuildSheet = lazy(() => import('./BuildSheet').then(({ BuildSheet }) => ({ default: BuildSheet })))
const characterRoute = '#/character/'

function navigate(hash: string) {
  window.location.hash = hash
}

export function App() {
  const [characters, setCharacters] = useState<Character[] | null>(null)
  const [savedEntries, setSavedEntries] = useState<SavedEntry[]>([])
  const [zones, setZones] = useState<EnvironmentalZone[]>([])
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [organizing, setOrganizing] = useState(false)
  const [libraryWrite, setLibraryWrite] = useState<'create' | 'restore' | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [sheetDirty, setSheetDirty] = useState(false)
  const flushBuildRef = useRef<null | ((leaving?: boolean) => Promise<boolean>)>(null)
  const draftPending = useRef(false)
  const pendingSaves = useRef(0)
  const onDirtyChange = useCallback((dirty: boolean) => {
    draftPending.current = dirty
    setSheetDirty(dirty)
  }, [])
  const updateBlockReason = useCallback(() => {
    if (pendingSaves.current) return 'A save is in progress. Try again once it finishes.'
    if (draftPending.current) return 'Finish the pending changes before updating.'
    return null
  }, [])
  useEffect(() => {
    function protectWrite(event: BeforeUnloadEvent) {
      if (pendingSaves.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', protectWrite)
    return () => window.removeEventListener('beforeunload', protectWrite)
  }, [])
  const currentRoute = useCompanionRoute(draftPending, flushBuildRef)
  const [pageHash, query] = currentRoute.hash.split('?')
  const params = new URLSearchParams(query)
  const srd = /^#\/srd(?:\/[a-z0-9-]+){0,2}$/.test(pageHash)
  const reader = params.get('reader')
  const srdHref = srd ? currentRoute.hash : reader && /^[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(reader) ? '#/srd/' + reader : '#/srd'
  const systemPage = systemPages.find(({ href }) => href === pageHash)?.href
  const hash = currentRoute.lookupFrom?.hash ?? currentRoute.hash
  const combatList = hash === combatHref
  const entryRoute = hash.match(/^#\/library\/(skills|flaws)(?:\/([^/]+)(\/independent)?)?$/)
  const kind = entryRoute?.[1] as EntryKind | undefined
  const savedId = entryRoute?.[2]
  const entryPage = '#/library/' + kind
  const saved = savedId && savedEntries.find(row=>row.id===savedId && entryKind(row.entry)===kind)
  const editingChildren = !!entryRoute?.[3]
  const zoneLibrary = hash === zoneLibraryHref
  const zoneSheet = hash.startsWith(zoneLibraryHref + '/')
  const combatSheet = hash.startsWith(combatHref + '/')
  const encounterHref = hash.match(/^(#\/library\/combat\/shared\/[^/]+)/)?.[1] ?? combatHref
  const [activeId, route, independentId, independentMode, independentEntry] =
    hash.startsWith(characterRoute) ? hash.slice(characterRoute.length).split('/') : ['', '']
  const isIndependentRoute = route === 'independent'
  const entryId = isIndependentRoute ? independentEntry : independentId
  const editing = isIndependentRoute ? independentMode === 'build' : route === 'build'
  const libraryKey = kind ?? (zoneLibrary ? 'environment' : [...types].find(([, type]) => libraryHref(type) === hash)?.[0] ?? 'character')
  const libraryType = combatList || combatSheet ? 'enemy' : types.get(libraryKey)
  const sheetHref = kind ? entryPage : activeId || zoneLibrary || zoneSheet || (currentRoute.lookupFrom && !combatList && !combatSheet)
    ? hash : libraryHref(libraryType)
  const libraryName = kind ? (kind==='skills'?'Skill':'Flaw') : zoneLibrary ? 'Environmental Zone' : sheetTypeName(libraryType)
  const active = characters?.find((character) => character.id === activeId)
  useCombatRoute(active && !isEnemy(active.sheet?.sheetType) ? activeId : '', hash)
  const independent = isIndependentRoute ? active?.sheet?.skills.find((skill): skill is IndependentSkill =>
    skill.id === independentId && skill.function === 'Independent',
  ) : undefined
  const characterPath = characterRoute + activeId
  const sheetPath = independent ? `${characterPath}/independent/${independent.id}` : characterPath
  async function editIdentity(original: SheetIdentity, draft: SheetIdentity, revision?: number) {
    const saved = await changeLibrary(() => saveIdentity(activeId, independent?.id, original, draft, revision))
    updateLibrary([saved])
    return saved
  }
  const canOpen = !!active && (!isIndependentRoute || !!independent)
  const heading = useRef<HTMLElement>(null)
  const ready = characters !== null || loadError
  const pageTitle = activeId ? independent?.name ?? (isIndependentRoute ? 'Independent Skill' : active?.name ?? 'Character')
      : loadError ? 'Library Unavailable' : null

  useEffect(() => {
    let disposed = false
    Promise.all([listCharacters(), listFolders(), listZones(), listEntries()]).then(
      ([records, folders, savedZones, savedRows]) => { if (!disposed) { setCharacters(records); setFolders(folders); setZones(savedZones); setSavedEntries(savedRows) } },
      () => { if (!disposed) setLoadError(true) },
    )
    return () => { disposed = true }
  }, [loadAttempt])

  useEffect(() => {
    let mounted = true
    async function refresh() {
      try {
        const [records, groups, rows] = await Promise.all([listZones(), listFolders(), listEntries()])
        if (mounted) {setZones(records); setFolders(groups); setSavedEntries(rows)}
      } catch { if (mounted) setLoadError(true) }
    }
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mutts-combat') : null
    function combatChange(){
      void refresh()
      void listCharacters().then(records=>{if(mounted)updateLibrary(records)})
    }
    window.addEventListener('mutts-combat-library',combatChange)
    channel?.addEventListener('message', combatChange)
    window.addEventListener('focus', refresh)
    return () => {mounted=false; window.removeEventListener('mutts-combat-library',combatChange); channel?.close(); window.removeEventListener('focus',refresh)}
  }, [])

  const atImporter = pageHash === '#/library/import'
  useEffect(() => {
    if (ready && atImporter) document.getElementById('txt-files')?.focus()
    else if (srd) document.getElementById('srd-page')?.focus({ preventScroll: true })
    else if (systemPage) document.querySelector<HTMLAnchorElement>('nav[aria-label="Reference"] a[aria-current="page"]')?.focus({ preventScroll: true })
    else if (ready) heading.current?.focus()
  }, [activeId, independentId, systemPage, srd, editing, ready, atImporter, combatList, combatSheet])

  function updateLibrary(records: Character[]) {
    setCharacters((current) => {
      const merged = new Map(current?.map((record) => [record.id, record]))
      for (const record of records) {
        if ((merged.get(record.id)?.revision ?? 0) <= record.revision) merged.set(record.id, record)
      }
      return [...merged.values()]
    })
  }

  async function addZone(source: EnvironmentalZone) {
    await trackSave(() => saveZone({...source, active:false}))
    setZones(await listZones())
    notifyCombat()
    navigate(zoneLibraryHref + '/' + source.id)
  }

  async function zoneAction(zone: EnvironmentalZone, action: 'delete' | 'duplicate') {
    try {
      const copy = await trackSave(()=>changeZone(zone,action))
      notifyCombat()
      if (copy) navigate(zoneLibraryHref + '/' + copy.id)
      else if (zoneSheet) navigate(zoneLibraryHref)
      else if (hash.startsWith(combatHref + '/environment/')) navigate(combatHref)
    } finally {setZones(await listZones())}
  }

  async function addSaved(entries: BuildEntry[]) {
    const rows = await changeLibrary(()=>addEntries(entries))
    setSavedEntries(current=>[...new Map([...current,...rows].map(row=>[row.id,row])).values()])
  }

  async function entryAction(row: SavedEntry, action: 'duplicate' | 'delete') {
    if (action==='duplicate') {
      const copy = copyEntries([row.entry],()=>crypto.randomUUID())[entryKind(row.entry)][0]
      copy.name += ' (copy)'
      await addSaved([copy])
      navigate(entryPage+'/'+copy.id)
    } else {
      await changeLibrary(()=>changeEntry(row.id,row.revision))
      setSavedEntries(current=>current.filter(r=>r.id!==row.id))
      if (savedId) navigate(entryPage)
    }
  }

  async function saveEntry(base: Character, _name: string, sheet: CharacterSheet) {
    const entry = sheet.skills[0] ?? sheet.flaws[0]
    if (!entry) throw new Error('Missing Skill or Flaw.')
    const next = await trackSave(()=>changeEntry(base.id,base.revision,entry))
    if (!next) throw new Error('Could not save the entry.')
    setSavedEntries(current=>current.map(row=>row.id===next.id?next:row))
    return editorRecord(next,savedEntries)
  }

  async function add(name: string) {
    if (organizing || libraryWrite) return
    setLibraryWrite('create')
    try {
      if (kind) {
        const entry = newEntry(kind,name)
        await addSaved([entry])
        navigate(entryPage+'/'+entry.id)
        return
      }
      if (zoneLibrary) {
        await addZone(newZone(name))
        return
      }
      const record = await trackSave(() => createCharacter(name, libraryType))
      updateLibrary([record])
      navigate(characterRoute + record.id + '/build')
      // Browsers may decline this request. Local saves still work.
      void navigator.storage?.persist?.().catch(() => {})
    } finally {
      setLibraryWrite(null)
    }
  }

  async function trackSave<T>(operation: () => Promise<T>): Promise<T> {
    pendingSaves.current += 1
    try {
      return await operation()
    } finally {
      pendingSaves.current -= 1
    }
  }

  async function changeLibrary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await trackSave(operation)
    } catch (error) {
      if (error instanceof CharacterChangedError) {
        try {
          const [records, folders, savedZones, savedRows] = await Promise.all([listCharacters(), listFolders(), listZones(), listEntries()])
          setCharacters(records)
          setFolders(folders)
          setZones(savedZones)
          setSavedEntries(savedRows)
        } catch {
          // Preserve the current view if refreshing the library fails.
        }
      }
      throw error
    }
  }

  async function save(record: Character, name: string, sheet: CharacterSheet, play?: PlayState) {
    const saved = await trackSave(() => saveCharacter(record, name, sheet, play))
    updateLibrary([saved])
    return saved
  }

  async function finishSession(record: Character, apply: SessionChange) {
    const { sheet, play } = apply(record.sheet ?? emptySheet(), record.play ?? emptyPlay())
    const updated = await changeLibrary(() => saveCharacter(record, record.name, sheet, play))
    updateLibrary([updated])
    return updated
  }

  async function reloadBuild(record: Character) {
    const saved = await getCharacter(record.id)
    // Unmount a deleted sheet before routing so its conflict guard cannot veto recovery.
    if (!saved) {
      flushSync(() => setCharacters(current => current?.filter(sheet => sheet.id !== record.id) ?? []))
      navigate(libraryHref(record.sheet?.sheetType))
      return
    }
    if (independentId && isIndependentRoute && !saved.sheet?.skills.some(skill => skill.id === independentId && skill.function === 'Independent')) {
      flushSync(() => updateLibrary([saved]))
      navigate(characterPath)
      return
    }
    updateLibrary([saved])
    return saved
  }

  async function duplicate(record: Character) {
    const copy = await changeLibrary(() => duplicateCharacter(record))
    updateLibrary([copy])
    navigate(characterRoute + copy.id)
  }

  async function remove(record: Character) {
    const id = await changeLibrary(() => deleteCharacter(record))
    setCharacters((current) => current?.filter((character) => character.id !== id) ?? [])
    navigate(libraryHref(record.sheet?.sheetType))
  }

  const enemyAction = active && <AddToCombat source={active} disabled={sheetDirty} track={changeLibrary} />
  const hasRecords = !!characters?.length || savedEntries.length>0 || folders.length > 0 || zones.length > 0
  const libraryTabs = characters && !loadError && !srd && !systemPage && !activeId && !savedId && !(combatList || combatSheet || zoneSheet) && (
    <nav className="system-nav library-tabs" aria-label="Sheet libraries">
      {[...types].map(([key, type]) => <a key={key} className="secondary-button" href={libraryHref(type)}
        aria-label={sheetTypePlural(type)} aria-current={!zoneLibrary && libraryKey === key ? 'page' : undefined}>
        {sheetTypePlural(type)} <small className="tab-count">{characters.filter(({ sheet }) => sheetTypeKey(sheet?.sheetType) === key).length}</small></a>)}
      {(['skills','flaws'] as const).map(tab=>{
        const label = tab==='skills'?'Skills':'Flaws'
        return <a key={tab} className="secondary-button" href={'#/library/'+tab} aria-label={label} aria-current={kind===tab?'page':undefined}>
          {label} <small className="tab-count">{savedEntries.filter(row=>entryKind(row.entry)===tab).length}</small></a>
      })}
      <a className="secondary-button" href={zoneLibraryHref} aria-label="Environmental Zones" aria-current={zoneLibrary ? 'page' : undefined}>Environmental Zones <small className="tab-count">{zones.length}</small></a>
    </nav>
  )
  return (
    <>
      <header className="site-header desktop-page">
        <div className="header-inner desktop-inset">
          <div className="brand">
            <img src="./icon-192.png" width="40" height="40" alt="" />
            <span>MUTTS<span className="brand-secondary"> Companion</span></span>
          </div>
          <AppearanceControl />
          <InstallApp hasRecords={hasRecords} />
          <OfflineStatus updateBlockReason={updateBlockReason} />
        </div>
        <nav className="app-nav" aria-label="Companion">
          <div className="desktop-inset">{[
            { href: sheetHref, label: 'Sheets', icon: 'Library', active: !systemPage && !srd && !combatList && !combatSheet },
            { href: combatSheet && (srd || systemPage) ? hash : encounterHref, label: 'Combat', accessibleName: 'Combat Tracker', icon: 'Combat', active: !systemPage && !srd && (combatList || combatSheet) },
            { href: systemPage ? currentRoute.hash : currentRoute.lastReferencePage, label: 'Reference', icon: 'Search', active: !!systemPage },
            { href: srdHref, label: 'Rulebook', icon: 'Expertise', active: srd },
          ].map(item => <a key={item.href} href={item.href} aria-label={item.accessibleName} aria-current={item.active ? 'location' : undefined}>
            <SheetIcon name={item.icon} />{item.label}</a>)}</div>
        </nav>
      </header>
      {libraryTabs && <div className="section-band app-desk desktop-page">{libraryTabs}</div>}
      {systemPage && <ReferenceDesk page={systemPage} params={params} />}
      {srd && <Suspense fallback={<p role="status">Opening Rulebook…</p>}><SrdReader hash={currentRoute.hash} /></Suspense>}
      <CombatSync hash={hash}/><PlayNotice/>
      <EntryContext.Provider value={{saved:savedEntries,folders,add:addSaved}}>
      <main hidden={Boolean(systemPage) || srd} className={savedId || canOpen || combatSheet || zoneSheet ? "layout sheet-desk desktop-page desktop-inset" : "layout app-desk desktop-page desktop-inset"}>
        {activeId && ready && (
          <a href={isIndependentRoute && active ? characterPath : libraryHref(active?.sheet?.sheetType)} className="back-link">
            {isIndependentRoute && active ? `← ${active.name}` : `← ${sheetTypePlural(active?.sheet?.sheetType)}`}
          </a>
        )}
        {pageTitle && !canOpen && <h1
          ref={(node) => { heading.current = node }} tabIndex={-1}>{pageTitle}</h1>}

        {loadError ? (
          <div className="panel">
            <p role="alert">Could not open local storage on this device.</p>
            <button className="primary-button" onClick={() => {
              setLoadError(false)
              setLoadAttempt((attempt) => attempt + 1)
            }}>Try again</button>
          </div>
        ) : !characters ? (
          <p role="status">Opening character library…</p>
        ) : combatSheet || zoneSheet ? (
          <CombatTracker updateLibrary={updateLibrary} onZoneAction={zoneAction} path={hash} library={characters} track={trackSave} />
        ) : savedId ? (
          saved && (!editingChildren || ('function' in saved.entry && saved.entry.function==='Independent')) ?
          <div className="entry-editor">
            <a className="back-link" href={editingChildren?entryPage+'/'+saved.id:entryPage}>← {editingChildren?saved.name:libraryName+'s'}</a>
            {!editingChildren && <h1>{libraryName} Editor</h1>}
            <BuildLoadBoundary key={hash} updateBlockReason={updateBlockReason}><Suspense fallback={<p role="status">Opening Editor…</p>}>
              <BuildSheet libraryEntry entryActions={<footer className="sheet-footer"><EntryActions row={saved} dirty={sheetDirty} onAction={entryAction}/></footer>} path={entryPage+'/'+saved.id} character={editorRecord(saved,savedEntries)}
                independentId={editingChildren?saved.id:undefined} entryId={editingChildren?undefined:saved.id}
                onIdentity={editIdentity} onFinish={finishSession} onSave={saveEntry} onDirtyChange={onDirtyChange}
                flushBuildRef={flushBuildRef} doneHref={editingChildren?entryPage+'/'+saved.id:entryPage}
                onReload={async base=>{
                  const rows=await listEntries()
                  setSavedEntries(rows)
                  const fresh=rows.find(row=>row.id===base.id)
                  return fresh && editorRecord(fresh,rows)
                }} onNavigate={navigate} />
            </Suspense></BuildLoadBoundary>
          </div> : <p role="status">This entry could not be found. <a href={entryPage}>Return to {libraryName}s</a></p>
        ) : active && canOpen ? (
          editing ? (
            <BuildLoadBoundary key={sheetPath} updateBlockReason={updateBlockReason}><Suspense fallback={<p role="status">Opening Build…</p>}>
              <BuildSheet independentEditor={independent ? characterPath + '/build/' + independent.id : undefined} enemyAction={enemyAction} key={sheetPath} path={sheetPath} entryId={entryId} character={active} independentId={independent?.id}
                onIdentity={editIdentity} onFinish={finishSession} onSave={save} onDirtyChange={onDirtyChange}
                flushBuildRef={flushBuildRef} doneHref={currentRoute.editFrom?.hash ?? sheetPath + '/build'}
                onReload={reloadBuild} onNavigate={navigate} />
            </Suspense></BuildLoadBoundary>
          ) : (
            <>
              <PlaySheet transfer={{roster:characters,submit:async offer=>{
                updateLibrary(await changeLibrary(()=>saveTransfer(active,characters.find(c=>c.id===offer.to)!,offer,false)))
              }}} enemyAction={enemyAction} key={sheetPath} independent={independent} path={sheetPath} screen={isIndependentRoute ? independentMode : route} character={active}
                onIdentity={async (original, draft) => { await editIdentity(original, draft) }}
                onChange={async (change: (state: PlayState) => PlayState, expectedRevision, recipient, sceneEnded) => {
                  updateLibrary([await changeLibrary(() => joinOnce(active.id,async()=>{
                    if(hostedElsewhere(active.id))throw new CharacterChangedError('Use this Character from the Combat Tracker.')
                    return savePlay(active.id, independent?.id, change, expectedRevision, undefined, recipient, sceneEnded)
                  }))])
                  if (recipient) notifyCombat()
                }}
              />
            </>
          )
        ) : activeId ? (
          <p role="status">{active && isIndependentRoute
            ? 'This Independent Skill could not be found.'
            : 'This character could not be found on this device.'}</p>
        ) : (
          <>
            <h1 className="visually-hidden" tabIndex={-1} ref={node => { heading.current = node }}>{combatList ? 'Combat' : 'Sheet Library'}</h1>
            {combatList ? <CombatTracker updateLibrary={updateLibrary} onZoneAction={zoneAction} path={hash} library={characters} track={trackSave} /> : <div className="library-workspace">
              <LibraryTree key={libraryKey} tab={libraryKey} sheets={kind ? savedEntries : zoneLibrary ? zones : characters} folders={folders}
                sheetLabel={libraryName} onCreateSheet={add}
                sheetActions={sheet => 'entry' in sheet ? <EntryActions row={sheet} onAction={entryAction} /> : 'coverage' in sheet ? <ZoneActions zone={sheet} onAction={zoneAction} /> : <CharacterActions character={sheet} onDuplicate={duplicate} onDelete={remove} />}
                onDirtyChange={onDirtyChange} locked={libraryWrite !== null} onOrganizingChange={setOrganizing}
                onSave={async (before, after, revisions) => {
                  const result = await changeLibrary(() => saveOrganization(libraryKey, before, after, revisions))
                  setFolders(result.folders)
                  if (kind) setSavedEntries(result.sheets.filter((s): s is SavedEntry=>'entry' in s))
                  else if (zoneLibrary) {setZones(result.sheets.filter((s): s is EnvironmentalZone => 'coverage' in s)); notifyCombat()}
                  else setCharacters(result.sheets.filter((s): s is Character => !('coverage' in s) && !('entry' in s)))
                }} />
              <div className="library-backups" hidden={organizing} inert={libraryWrite !== null}>
                <Backups hasRecords={hasRecords} restore={async (entries, incomingFolders) => {
                  setLibraryWrite('restore')
                  try {
                    const result = await trackSave(() => restoreBackup(entries, incomingFolders))
                    updateLibrary(result.records)
                    if (result.saved.length) setSavedEntries(await listEntries())
                    if (result.zones.length) {setZones(await listZones()); notifyCombat()}
                    setFolders(result.folders)
                    return result
                  } finally {
                    setLibraryWrite(null)
                  }
                }} />
              </div>
            </div>}
          </>
        )}
        {active && route === 'build' && !entryId && <footer className="sheet-footer" aria-label="Sheet actions">
          <CharacterActions key={active.id} dirty={sheetDirty} character={active} onDuplicate={duplicate} onDelete={remove} />
        </footer>}
      </main>
      </EntryContext.Provider>
    </>
  )
}
