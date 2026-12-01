import { SheetIcon } from './SheetIcon'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent, Ref } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { canMoveNode, childrenOf, descendants, libraryNodes, moveNode, removeFolder } from '../domain/library-folders'
import type { DropPosition, LibraryFolder, LibraryNode } from '../domain/library-folders'

type Target = { anchor: string | null; position: DropPosition }
type Prompt = { action: 'add' | 'rename' | 'remove' | 'delete' | 'keep'; node?: LibraryNode }
type Draft = { before: LibraryNode[]; nodes: LibraryNode[]; revisions: Map<string, number> }

export function LibraryTree({ tab, sheets, folders, headingRef, onSave, onDirtyChange }: {
  tab: string
  sheets: Character[]
  folders: LibraryFolder[]
  headingRef: Ref<HTMLElement>
  onDirtyChange: (dirty: boolean) => void
  onSave: (before: LibraryNode[], next: LibraryNode[], revisions: ReadonlyMap<string, number>) => Promise<void>
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selection, select] = useState<string | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const openKey = 'mutts-library-expanded/' + tab
  const [open, setOpen] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(openKey) ?? '[]')
      return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === 'string') : []
    } catch {
      return []
    }
  })
  const promptForm = useRef<HTMLFormElement>(null)
  const gesture = useRef<{ id: string; x: number; y: number; moved: boolean; clientX: number; clientY: number; frame?: number } | null>(null)
  const current = libraryNodes(folders, sheets, tab)
  const nodes = draft?.nodes ?? current
  const query = draft ? '' : search.trim().toLocaleLowerCase()
  const matching = nodes.filter(node => node.kind === 'sheet' && node.name.toLocaleLowerCase().includes(query))
  const sheetById = new Map(sheets.map(sheet => [sheet.id, sheet]))
  const revisions = () => new Map(sheets.map(({ id, revision }) => [id, revision]))
  const browsing = !draft && !busy
  const dirty = !!draft && draft.nodes !== draft.before
  const subtree = prompt?.node?.kind === 'folder' ? descendants(nodes, prompt.node.id) : []
  const subtreeSheets = subtree.filter(({ kind }) => kind === 'sheet').length
  const subtreeFolders = subtree.length - subtreeSheets

  useEffect(() => {
    if (prompt) (promptForm.current?.querySelector('input') ?? promptForm.current)?.focus()
  }, [prompt])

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

  function togglePrompt(next: Prompt) {
    setError('')
    if (prompt?.action === next.action && prompt.node?.id === next.node?.id) {
      setPrompt(null)
      return
    }
    setMenu(next.node?.id ?? null)
    setName(next.action === 'rename' ? next.node?.name ?? '' : '')
    setPrompt(next)
  }

  async function save(before: LibraryNode[], next: LibraryNode[], expected: ReadonlyMap<string, number>) {
    setBusy(true)
    setError('')
    try {
      await onSave(before, next, expected)
      setPrompt(null)
      setMenu(null)
      setDraft(null)
      select(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the library. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function confirm(event: FormEvent) {
    event.preventDefault()
    if (!prompt || busy) return
    const { node, action } = prompt
    let next: LibraryNode[]
    if (action === 'add' || action === 'rename') {
      const label = name.trim()
      if (!label) return
      if (action === 'add') {
        const folderId = node?.id ?? null
        const order = Math.max(-1, ...childrenOf(nodes, folderId).filter(({ order }) => order < Number.MAX_SAFE_INTEGER / 2).map(({ order }) => order)) + 1
        next = [...nodes, { id: crypto.randomUUID(), kind: 'folder', name: label, folderId, order }]
        if (folderId) expand(folderId)
      } else next = nodes.map((item) => item.id === node?.id ? { ...item, name: label } : item)
    } else if (node && action === 'remove') {
      next = moveNode(nodes, node.id, null, 'inside')
    } else if (node && node.kind === 'folder') {
      next = removeFolder(nodes, node, action === 'keep')
    } else next = nodes.filter(({ id }) => id !== node?.id)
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
      select(selection === drag.id ? null : drag.id)
      return
    }
    const destination = locate(drag.id, event.clientX, event.clientY)
    if (destination) drop(drag.id, destination)
  }

  const promptTitle = prompt?.action === 'add' ? 'New Folder' : prompt?.action === 'rename' ? 'Rename Folder'
    : prompt?.action === 'remove' ? 'Remove from Folder' : prompt?.action === 'keep' ? 'Delete Folder'
      : prompt?.node?.kind === 'folder' ? 'Delete Folder & Contents' : 'Delete Sheet'

  function renderPrompt() {
    if (!prompt) return null
    return <form ref={promptForm} tabIndex={-1} className="sheet-fields library-prompt" aria-label={promptTitle} onSubmit={confirm}>
      <h3>{promptTitle}</h3>
      {prompt.action === 'add' || prompt.action === 'rename' ? <label>Folder Name
        <input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} />
      </label> : <p>{prompt.action === 'remove' ? `Move ${prompt.node?.name} to the top level of this tab?`
        : prompt.action === 'keep' ? `Delete ${prompt.node?.name} and move its contents up one level?`
          : prompt.node?.kind === 'folder'
            ? `Permanently delete ${prompt.node.name}, ${subtreeSheets} ${subtreeSheets === 1 ? 'sheet' : 'sheets'}, and ${subtreeFolders} ${subtreeFolders === 1 ? 'subfolder' : 'subfolders'}?`
            : `Permanently delete ${prompt.node?.name}?`}</p>}
      <div className="inline-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setPrompt(null)}>Cancel</button>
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
            onClick={(event) => { if (event.detail === 0) select(selection === id ? null : id) }}
          >⠿</button>}
          {isFolder ? <button type="button" className="library-item" aria-expanded={expanded} onClick={() =>
            setOpen((ids) => expanded ? ids.filter((id) => id !== node.id) : [...ids, node.id])
          }><SheetIcon name="Folder" /> {name}<span aria-hidden="true"> {expanded ? '▾' : '▸'}</span></button> : draft
            ? <span className="library-item">{name}</span>
            : <a className="library-item sheet-record" aria-label={name} href={`#/character/${id}`}>
              {sheet?.sheet?.art ? <img src={sheet.sheet.art} alt="" /> : <span className="record-icon"><SheetIcon name="Details" /></span>}
              <span><b>{name}</b><small>{query && folderId && nodes.find(node => node.id === folderId)?.name + ' · '}
                {sheet?.sheet?.skills.length ?? 0} Skills · {sheet?.sheet?.flaws.length ?? 0} Flaws</small></span>
            </a>}
          {browsing && <button type="button" className="secondary-button library-kebab" aria-label={`Actions for ${name}`}
            aria-expanded={menu === id} onClick={() => { setPrompt(null); setMenu(menu === id ? null : id) }}>⋮</button>}
        </div>
        {draft && selection !== null && selection !== id && <div className="library-drop-choices inline-actions">
          {(['before', 'inside', 'after'] as const).filter((position) => canMoveNode(nodes, selection, id, position)).map((position) =>
            <button key={position} type="button" className="secondary-button" onClick={() => drop(selection, { anchor: id, position })}
              aria-label={`Place ${position} ${name}`}>{position === 'inside' ? 'Inside' : position === 'before' ? 'Before' : 'After'}</button>)}
        </div>}
        {menu === id && !draft && <div className="library-menu" role="group" data-menu={kind} aria-label={`Actions for ${name}`}>
          <div className="library-menu-buttons">{isFolder ? <>
            <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'add'} onClick={() => togglePrompt({ action: 'add', node })}>New Folder</button>
            <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'rename'} onClick={() => togglePrompt({ action: 'rename', node })}>Rename</button>
            <button type="button" className="secondary-button" title="Delete folder & keep contents" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'keep'} onClick={() => togglePrompt({ action: 'keep', node })}>Delete</button>
            <button type="button" className="secondary-button" title="Delete folder & contents" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'delete'} onClick={() => togglePrompt({ action: 'delete', node })}>Delete All</button>
          </> : <>
            {folderId && <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'remove'} onClick={() => togglePrompt({ action: 'remove', node })}><span>Remove from Folder</span></button>}
            <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.node?.id === id && prompt.action === 'delete'} onClick={() => togglePrompt({ action: 'delete', node })}><span>Delete Sheet</span></button>
          </>}</div>
          {prompt?.node?.id === id && renderPrompt()}
        </div>}
        {isFolder && expanded && <ul className="library-tree" aria-label={`Contents of ${name}`}>{renderRows(id, depth + 1)}</ul>}
      </li>
    })
  }

  return <section className="library" aria-label="Your Library" ref={headingRef} tabIndex={-1}>
    <header className="collection-head"><h2>{draft ? 'Organize sheets' : 'Saved sheets'}</h2>
    <div className="inline-actions library-toolbar">
      {draft ? <>
        <button type="button" className="primary-button" disabled={busy} onClick={() => void save(draft.before, draft.nodes, draft.revisions)}>Done</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { setDraft(null); select(null); setError('') }}>Cancel</button>
      </> : <>
        <button type="button" className="secondary-button" disabled={busy} aria-expanded={prompt?.action === 'add' && !prompt.node}
          onClick={() => togglePrompt({ action: 'add' })}>New Folder</button>
        <button type="button" className="secondary-button" disabled={busy || !nodes.length} onClick={() => {
          setMenu(null); setPrompt(null); setError(''); setSearch('')
          setDraft({ before: current, nodes: current, revisions: revisions() })
        }}>Organize</button>
      </>}
    </div>
    </header>
    {!draft && nodes.some(node => node.kind === 'sheet') && <label className="collection-search">Find a sheet<input type="search" value={search}
      onChange={event => { setSearch(event.target.value); setMenu(null); setPrompt(null) }} /></label>}
    <div className="library-outline">
      {draft && <>
        <p className="sheet-note">Drag a handle or select it to see placement buttons.</p>
        <button type="button" className="secondary-button library-root-drop" data-library-drop="" data-target={target?.anchor === null ? 'inside' : undefined}
          onClick={() => { if (selection) drop(selection, { anchor: null, position: 'inside' }) }}>Place at Top Level</button>
        <p className="visually-hidden" role="status">{selection ? `Selected ${nodes.find(({ id }) => id === selection)?.name}` : ''}</p>
      </>}
      {query && !matching.length ? <p className="empty-state">No matching sheets.</p> : nodes.length ? <ul className="library-tree">{renderRows(null)}</ul> :
        <p className="empty-state">Create a sheet to add it to this library.</p>}
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
    {prompt && !prompt.node && renderPrompt()}
  </section>
}
