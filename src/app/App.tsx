import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import type { Character } from '../domain/character'
import { normalizeCharacterName } from '../domain/character'
import { CharacterChangedError, createCharacter, listCharacters, renameCharacter } from '../storage/characters'
import { Backups, ExportBackupButton } from './Backups'
import { OfflineStatus } from './OfflineStatus'

const characterRoute = '#/character/'

function subscribeToLocation(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

function locationHash() {
  return window.location.hash
}

function NameForm({ label, submitLabel, initialName = '', onSave }: {
  label: string
  submitLabel: string
  initialName?: string
  onSave: (name: string) => Promise<void>
}) {
  const [name, setName] = useState(initialName)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    let normalized: string
    try {
      normalized = normalizeCharacterName(name)
    } catch {
      setError('Enter a character name.')
      return
    }

    setError('')
    setSaving(true)
    try {
      await onSave(normalized)
      setName(normalized)
    } catch (failure) {
      setError(failure instanceof CharacterChangedError
        ? failure.message
        : 'Could not save the character on this device. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} aria-busy={saving} className="name-form">
      <label htmlFor="character-name">{label}</label>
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
        <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : submitLabel}</button>
      </div>
      {error && <p id="name-error" role="alert" className="notice">{error}</p>}
    </form>
  )
}

export function App() {
  const [characters, setCharacters] = useState<Character[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const hash = useSyncExternalStore(subscribeToLocation, locationHash)
  const activeId = hash.startsWith(characterRoute) ? hash.slice(characterRoute.length) : ''
  const active = characters?.find((character) => character.id === activeId)
  const heading = useRef<HTMLHeadingElement>(null)
  const ready = characters !== null || loadError

  useEffect(() => {
    let disposed = false
    listCharacters().then(
      (records) => { if (!disposed) setCharacters(records) },
      () => { if (!disposed) setLoadError(true) },
    )
    return () => { disposed = true }
  }, [loadAttempt])

  useEffect(() => {
    if (ready) heading.current?.focus()
  }, [activeId, ready])

  function updateLibrary(records: Character[]) {
    const restoredIds = new Set(records.map(({ id }) => id))
    setCharacters((current) => [...(current ?? []).filter(({ id }) => !restoredIds.has(id)), ...records])
  }

  async function add(name: string) {
    const record = await createCharacter(name)
    updateLibrary([record])
    window.location.hash = characterRoute + record.id
    // Browsers may decline this request. Local saves still work.
    void navigator.storage?.persist?.().catch(() => {})
  }

  async function rename(record: Character, name: string) {
    try {
      updateLibrary([await renameCharacter(record.id, record.revision, name)])
    } catch (error) {
      if (error instanceof CharacterChangedError) {
        try {
          setCharacters(await listCharacters())
        } catch {
          // Keep the draft available if rereading storage fails.
        }
      }
      throw error
    }
  }

  const recent = characters && [...characters].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name))

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <a href="#/" className="brand">
            <img src="./icon-192.png" width="40" height="40" alt="" />
            <span>MUTTS<span className="brand-secondary"> Companion</span></span>
          </a>
          <OfflineStatus />
        </div>
      </header>
      <main className="layout">
        {activeId && <a href="#/" className="back-link">← Characters</a>}
        <h1 ref={heading} tabIndex={-1}>{active?.name ?? (activeId ? 'Character' : 'Characters')}</h1>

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
        ) : active ? (
          <section className="panel" aria-label="Character details">
            <NameForm
              key={active.id}
              label="Character name"
              submitLabel="Save name"
              initialName={active.name}
              onSave={(name) => rename(active, name)}
            />
            <div className="character-backup">
              <ExportBackupButton label="Export character" characterId={active.id} />
            </div>
          </section>
        ) : activeId ? (
          <p role="status">This character could not be found on this device.</p>
        ) : (
          <>
            <section className="panel" aria-labelledby="create-title">
              <h2 id="create-title">New character</h2>
              <NameForm label="Character name" submitLabel="Create character" onSave={add} />
            </section>
            <section className="library" aria-labelledby="library-title">
              <div className="section-title">
                <h2 id="library-title">Your library</h2>
                <span>{characters.length} {characters.length === 1 ? 'character' : 'characters'}</span>
              </div>
              {recent?.length ? (
                <ul className="character-list">
                  {recent.map((character) => (
                    <li key={character.id}>
                      <a href={characterRoute + character.id}>
                        <span>{character.name}</span>
                        <span className="open-mark" aria-hidden="true">→</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-state">Create a character to add it to your library.</p>
              )}
            </section>
            <Backups onRestore={updateLibrary} />
          </>
        )}
        <footer>Characters are stored in this browser. Clearing site data can remove them.</footer>
      </main>
    </>
  )
}
