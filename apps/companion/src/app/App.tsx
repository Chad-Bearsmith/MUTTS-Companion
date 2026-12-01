import { LibraryTree } from './LibraryTree'
import { listFolders, saveOrganization } from '../storage/library-folders'
import type { LibraryFolder } from '../domain/library-folders'
import { sheetTypeName, sheetTypeOptionKey, sheetTypePlural } from '@mutts/core/domain/sheet-type'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { listInstalledPacks } from '../storage/content-packs'
import { libraryHref, librarySheetTypes, sheetTypeOptions } from './sheet-types'
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import { emptyPlay } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { SessionChange } from '../library/session-improvement'
import type { PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, IndependentSkill, PackLock } from '@mutts/core/domain/sheet'
import type { PackMigrationRequest } from '../library/pack-migration'
import { CharacterChangedError, createCharacter, deleteCharacter, duplicateCharacter, listCharacters, migrateCharacterPack, saveCharacter, saveCustomField, savePlay } from '../storage/characters'
import { Backups } from './Backups'
import { CharacterActions, PlaySheet } from './PlaySheet'
import { SystemReference, systemPages } from './SystemReference'
import { PlayReference } from './PlayReference'
import { OfflineStatus } from './OfflineStatus'

const BuildSheet = lazy(() => import('./BuildSheet').then(({ BuildSheet }) => ({ default: BuildSheet })))
const characterRoute = '#/character/'
const helpTitle = 'Companion: Rules & Help'
const systemTitle = 'Companion: Library & Content'

function locationHash() {
  return window.location.hash
}

function navigate(hash: string) {
  window.location.hash = hash
}

function NewCharacterForm({ type, onSave }: { type?: SheetType; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const label = sheetTypeName(type)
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
      setError('Could not save the character on this device. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} aria-busy={saving} className="name-form">
      <label htmlFor="character-name">{label} Name</label>
      <div className="name-fields">
        <input
          id="character-name"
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
      {error && <p id="name-error" role="alert" className="notice">{error}</p>}
    </form>
  )
}

export function App() {
  const [characters, setCharacters] = useState<Character[] | null>(null)
  const [folders, setFolders] = useState<LibraryFolder[]>([])
  const [packs, setPacks] = useState<ContentPack[]>([])
  const [packRefresh, setPackRefresh] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const draftPending = useRef(false)
  const pendingSaves = useRef(0)
  const onDirtyChange = useCallback((dirty: boolean) => { draftPending.current = dirty }, [])
  const updateBlockReason = useCallback(() => {
    if (pendingSaves.current) return 'A save is in progress. Try again once it finishes.'
    if (draftPending.current) return 'Save or discard your Build or Organize changes before updating.'
    return null
  }, [])
  const subscribeToLocation = useCallback((listener: () => void) => {
    function onHashChange(event: HashChangeEvent) {
      if (draftPending.current && !window.confirm('Discard unsaved changes?')) {
        window.history.replaceState(window.history.state, '', event.oldURL)
        return
      }
      listener()
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  const hash = useSyncExternalStore(subscribeToLocation, locationHash)
  const [activeId, route, independentId, independentMode, independentEntry] =
    hash.startsWith(characterRoute) ? hash.slice(characterRoute.length).split('/') : ['', '']
  const isReference = hash === '#/help'
  const systemPage = systemPages.find(({ href }) => href === hash)?.href
  const isIndependentRoute = route === 'independent'
  const editing = isIndependentRoute ? independentMode === 'build' : route === 'build'
  const types = librarySheetTypes(packs, characters ?? [], folders)
  const libraryKey = [...types].find(([, type]) => libraryHref(type) === hash)?.[0] ?? 'character'
  const libraryType = types.get(libraryKey)
  const libraryName = sheetTypeName(libraryType)
  const active = characters?.find((character) => character.id === activeId)
  const independent = isIndependentRoute ? active?.sheet?.skills.find((skill): skill is IndependentSkill =>
    skill.id === independentId && skill.function === 'Independent',
  ) : undefined
  const characterPath = characterRoute + activeId
  const sheetPath = independent ? `${characterPath}/independent/${independent.id}` : characterPath
  const canOpen = !!active && (!isIndependentRoute || !!independent)
  const heading = useRef<HTMLElement>(null)
  const ready = characters !== null || loadError
  const pageTitle = systemPage ? systemTitle : isReference ? helpTitle
    : activeId ? independent?.name ?? (isIndependentRoute ? 'Independent Skill' : active?.name ?? 'Character')
      : loadError ? 'Library Unavailable' : null

  useEffect(() => {
    let disposed = false
    Promise.all([listCharacters(), listFolders()]).then(
      ([records, folders]) => { if (!disposed) { setCharacters(records); setFolders(folders) } },
      () => { if (!disposed) setLoadError(true) },
    )
    return () => { disposed = true }
  }, [loadAttempt])

  useEffect(() => {
    let active = true
    listInstalledPacks().then((records) => { if (active) setPacks(records) }, () => {})
    return () => { active = false }
  }, [hash, packRefresh])

  useEffect(() => {
    if (ready) heading.current?.focus()
  }, [activeId, independentId, isReference, systemPage, editing, ready])

  function updateLibrary(records: Character[]) {
    setCharacters((current) => {
      const merged = new Map(current?.map((record) => [record.id, record]))
      for (const record of records) {
        if ((merged.get(record.id)?.revision ?? 0) <= record.revision) merged.set(record.id, record)
      }
      return [...merged.values()]
    })
  }

  async function add(name: string) {
    const record = await trackSave(() => createCharacter(name, libraryType))
    updateLibrary([record])
    navigate(characterRoute + record.id + '/build')
    // Browsers may decline this request. Local saves still work.
    void navigator.storage?.persist?.().catch(() => {})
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
          const [records, folders] = await Promise.all([listCharacters(), listFolders()])
          setCharacters(records)
          setFolders(folders)
        } catch {
          // Preserve the current view if refreshing the library fails.
        }
      }
      throw error
    }
  }

  async function save(record: Character, name: string, sheet: CharacterSheet, selectedPacks: PackLock[], play?: PlayState) {
    updateLibrary([await trackSave(() => saveCharacter(record, name, sheet, selectedPacks, play))])
    draftPending.current = false
    navigate(sheetPath)
  }

  async function finishSession(record: Character, apply: SessionChange) {
    const { sheet, play } = apply(record.sheet ?? emptySheet(), record.play ?? emptyPlay())
    const updated = await changeLibrary(() => saveCharacter(record, record.name, sheet, record.selectedPacks ?? [], play))
    updateLibrary([updated])
    return updated
  }

  async function migrate(record: Character, request: PackMigrationRequest) {
    updateLibrary([await trackSave(() => migrateCharacterPack(record, request))])
    draftPending.current = false
    navigate(sheetPath)
  }

  async function closeBuild(record: Character, reload: boolean) {
    let destination = sheetPath
    if (reload) {
      const records = await listCharacters()
      setCharacters(records)
      const saved = records.find(({ id }) => id === record.id)
      if (!saved) destination = '#/'
      else if (independent && !saved.sheet?.skills.some((skill) =>
        skill.id === independent.id && skill.function === 'Independent',
      )) destination = characterPath
    }
    draftPending.current = false
    navigate(destination)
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

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a href={editing && canOpen ? undefined : "#/"} className="brand">
            <img src="./icon-192.png" width="40" height="40" alt="" />
            <span>MUTTS<span className="brand-secondary"> Companion</span></span>
          </a>
          <OfflineStatus updateBlockReason={updateBlockReason} />
        </div>
      </header>
      <main className={canOpen ? "layout sheet-desk" : "layout"}>
        {activeId && (!editing || !canOpen) && (
          <a href={isIndependentRoute && active ? characterPath : libraryHref(active?.sheet?.sheetType)} className="back-link">
            {isIndependentRoute && active ? `← ${active.name}` : `← ${sheetTypePlural(active?.sheet?.sheetType)}`}
          </a>
        )}
        {pageTitle && !canOpen && <h1 className={systemPage || isReference ? 'reference-page-title' : undefined}
          ref={(node) => { heading.current = node }} tabIndex={-1}>{pageTitle}</h1>}

        {systemPage ? <SystemReference page={systemPage} /> : isReference ? <PlayReference /> : loadError ? (
          <div className="panel">
            <p role="alert">Could not open local storage on this device.</p>
            <button className="primary-button" onClick={() => {
              setLoadError(false)
              setLoadAttempt((attempt) => attempt + 1)
            }}>Try again</button>
          </div>
        ) : !characters ? (
          <p role="status">Opening character library…</p>
        ) : active && canOpen ? (
          editing ? (
            <Suspense fallback={<p role="status">Opening Build…</p>}>
              <BuildSheet key={sheetPath} path={sheetPath} entryId={isIndependentRoute ? independentEntry : independentId} character={active} independentId={independent?.id}
                onFinish={finishSession} onSave={save} onMigrate={migrate} onDirtyChange={onDirtyChange}
                onCancel={(reload) => closeBuild(active, reload)} />
            </Suspense>
          ) : (
            <>
              <PlaySheet key={sheetPath} independent={independent} path={sheetPath} screen={isIndependentRoute ? independentMode : route} character={active}
                onFinish={async apply => { await finishSession(active, apply) }}
                onLayoutChange={async (field, value, entryId) => {
                  updateLibrary([await changeLibrary(() => saveCustomField(active.id, sheetTypeOptionKey(active.sheet?.sheetType), field, value, entryId))])
                }}
                onChange={async (change: (state: PlayState) => PlayState, expectedRevision) => {
                  updateLibrary([await changeLibrary(() => savePlay(active.id, independent?.id, change, expectedRevision))])
                }}
              />
              {!independent && <CharacterActions key={active.id} character={active} onDuplicate={duplicate} onDelete={remove} />}
            </>
          )
        ) : activeId ? (
          <p role="status">{active && isIndependentRoute
            ? 'This Independent Skill could not be found.'
            : 'This character could not be found on this device.'}</p>
        ) : (
          <>
            <nav className="system-nav library-tabs" aria-label="Sheet libraries">
              {[...types].map(([key, type]) => <a key={key} className="secondary-button" href={libraryHref(type)}
                aria-current={libraryKey === key ? 'page' : undefined}>{sheetTypePlural(type)}</a>)}
            </nav>
            <LibraryTree key={libraryKey} tab={libraryKey} sheets={characters} folders={folders} headingRef={heading}
              onDirtyChange={onDirtyChange} onSave={async (before, after, revisions) => {
                const result = await changeLibrary(() => saveOrganization(libraryKey, libraryType, before, after, revisions))
                setFolders(result.folders)
                setCharacters(result.sheets)
              }} />
            <section className="panel library-create" aria-labelledby="create-title">
              <h2 id="create-title">New {libraryName}</h2>
              {sheetTypeOptions(packs).has(sheetTypeOptionKey(libraryType))
                ? <NewCharacterForm key={libraryKey} type={libraryType} onSave={add} />
                : <p className="sheet-note">Install this sheet type’s Content Pack to create another sheet.</p>}
            </section>
            <Backups onRestore={({ records, folders }) => {
              updateLibrary(records)
              setFolders(folders)
              setPackRefresh((current) => current + 1)
            }} />
          </>
        )}
      </main>
      <footer className="site-footer">
        <nav className="footer-links" aria-label="Reference">
          <a href="#/help">{helpTitle}</a>
          <a href="#/system">{systemTitle}</a>
          <a className="footer-rulebook" href="https://docs.google.com/document/d/1-6kdlDALGNzKrOguzxKeVZMQhvBGUXS4QPWreO-lFTw/edit?usp=sharing">
            MUTTS - Modular Universal Tag-based Tabletop System
          </a>
        </nav>
        <p>Characters are stored in this browser. Clearing site data can remove them.</p>
      </footer>
    </>
  )
}
