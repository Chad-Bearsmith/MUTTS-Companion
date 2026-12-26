import { entryDetails } from '../domain/saved-entries'
import { LibraryCreateForm } from './LibraryCreateForm'
import { ActionButton } from './ActionButton'
import { SheetThumbnail } from './SheetThumbnail'
import { SheetIcon } from './SheetIcon'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent, ReactNode } from 'react'
import type { LibraryRecord } from '../domain/library-folders'
import { canMoveNode, childrenOf, descendants, libraryNodes, moveNode, removeFolder, sortLibraryNodes } from '../domain/library-folders'
import type { DropPosition, LibraryFolder, LibraryNode } from '../domain/library-folders'

type Target = { anchor: string | null; position: DropPosition }
type Prompt = { action: 'sheet' | 'add' | 'rename' | 'delete' | 'keep'; node?: LibraryNode }
type Draft = { before: LibraryNode[]; nodes: LibraryNode[]; revisions: Map<string, number> }

export function LibraryTree({ sheetLabel, onCreateSheet, tab, sheets, folders, sheetActions, onSave, onDirtyChange, onOrganizingChange, locked }: {
  tab: string
  sheetLabel: string
  onCreateSheet: (name: string) => Promise<void>
  sheetActions: (sheet: LibraryRecord) => ReactNode
  sheets: LibraryRecord[]
  folders: LibraryFolder[]
  locked: boolean
  onOrganizingChange: (organizing: boolean) => void
  onDirtyChange: (dirty: boolean) => void
  onSave: (before: LibraryNode[], next: LibraryNode[], revisions: ReadonlyMap<string, number>) => Promise<void>
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selection, select] = useState<string | null>(null)
  const [destination, setDestination] = useState('')
  const [target, setTarget] = useState<Target | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const searchKey = 'mutts-library-search/' + tab
  const [search, setSearch] = useState(() => {
    try { return sessionStorage.getItem(searchKey) ?? '' } catch { return '' }
  })
  useEffect(() => {
    try { sessionStorage.setItem(searchKey, search) } catch { /* Search still works for this visit. */ }
  }, [searchKey, search])
  const openKey = 'mutts-library-expanded/' + tab
  const [open, setOpen] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(openKey) ?? '[]')
      return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []
    } catch {
      return []
    }
  })
  const promptTrigger = useRef<HTMLButtonElement>(null)
  const promptForm = useRef<HTMLFormElement>(null)
  const gesture = useRef<{ id: string; x: number; y: number; moved: boolean; clientX: number; clientY: number; frame?: number } | null>(null)
  const current = libraryNodes(folders, sheets, tab)
  const nodes = draft?.nodes ?? current
  const query = draft ? '' : search.trim().toLocaleLowerCase()
  const matching = nodes.filter(node => node.kind === 'sheet' && node.name.toLocaleLowerCase().includes(query))
  const sheetById = new Map(sheets.map(sheet => [sheet.id, sheet]))
  const folderSizes = new Map<string, number>()
  for (const node of nodes) {
    if (node.folderId) folderSizes.set(node.folderId, (folderSizes.get(node.folderId) ?? 0) + 1)
  }
  const nodeById = new Map(nodes.map(node => [node.id, node]))
  const excludedDestinations = selection ? new Set([selection, ...descendants(nodes, selection).map(node => node.id)]) : null
  const revisions = () => new Map(sheets.map(({ id, revision }) => [id, revision]))
  const browsing = !draft && !busy
  const dirty = !!draft && draft.nodes !== draft.before
  const subtree = prompt?.node?.kind === 'folder' ? descendants(nodes, prompt.node.id) : []
  const subtreeSheets = subtree.filter(({ kind }) => kind === 'sheet').length
  const subtreeFolders = subtree.length - subtreeSheets

  const promptKind = prompt?.action === 'keep' ? 'delete' : prompt?.action
  const promptNode = prompt?.node?.id
  useEffect(() => {
    if (promptKind) (promptForm.current?.querySelector('input') ?? promptForm.current)?.focus()
  }, [promptKind, promptNode])

  useEffect(() => {
    try { localStorage.setItem(openKey, JSON.stringify(open)) } catch { /* Expansion remains available for this visit. */ }
  }, [open, openKey])

  useEffect(() => {
    if (!dirty) return
    onDirtyChange(true)
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => {
      onDirtyChange(false)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, onDirtyChange])

  useEffect(() => () => {
    if (gesture.current?.frame !== undefined) cancelAnimationFrame(gesture.current.frame)
  }, [])

  function expand(id: string) {
    setOpen((ids) => ids.includes(id) ? ids : [...ids, id])
  }

  useEffect(() => () => onOrganizingChange(false), [onOrganizingChange])

  function finishOrganizing() {
    setDraft(null)
    select(null)
    onOrganizingChange(false)
  }

  function toggleFolder(id: string) {
    if (!open.includes(id)) return expand(id)
    const collapsed = new Set([id, ...descendants(nodes, id).map(node => node.id)])
    setOpen(ids => ids.filter(folderId => !collapsed.has(folderId)))
    if (menu && collapsed.has(menu)) { setMenu(null); setPrompt(null) }
    if (selection && selection !== id && collapsed.has(selection)) select(null)
  }

  function selectNode(id: string) {
    setDestination('')
    select(selection === id ? null : id)
  }

  function togglePrompt(next: Prompt, trigger: HTMLButtonElement) {
    setError('')
    if ((prompt?.action === next.action || (next.action === 'keep' && prompt?.action === 'delete')) && prompt?.node?.id === next.node?.id) {
      setPrompt(null)
      return
    }
    promptTrigger.current = trigger
    setMenu(next.node?.id ?? null)
    setName(next.action === 'rename' ? next.node?.name ?? '' : '')
    setPrompt(next)
  }

  async function save(before: LibraryNode[], next: LibraryNode[], expected: ReadonlyMap<string, number>) {
    setBusy(true)
    onOrganizingChange(true)
    setError('')
    try {
      await onSave(before, next, expected)
      setPrompt(null)
      setMenu(null)
      finishOrganizing()
    } catch (failure) {
      onOrganizingChange(!!draft)
      setError(failure instanceof Error ? failure.message : 'Could not save the library. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function createFolder(label: string) {
    if (prompt?.action !== 'add' || busy) return
    const folderId = prompt.node?.id ?? null
    const order = Math.max(-1, ...childrenOf(nodes, folderId).filter(({ order }) => order < Number.MAX_SAFE_INTEGER / 2).map(({ order }) => order)) + 1
    const folder: LibraryNode = { id: crypto.randomUUID(), kind: 'folder', name: label, folderId, order }
    if (folderId) expand(folderId)
    await save(current, [...nodes, folder], revisions())
  }

  function confirm(event: FormEvent) {
    event.preventDefault()
    if (!prompt || busy) return
    const { node, action } = prompt
    let next: LibraryNode[]
    if (action === 'rename') {
      const label = name.trim()
      if (!label) return
      next = nodes.map((item) => item.id === node?.id ? { ...item, name: label } : item)
    } else if ((action === 'delete' || action === 'keep') && node?.kind === 'folder') {
      next = removeFolder(nodes, node, action === 'keep')
    } else return
    void save(current, next, revisions())
  }

  function drop(id: string, destination: Target) {
    if (!draft || !canMoveNode(draft.nodes, id, destination.anchor, destination.position)) return
    setDraft({ ...draft, nodes: moveNode(draft.nodes, id, destination.anchor, destination.position) })
    if (destination.anchor && destination.position === 'inside') expand(destination.anchor)
    select(null)
  }

  function locate(id: string, x: number, y: number): Target | null {
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-library-drop]')
    if (!row) return null
    const anchor = row.dataset.libraryDrop || null
    const bounds = row.getBoundingClientRect()
    const fraction = (y - bounds.top) / bounds.height
    const position = !anchor || (row.dataset.kind === 'folder' && fraction >= .26 && fraction <= .74)
      ? 'inside' : fraction < .5 ? 'before' : 'after'
    return canMoveNode(nodes, id, anchor, position) ? { anchor, position } : null
  }

  function edgeScroll() {
    const drag = gesture.current
    if (!drag?.moved) return
    const edge = 65
    const distance = drag.clientY < edge ? drag.clientY - edge : Math.max(0, drag.clientY - window.innerHeight + edge)
    if (distance) {
      window.scrollBy(0, Math.sign(distance) * Math.min(16, Math.abs(distance) / 3))
      setTarget(locate(drag.id, drag.clientX, drag.clientY))
    }
    drag.frame = requestAnimationFrame(edgeScroll)
  }

  function movePointer(event: PointerEvent<HTMLButtonElement>) {
    const drag = gesture.current
    if (!drag || (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7)) return
    drag.moved = true
    drag.clientX = event.clientX
    drag.clientY = event.clientY
    if (drag.frame === undefined) drag.frame = requestAnimationFrame(edgeScroll)
    setTarget(locate(drag.id, event.clientX, event.clientY))
  }

  function stopPointer(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const drag = gesture.current
    gesture.current = null
    if (drag?.frame !== undefined) cancelAnimationFrame(drag.frame)
    setTarget(null)
    if (!drag || cancelled) return
    if (!drag.moved) {
      selectNode(drag.id)
      return
    }
    const destination = locate(drag.id, event.clientX, event.clientY)
    if (destination) drop(drag.id, destination)
  }

  const promptTitle = prompt?.action === 'add' ? 'New Folder' : prompt?.action === 'rename' ? 'Rename Folder'
    : prompt?.action === 'keep' ? 'Delete Folder' : 'Delete Folder & Contents'

  function nodePath(node: LibraryNode): string {
    const path = [node.name]
    const seen = new Set([node.id])
    let parent = node.folderId
    while (parent && !seen.has(parent)) {
      const ancestor = nodeById.get(parent)
      if (!ancestor) break
      seen.add(parent)
      path.unshift(ancestor.name)
      parent = ancestor.folderId
    }
    return path.join(' / ')
  }

  function cancelPrompt() {
    setPrompt(null)
    promptTrigger.current?.focus({ preventScroll: true })
  }

  function renderPrompt() {
    if (!prompt || prompt.action === 'sheet') return null
    if (prompt.action === 'add') return <section className="library-create">
      <LibraryCreateForm key={prompt.node?.id ?? 'root'} folder label="Folder" onSave={createFolder} onCancel={cancelPrompt} />
    </section>
    return <form data-update-pending ref={promptForm} tabIndex={-1} className="sheet-fields library-prompt" aria-label={promptTitle} onSubmit={confirm}>
      <h3>{promptTitle}</h3>
      {prompt.action === 'rename' ? <label>Folder Name
        <input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </label> : <p>{prompt.action === 'keep' ? `Delete ${prompt.node?.name} and move its contents up one level?`
        : `Permanently delete ${prompt.node?.name}, ${subtreeSheets} ${noun.toLowerCase() + (subtreeSheets === 1 ? '' : 's')}, and ${subtreeFolders} ${subtreeFolders === 1 ? 'subfolder' : 'subfolders'}?`}</p>}
      {prompt.action === 'delete' && subtree.some(node => {
        const record = sheetById.get(node.id)
        return record && 'active' in record && record.active
      }) && <p className="notice">Deleting active zones also removes their effects from the local encounter.</p>}
      {prompt.node?.kind === 'folder' && subtree.length > 0 && (prompt.action === 'keep' || prompt.action === 'delete') &&
        <label>Folder contents<select value={prompt.action} onChange={event =>
          setPrompt({ ...prompt, action: event.target.value === 'delete' ? 'delete' : 'keep' })}>
          <option value="keep">Keep contents and move them up one level</option>
          <option value="delete">Permanently delete contents</option>
        </select></label>}
      <div className="inline-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={cancelPrompt}>Cancel</button>
        <button className="primary-button" disabled={busy}>{`Confirm ${promptTitle}`}</button>
      </div>
    </form>
  }

  function renderRows(parent: string | null, depth = 0) {
    return (query ? matching : childrenOf(nodes, parent)).map((node) => {
      const { id, kind, name, folderId } = node
      const isFolder = kind === 'folder'
      const expanded = open.includes(id)
      const sheet = sheetById.get(id)
      const saved = sheet && 'entry' in sheet ? sheet.entry : undefined
      const independentArt = saved && 'function' in saved && saved.function === 'Independent' ? saved.entity?.art : undefined
      const zone = sheet && 'coverage' in sheet ? sheet : undefined
      const build = sheet && 'sheet' in sheet ? sheet.sheet : undefined
      const skillCount = build?.skills.length ?? 0
      const flawCount = build?.flaws.length ?? 0
      const active = target?.anchor === id ? target.position : undefined
      return <li key={id} className="library-node">
        <div className="library-row" data-library-drop={id} data-kind={kind} data-nested={depth > 0 || undefined} data-target={active}
          style={{ paddingInlineStart: Math.min(depth, 5) * 10 }}>
          {draft && <button type="button" className="secondary-button drag-handle" aria-label={`Drag ${name}`}
            aria-pressed={selection === id} disabled={busy}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              gesture.current = { id, x: event.clientX, y: event.clientY, moved: false, clientX: event.clientX, clientY: event.clientY }
            }}
            onPointerMove={movePointer} onPointerUp={stopPointer}
            onPointerCancel={(event) => stopPointer(event, true)}
            onClick={(event) => { if (event.detail === 0) selectNode(id) }}
          >⠿</button>}
          {isFolder ? <button type="button" className="library-item folder-record" aria-label={name} aria-description={`${folderSizes.get(id) ?? 0} items`} aria-expanded={expanded} onClick={() => toggleFolder(id)}><span className="folder-icon"><SheetIcon name="Folder" /></span><b>{name}</b>
            <small aria-hidden="true">{folderSizes.get(id) ?? 0}</small><SheetIcon name="Chevron" /></button> : draft
            ? <span className="library-item">{name}</span>
            : <a className="library-item sheet-record" aria-label={name} aria-description={query && folderId ? nodePath(node) : undefined} href={saved ? '#/library/' + tab + '/' + id : zone ? '#/library/environment/' + id : '#/character/' + id}>
              <SheetThumbnail art={zone?.art ?? build?.art ?? independentArt} name={name} />
              <span className="record-name"><b>{name}</b><small>{query && folderId && nodeById.get(folderId)?.name + ' · '}
                {saved ? entryDetails(saved) : zone ? [zone.coverage.length ? (zone.coverage.length === 1 ? 'Combat Zone ' : 'Combat Zones ') + zone.coverage.join(', ') : 'No Coverage', zone.active && 'In Local Encounter'].filter(Boolean).join(' · ') :
                  <>{skillCount} {skillCount === 1 ? 'Skill' : 'Skills'} · {flawCount} {flawCount === 1 ? 'Flaw' : 'Flaws'}</>}</small></span>
            </a>}
          {browsing && <button type="button" className="secondary-button library-kebab" aria-label={`Actions for ${name}`}
            aria-expanded={menu === id} onClick={() => { setPrompt(null); setMenu(menu === id ? null : id) }}>⋮</button>}
        </div>
        {draft && selection === id && <div className="library-destination">
          <label>Destination<select value={destination} onChange={event => setDestination(event.target.value)}>
            <option value="">Top level</option>
            {nodes.filter(candidate => !excludedDestinations?.has(candidate.id)).map(candidate =>
              <option key={candidate.id} value={candidate.id}>{nodePath(candidate)}</option>)}
          </select></label>
          <div className="inline-actions">
            {(['inside', 'before', 'after'] as const).filter(position =>
              canMoveNode(nodes, id, destination || null, position)).map(position =>
              <button key={position} type="button" className="secondary-button" disabled={busy}
                onClick={() => drop(id, { anchor: destination || null, position })}>
                {!destination ? 'Move to top level' : 'Place ' + position}
              </button>)}
          </div>
        </div>}
        {menu === id && !draft && <div className="library-menu" role="group" data-menu={kind} aria-label={`Actions for ${name}`}>
          {isFolder ? <div className="library-menu-buttons">
            <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'add'} onClick={event => togglePrompt({ action: 'add', node }, event.currentTarget)}>New Folder</button>
            <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'rename'} onClick={event => togglePrompt({ action: 'rename', node }, event.currentTarget)}>Rename</button>
            <button type="button" className="secondary-button" disabled={busy}
              aria-expanded={prompt?.node?.id === id && (prompt.action === 'keep' || prompt.action === 'delete')}
              onClick={event => togglePrompt({ action: 'keep', node }, event.currentTarget)}>Delete Folder</button>
          </div> : sheet && sheetActions(sheet)}
          {prompt?.node?.id === id && renderPrompt()}
        </div>}
        {isFolder && expanded && <ul className="library-tree" aria-label={`Contents of ${name}`}>{renderRows(id, depth + 1)}</ul>}
      </li>
    })
  }

  const hasSheets = nodes.some(node => node.kind === 'sheet')
  const hasEntries = nodes.length > 0
  const noun = tab === 'skills' || tab === 'flaws' ? sheetLabel : 'Sheet'
  const find = 'Find a ' + noun.toLowerCase()
  const firstSheet = !hasEntries && !prompt && !draft
  const sheetForm = <section className="library-create" id="create-sheet" aria-label={`New ${sheetLabel}`} inert={locked}>
    <LibraryCreateForm label={sheetLabel} onSave={onCreateSheet} onCancel={firstSheet ? undefined : cancelPrompt} />
  </section>
  return <>{firstSheet && sheetForm}
  <section className="library" aria-label="Your Library" inert={locked}>
    <header className="collection-head">
    <div className="inline-actions library-toolbar">
      {!draft && !firstSheet && <button type="button" className="primary-button icon-button"
        aria-controls="create-sheet" aria-expanded={prompt?.action === 'sheet'} disabled={busy}
        onClick={event => togglePrompt({ action: 'sheet' }, event.currentTarget)}><SheetIcon name="Plus" />New</button>}
      {draft ? <>
        <ActionButton showLabel icon="SortAZ" label="Sort A–Z" disabled={busy} onClick={() => setDraft({ ...draft, nodes: sortLibraryNodes(draft.nodes) })} />
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save(draft.before, draft.nodes, draft.revisions)}>Done</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { finishOrganizing(); setError('') }}>Cancel</button>
      </> : hasEntries && <>
        <ActionButton showLabel icon="NewFolder" label="New Folder" disabled={busy} aria-expanded={prompt?.action === 'add' && !prompt.node}
          onClick={event => togglePrompt({ action: 'add' }, event.currentTarget)} />
        <button type="button" className="secondary-button" disabled={busy || !nodes.length} onClick={() => {
          setMenu(null); setPrompt(null); setError(''); onOrganizingChange(true)
          setDraft({ before: current, nodes: current, revisions: revisions() })
        }}>Organize</button>
      </>}
    </div>
    </header>
    {prompt?.action === 'sheet' && sheetForm}
    {prompt && !prompt.node && renderPrompt()}
    {!draft && hasSheets && <label className="collection-search"><SheetIcon name="Search" /><span className="visually-hidden">{find}</span><input type="search" placeholder={find} value={search}
      onChange={event => { setSearch(event.target.value); setMenu(null); setPrompt(null) }} /></label>}
    <div className="library-outline">
      {draft && <>
        <p className="sheet-note library-root-drop" data-library-drop="" data-target={target?.anchor === null ? 'inside' : undefined}>
          Drag a handle here to move to the top level, or select a handle to choose a destination.
        </p>
        <p className="visually-hidden" role="status">{selection ? `Selected ${nodes.find(({ id }) => id === selection)?.name}` : ''}</p>
      </>}
      {query && !matching.length ? <p className="empty-state">No matching {noun.toLowerCase()}s.</p> : nodes.length ? <ul className="library-tree">{renderRows(null)}</ul> :
        <p className="empty-state">No saved {noun.toLowerCase()}s yet.</p>}
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
  </section></>
}
