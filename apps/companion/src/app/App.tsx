import { IdentityEditor } from './IdentityEditor'
import { AppearanceControl } from './AppearanceControl'
import { listZones, changeZone, saveZone } from '../storage/environment'
import { importZone, newZone, type EnvironmentalZone } from '../library/environment'
import { downloadZone, zoneLibraryHref } from './EnvironmentalZones'
import { LibraryTree } from './LibraryTree'
import { listFolders, saveOrganization } from '../storage/library-folders'
import type { LibraryFolder } from '../domain/library-folders'
import { sheetTypeName, sheetTypePlural, sheetTypeKey } from '@mutts/core/domain/sheet-type'
import { libraryHref, sheetTypes as types } from './sheet-types'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { SessionChange } from '../library/session-improvement'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, IndependentSkill } from '@mutts/core/domain/sheet'
import { CharacterChangedError, createCharacter, deleteCharacter, duplicateCharacter, getCharacter, listCharacters, saveCharacter, saveIdentity, savePlay, sheetIdentity } from '../storage/characters'
import { notifyCombat } from '../storage/combat'
import { SheetIcon } from './SheetIcon'
import { Backups } from './Backups'
import { restoreBackup } from '../storage/backup-library'
import { CharacterActions, LibraryActions } from './CharacterActions'
import { AddToCombat, CombatTracker, combatHref } from './CombatTracker'
import { PlaySheet } from './PlaySheet'
import { ReferenceDesk, systemPages } from './SystemReference'
import { BuildLoadBoundary } from './BuildLoadBoundary'
import { useCompanionRoute } from './use-companion-route'
import { OfflineStatus } from './OfflineStatus'

const SrdReader = lazy(() => import('./SrdReader'))
const BuildSheet = lazy(() => import('./BuildSheet').then(({ BuildSheet }) => ({ default: BuildSheet })))
const characterRoute = '#/character/'

function navigate(hash: string) {
  window.location.hash = hash
}

function NewSheetForm({ label, onSave, onCancel }: { label: string; onCancel?: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)
  const opened = Boolean(onCancel)
  useEffect(() => { if (opened) nameInput.current?.focus() }, [opened])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    let normalized: string
    try {
      normalized = normalizeCharacterName(name)
    } catch {
      setError('Enter a name.')
      return
    }

    setError('')
    setSaving(true)
    try {
      await onSave(normalized)
      setName(normalized)
    } catch {
      setError(`Could not save the ${label.toLowerCase()} on this device. Try again.`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form data-update-pending={name || saving ? true : undefined} onSubmit={submit} aria-busy={saving} className="name-form">
      <h2>{opened ? `New ${label}` : `Create Your First ${label}`}</h2>
      <label htmlFor="character-name">{label} Name</label>
      <div className="name-fields">
        <input
          id="character-name" ref={nameInput}
          name="character-name"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setError('')
          }}
          required
          readOnly={saving}
          autoComplete="off"
          aria-describedby={error ? 'name-error' : undefined}
        />
        <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : `Create ${label}`}</button>
      </div>
      {onCancel && <button className="text-button" type="button" disabled={saving} onClick={onCancel}>Cancel</button>}
      {error && <p id="name-error" role="alert" className="notice">{error}</p>}
    </form>
  )
}

export function App() {
  const [characters, setCharacters] = useState<Character[] | null>(null)
  const [zones, setZones] = useState<EnvironmentalZone[]>([])
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [creating, setCreating] = useState<string | null>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const [organizing, setOrganizing] = useState(false)
  const [libraryWrite, setLibraryWrite] = useState<'create' | 'restore' | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [sheetDirty, setSheetDirty] = useState(false)
  const draftPending = useRef(false)
  const pendingSaves = useRef(0)
  const onDirtyChange = useCallback((dirty: boolean) => {
    draftPending.current = dirty
    setSheetDirty(dirty)
  }, [])
  const updateBlockReason = useCallback(() => {
    if (pendingSaves.current) return 'A save is in progress. Try again once it finishes.'
    if (draftPending.current) return 'Save or discard your draft before updating.'
    return null
  }, [])
  useEffect(() => {
    function protectWrite(event: BeforeUnloadEvent) {
      if (pendingSaves.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', protectWrite)
    return () => window.removeEventListener('beforeunload', protectWrite)
  }, [])
  const currentRoute = useCompanionRoute(draftPending)
  const [pageHash, query] = currentRoute.hash.split('?')
  const params = new URLSearchParams(query)
  const srd = /^#\/srd(?:\/[a-z0-9-]+){0,2}$/.test(pageHash)
  const reader = params.get('reader')
  const srdHref = srd ? currentRoute.hash : reader && /^[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(reader) ? '#/srd/' + reader : '#/srd'
  const systemPage = systemPages.find(({ href }) => href === pageHash)?.href
  const hash = currentRoute.lookupFrom?.hash ?? currentRoute.hash
  const combatList = hash === combatHref
  const zoneLibrary = hash === zoneLibraryHref
  const zoneSheet = hash.startsWith(zoneLibraryHref + '/')
  const combatSheet = hash.startsWith(combatHref + '/')
  const encounterHref = hash.match(/^(#\/library\/combat\/shared\/[^/]+)/)?.[1] ?? combatHref
  const [activeId, route, independentId, independentMode, independentEntry] =
    hash.startsWith(characterRoute) ? hash.slice(characterRoute.length).split('/') : ['', '']
  const isIndependentRoute = route === 'independent'
  const entryId = isIndependentRoute ? independentEntry : independentId
  const editing = isIndependentRoute ? independentMode === 'build' : route === 'build'
  const libraryKey = zoneLibrary ? 'environment' : [...types].find(([, type]) => libraryHref(type) === hash)?.[0] ?? 'character'
  const libraryType = combatList || combatSheet ? 'enemy' : types.get(libraryKey)
  const sheetHref = activeId || zoneLibrary || zoneSheet || (currentRoute.lookupFrom && !combatList && !combatSheet)
    ? hash : libraryHref(libraryType)
  const libraryName = zoneLibrary ? 'Environmental Zone' : sheetTypeName(libraryType)
  const localSheets = zoneLibrary ? zones.length : characters?.filter(({ sheet }) => sheetTypeKey(sheet?.sheetType) === libraryKey).length ?? 0
  const showCreate = !localSheets || creating === libraryKey
  const active = characters?.find((character) => character.id === activeId)
  const independent = isIndependentRoute ? active?.sheet?.skills.find((skill): skill is IndependentSkill =>
    skill.id === independentId && skill.function === 'Independent',
  ) : undefined
  const characterPath = characterRoute + activeId
  const sheetPath = independent ? `${characterPath}/independent/${independent.id}` : characterPath
  const parentPath = editing && independent ? characterPath + '/build/' + independent.id : characterPath
  const identity = active && sheetIdentity(active, independent?.id)
  const canOpen = !!active && (!isIndependentRoute || !!independent)
  const heading = useRef<HTMLElement>(null)
  const ready = characters !== null || loadError
  const pageTitle = activeId ? independent?.name ?? (isIndependentRoute ? 'Independent Skill' : active?.name ?? 'Character')
      : loadError ? 'Library Unavailable' : null

  useEffect(() => {
    let disposed = false
    Promise.all([listCharacters(), listFolders(), listZones()]).then(
      ([records, folders, savedZones]) => { if (!disposed) { setCharacters(records); setFolders(folders); setZones(savedZones) } },
      () => { if (!disposed) setLoadError(true) },
    )
    return () => { disposed = true }
  }, [loadAttempt])

  useEffect(() => {
    let mounted = true
    async function refresh() {
      try {
        const [records, groups] = await Promise.all([listZones(), listFolders()])
        if (mounted) {setZones(records); setFolders(groups)}
      } catch { if (mounted) setLoadError(true) }
    }
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('mutts-combat') : null
    channel?.addEventListener('message', refresh)
    window.addEventListener('focus', refresh)
    return () => {mounted=false; channel?.close(); window.removeEventListener('focus',refresh)}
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
    } finally {setZones(await listZones())}
  }

  async function add(name: string) {
    if (organizing || libraryWrite) return
    setLibraryWrite('create')
    try {
      if (zoneLibrary) {
        await addZone(newZone(name))
        setCreating(null)
        return
      }
      const record = await trackSave(() => createCharacter(name, libraryType))
      updateLibrary([record])
      setCreating(null)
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
          const [records, folders, savedZones] = await Promise.all([listCharacters(), listFolders(), listZones()])
          setCharacters(records)
          setFolders(folders)
          setZones(savedZones)
        } catch {
          // Preserve the current view if refreshing the library fails.
        }
      }
      throw error
    }
  }

  async function save(record: Character, name: string, sheet: CharacterSheet, play?: PlayState, destination?: string) {
    const saved = await trackSave(() => saveCharacter(record, name, sheet, play))
    updateLibrary([saved])
    onDirtyChange(false)
    if (destination) navigate(destination)
    else if (entryId) navigate(currentRoute.editFrom?.hash ?? sheetPath + '/build')
    else if (independent && currentRoute.editFrom?.hash === parentPath) navigate(parentPath)
    return saved
  }

  async function finishSession(record: Character, apply: SessionChange) {
    const { sheet, play } = apply(record.sheet ?? emptySheet(), record.play ?? emptyPlay())
    const updated = await changeLibrary(() => saveCharacter(record, record.name, sheet, play))
    updateLibrary([updated])
    return updated
  }

  async function discardBuild(record: Character) {
    const saved = await getCharacter(record.id)
    onDirtyChange(false)
    if (!saved) {
      setCharacters(current => current?.filter(sheet => sheet.id !== record.id) ?? [])
      navigate(libraryHref(record.sheet?.sheetType))
      return
    }
    updateLibrary([saved])
    if (independentId && isIndependentRoute && !saved.sheet?.skills.some(skill => skill.id === independentId && skill.function === 'Independent')) {
      navigate(characterPath)
    } else if (entryId) {
      navigate(currentRoute.editFrom?.hash ?? sheetPath + '/build')
    }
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
  const libraryTabs = characters && !loadError && !srd && !systemPage && !activeId && !(combatList || combatSheet || zoneSheet) && (
    <nav className="system-nav library-tabs" aria-label="Sheet libraries">
      {[...types].map(([key, type]) => <a key={key} className="secondary-button" href={libraryHref(type)}
        onClick={() => setCreating(null)} aria-label={sheetTypePlural(type)} aria-current={!zoneLibrary && libraryKey === key ? 'page' : undefined}>
        {sheetTypePlural(type)} <small className="tab-count">{characters.filter(({ sheet }) => sheetTypeKey(sheet?.sheetType) === key).length}</small></a>)}
      <a className="secondary-button" href={zoneLibraryHref} aria-label="Environmental Zones" onClick={()=>setCreating(null)} aria-current={zoneLibrary ? 'page' : undefined}>Environmental Zones <small className="tab-count">{zones.length}</small></a>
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
      <main hidden={Boolean(systemPage) || srd} className={canOpen || combatSheet || zoneSheet ? "layout sheet-desk desktop-page desktop-inset" : "layout app-desk desktop-page desktop-inset"}>
        {activeId && ready && (
          <a href={isIndependentRoute && active ? parentPath : libraryHref(active?.sheet?.sheetType)} className="back-link">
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
          <CombatTracker path={hash} library={characters} track={trackSave} />
        ) : active && canOpen ? (
          editing ? (
            <BuildLoadBoundary key={sheetPath} updateBlockReason={updateBlockReason}><Suspense fallback={<p role="status">Opening Build…</p>}>
              <BuildSheet enemyAction={enemyAction} key={sheetPath} path={sheetPath} entryId={entryId} character={active} independentId={independent?.id}
                onFinish={finishSession} onSave={save} onDirtyChange={onDirtyChange}
                onDiscard={discardBuild} onNavigate={navigate} />
            </Suspense></BuildLoadBoundary>
          ) : (
            <>
              <PlaySheet enemyAction={enemyAction} key={sheetPath} independent={independent} path={sheetPath} screen={isIndependentRoute ? independentMode : route} character={active}
                identityEditor={identity && (isIndependentRoute ? independentMode : route) === 'details' && <IdentityEditor
                  identity={identity} sheetType={independent ? 'Independent' : sheetTypeName(active.sheet?.sheetType)}
                  onDirtyChange={onDirtyChange} onSave={async (base, draft) => {
                    try {
                      updateLibrary([await trackSave(() => saveIdentity(active.id, independent?.id, base, draft))])
                    } catch (failure) {
                      if (failure instanceof CharacterChangedError) {
                        const latest = (await listCharacters()).find(record => record.id === active.id)
                        if (latest && sheetIdentity(latest, independent?.id)) updateLibrary([latest])
                      }
                      throw failure
                    }
                  }} />}
                onChange={async (change: (state: PlayState) => PlayState, expectedRevision, recipient) => {
                  updateLibrary([await changeLibrary(() => savePlay(active.id, independent?.id, change, expectedRevision, undefined, recipient))])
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
            {combatList ? <CombatTracker path={hash} library={characters} track={trackSave} /> : <div className="library-workspace">
              {showCreate && !organizing && <section className="library-create" id="create-sheet" aria-label={`New ${libraryName}`} inert={libraryWrite === 'restore'}>
                <NewSheetForm key={libraryKey} label={libraryName} onSave={add} onCancel={localSheets ? () => {
                  setCreating(null)
                  newButton.current?.focus()
                } : undefined} />
              </section>}
              <LibraryTree key={libraryKey} tab={libraryKey} sheets={zoneLibrary ? zones : characters} folders={folders}
                createButton={localSheets > 0 && !organizing && <button type="button" ref={newButton} className="primary-button icon-button"
                  aria-controls="create-sheet" aria-expanded={showCreate} disabled={Boolean(libraryWrite)}
                  onClick={() => setCreating(showCreate ? null : libraryKey)}><SheetIcon name="Plus" />New {libraryName}</button>}
                sheetActions={sheet => 'coverage' in sheet ? <LibraryActions kind="zone" name={sheet.name}
                  deleteNote={sheet.active ? 'Its effects will also be removed from the local encounter.' : undefined}
                  exportButton={disabled => <button type="button" className="secondary-button" disabled={disabled} onClick={()=>downloadZone(sheet)}>Export</button>}
                  onDuplicate={()=>zoneAction(sheet,'duplicate')} onDelete={()=>zoneAction(sheet,'delete')}/> : <CharacterActions character={sheet} onDuplicate={duplicate} onDelete={remove} />}
                onDirtyChange={onDirtyChange} locked={libraryWrite !== null} onOrganizingChange={setOrganizing}
                onSave={async (before, after, revisions) => {
                  const result = await changeLibrary(() => saveOrganization(libraryKey, before, after, revisions))
                  setFolders(result.folders)
                  if (zoneLibrary) {setZones(result.sheets.filter((s): s is EnvironmentalZone => 'coverage' in s)); notifyCombat()}
                  else setCharacters(result.sheets.filter((s): s is Character => !('coverage' in s)))
                }} />
              <div className="library-backups" hidden={organizing} inert={libraryWrite !== null}>
                <Backups hasRecords={characters.length > 0 || folders.length > 0 || zones.length > 0}
                  importZoneFile={zoneLibrary ? async file => {
                    if (file.size > 32*1024*1024) throw new Error('Choose a zone file of 32 MiB or less.')
                    await addZone(importZone(JSON.parse(await file.text())))
                  } : undefined} restore={async (entries, incomingFolders) => {
                  setLibraryWrite('restore')
                  try {
                    const result = await trackSave(() => restoreBackup(entries, incomingFolders))
                    updateLibrary(result.records)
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
        {active && route === 'details' && <footer className="sheet-footer" aria-label="Sheet actions">
          <CharacterActions key={active.id} dirty={sheetDirty} character={active} onDuplicate={duplicate} onDelete={remove} />
        </footer>}
      </main>
    </>
  )
}
