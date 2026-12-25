import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { includeParents, looseChoices, matchingChoices, selectionLeaves, type Choice } from '@mutts/core/library/library-selection'
import { isSkillEntry, itemWarnings, type BuildEntry } from '@mutts/core/library/item-exchange'
import { parseTextItems, textDetails } from '@mutts/core/library/text-items'
import { TagChoices } from './TagChoices'
import { SheetIcon } from './SheetIcon'
import { ActionButton } from './ActionButton'

interface Props {
  nodes: Choice[]
  scopes?: string[]
  build?: boolean
  source?: string
  text?: {
    excluded: Set<string>
    exclude: (ids:Set<string>)=>void
    header: (id:string)=>React.ReactNode
    content: (id:string)=>React.ReactNode
    disabled: boolean
    button: string
    notice: React.ReactNode
    busy: boolean
  }
  tools?: React.ReactNode
  preselect?: boolean
  filename?: string
  existing?: BuildEntry[]
  subordinate?: boolean
  close: () => void
  review?: (ids: Set<string>) => {
    button: string
    disabled: boolean
    notice: string
    detail: (id:string)=>React.ReactNode
  }
  commit: (ids: Set<string>, entries: BuildEntry[], scope: string, updates: Set<string>) => void | Promise<void>
}

export function ChoiceDialog({owner,...props}: Props & {owner:string}) {
  const title = props.build ? 'Import Skills & Flaws' : props.filename ? 'Import Sheets & Library' : 'Export Library'
  return <ChoiceFrame owner={owner} title={title} close={props.close}><ChoiceBody {...props} /></ChoiceFrame>
}

export function ChoiceFrame({owner,title,close,children}: {owner:string; title:string; close:()=>void; children:React.ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{ ref.current?.showModal() },[])
  return createPortal(<dialog ref={ref} className="portrait-dialog library-choice" aria-label={title}
    data-update-pending="true" onClose={close}>
    <div className="choice-header">
      <div><small>{owner}</small><h2>{title}</h2></div>
      <ActionButton icon="Close" label="Close Dialog" onClick={close} />
    </div>
    {children}
  </dialog>,document.body)
}

function toggle(previous: Set<string>, ids: string[], on: boolean) {
  const next = new Set(previous)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

export function ChoiceBody(props:Props) {
  return props.source!==undefined ? <BuildText {...props} source={props.source} /> : <Tree {...props} />
}

function BuildText(props:Props & {source:string}) {
  const [draft,setDraft] = useState(props.source)
  const parse = (source:string,definitions={})=>({source,definitions,...parseTextItems(source,()=>crypto.randomUUID(),undefined,definitions)})
  const [file,setFile] = useState(()=>parse(draft))
  const [version,setVersion] = useState(0)
  const nodes = looseChoices(file.rows.map(r=>r.entry),props.subordinate)
  const rows = new Map(file.rows.map(r=>[r.entry.id,r]))
  const lines = new Map(file.rows.map(r=>[String(r.line),r]))
  // Reparsing a Tag choice issues new build IDs. Keep checkbox identity on its source line.
  for (const group of nodes) for (const n of group.children ?? []) {
    const row = rows.get(n.id)!
    n.id = String(row.line)
    if (row.choices.some(c=>!c.selected)) n.points='—'
  }
  const dirty = draft!==file.source
  const tools = <details className="choice-editor" open={!!file.errors.length || undefined}>
    <summary>Edit Text</summary>
    <textarea aria-label="Source Text" rows={5} value={draft} onChange={e=>setDraft(e.target.value)} />
    <button type="button" className="secondary-button" disabled={!dirty} onClick={()=>{
      setFile(parse(draft))
      setVersion(version+1)
    }}>Update Preview</button>
    {file.errors.map((message,i)=><small role="alert" key={i}>{message}</small>)}
  </details>
  return <Tree key={version} {...props} nodes={nodes} preselect tools={tools} review={ids=>{
    const pending = file.rows.some(row=>ids.has(String(row.line)) && row.choices.some(c=>!c.selected))
    return {
      button:'Import', disabled:dirty || pending || !!file.errors.length,
      notice:dirty?'Update the preview to use your edits.':pending?'Choose a definition for each selected Tag.':'',
      detail:id=>{
        const row = lines.get(id)
        if (!row) return null
        return <>
          {[...textDetails(row.entry),...row.notes].map((note,i)=><small key={i}>{note}</small>)}
          <TagChoices choices={row.choices} onChoose={(key,value)=>setFile(parse(file.source,{...file.definitions,[key]:value}))} />
        </>
      },
    }
  }} />
}

function Tree({nodes, scopes, build, filename, existing=[], subordinate=false, preselect=!build, review, commit, close, tools, text}: Props) {
  const leaves = selectionLeaves(nodes)
  const preset = (scope:string) => new Set(leaves.filter(n=>!n.blocked && !n.replace && (!scope || n.file===scope)).map(n=>n.id))
  const [scope,setScope] = useState('')
  const [local,setSelected] = useState(()=>preselect ? preset('') : new Set<string>())
  const selected = text ? new Set(leaves.filter(n=>!text.excluded.has(n.id)).map(n=>n.id)) : local
  const [updates,setUpdates] = useState(new Set<string>())
  const [query,setQuery] = useState('')
  const [expanded,setExpanded] = useState(()=>new Set<string>(build || nodes.some(n=>n.children?.[0]?.entry) ?
    nodes.slice(0,2).flatMap(n=>[n.id,...n.children?.filter(c=>c.children).map(c=>c.id) ?? []]) :
    [nodes[0]?.id,nodes[0]?.children?.[0]?.id].filter((id):id is string=>!!id)))
  const [folded,setFolded] = useState(new Set<string>())
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const tree = useRef<HTMLDivElement>(null)
  const visible = matchingChoices(nodes,query)
  const searching = !!query.trim()
  const chosen = leaves.filter(n=>selected.has(n.id))
  const entries = chosen.flatMap(n=>n.entry ? [n.entry] : [])
  const available = [...existing,...entries].filter(isSkillEntry)
  const names = new Set(existing.map(e=>e.name))
  const duplicate = entries.some(e=>{
    if (names.has(e.name)) return true
    names.add(e.name)
    return false
  })
  const ids = includeParents(nodes,selected)
  const restore = review?.(ids)
  const replacements = chosen.filter(n=>n.replace).length
  const changes = new Set([...updates].filter(id=>ids.has(id)))
  const empty = chosen.filter(n=>n.folder).length
  const search = build ? 'Search Skills and Flaws' : text ? 'Search Sheets and Files' : 'Search Sheets and Folders'

  function check(name:string, rows:Choice[]) {
    const ids = rows.filter(n=>!n.blocked).map(n=>n.id)
    const count = ids.filter(id=>selected.has(id)).length
    return <input type="checkbox" aria-label={name} checked={!!count && count===ids.length}
      ref={node=>{if(node) node.indeterminate=count>0 && count<ids.length}}
      disabled={!ids.length || busy || text?.busy} onChange={e=>text ?
        text.exclude(toggle(text.excluded,ids,!e.target.checked)) : setSelected(toggle(selected,ids,e.target.checked))} />
  }

  function row(n: Choice) {
    const items = selectionLeaves([n])
    const open = searching || text ? !folded.has(n.id) : expanded.has(n.id)
    const warnings = n.warnings ?? (n.entry && n.points!=='—' && selected.has(n.id) ? itemWarnings(n.entry,available,subordinate) : [])
    return <div key={n.id} className="choice-node">
      <div className="choice-row">
        {check(text && !n.children ? 'Import '+n.name : n.name,items)}
        {n.children ? <button type="button" className="choice-toggle" aria-expanded={open} aria-label={n.name}
          disabled={!text && !n.children.length} onClick={()=>searching || text ? setFolded(toggle(folded,[n.id],open)) : setExpanded(toggle(expanded,[n.id],!open))}>
          <SheetIcon name="Chevron" />{n.folder && <SheetIcon name="Folder" />}
          <span>{n.name}{n.description && <small>{n.description}</small>}</span><small>{items.filter(item=>!item.folder).length}</small>
        </button> : text ? <div className="choice-description">{text.content(n.id)}</div> : <>
          <div className="choice-description">{n.name}
            {n.description && <small>{n.description}</small>}
            {!!n.build?.length && <details><summary>View Build</summary>{n.build.map((line,i)=><small key={i}>{line}</small>)}</details>}
            {n.blocked && n.entry && <small>Only Characters and Enemies can add an Independent.</small>}
            {n.replace && selected.has(n.id) && <small className="choice-warning">Replace Existing</small>}
            {selected.has(n.id) && restore?.detail(n.id)}
            {warnings.map(message=><small className="choice-warning" key={message}>{message}</small>)}
          </div>
          {n.points && <b>{n.points}</b>}
        </>}
      </div>
      {text && n.children && open && text.header(n.id)}
      {n.updateFolder && ids.has(n.id) && <div className="choice-extra">
        <input type="checkbox" aria-label={'Update Folder '+n.name} checked={updates.has(n.id)} disabled={busy}
          onChange={e=>setUpdates(toggle(updates,[n.id],e.target.checked))} /> Update Folder Name and Location
      </div>}
      {open && !!n.children?.length && <div className="choice-children">{n.children.map(row)}</div>}
    </div>
  }

  async function apply() {
    if (busy || !chosen.length) return
    setBusy(true)
    try {
      await commit(ids,entries,scope,changes)
      if (text) {
        setBusy(false)
        filter('')
      } else close()
    } catch (cause) {
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  function filter(value:string) {
    setQuery(value)
    setFolded(new Set())
    if (tree.current) tree.current.scrollTop=0
  }
  const all = searching ? 'Select Matches' : 'Select All'
  const hits = selectionLeaves(visible)
  return <>
    {filename && <div className="choice-source">Source File<span title={filename}>{filename}</span></div>}
    {tools}
    {scopes && <label className="choice-source">Select Library<select value={scope} disabled={busy} onChange={e=>{
      const value=e.target.value
      setScope(value)
      setSelected(value==='/' ? new Set() : preset(value))
      filter('')
    }}>
      <option value="">All World Sheets, Items and Folders</option>
      {scopes.map(name=><option key={name}>{name}</option>)}
      <option value="/">Choose Individually</option>
    </select></label>}
    <div className="choice-search"><SheetIcon name="Search" />
      <input type="search" placeholder={search} aria-label={search} value={query} onChange={e=>filter(e.target.value)} />
    </div>
    <div className="choice-row choice-all">{check(all,hits)}{all}
      {searching && <small>{hits.length} Found</small>}
    </div>
    <div className={'choice-tree'+(build || text || leaves[0]?.entry?' choice-build':'')} ref={tree}>
      {visible.map(row)}
      {!visible.length && <p>{searching?'No matches found.':'No sheets or folders available.'}</p>}
    </div>
    {text?.notice}
    {duplicate && <small className="choice-warning">Matching names will create new copies. Nothing will be replaced.</small>}
    {restore?.notice && <small className="choice-warning">{restore.notice}</small>}
    {!!replacements && <small className="choice-warning">{replacements} selected for replacement, including their current builds and play state.</small>}
    {!!changes.size && <small className="choice-warning">Updating {changes.size} existing folder{changes.size===1?'':'s'}.</small>}
    {error && <small role="alert">{error}</small>}
    <footer className="choice-footer">
      <strong aria-live="polite"><span>{chosen.length-empty}</span> Selected
        {!!empty && <small>+ {empty} Empty Folder{empty===1?'':'s'}</small>}
      </strong>
      <button type="button" disabled={busy || text?.busy} className="secondary-button" onClick={close}>{text?'Close':'Cancel'}</button>
      <button type="button" className="primary-button primary" disabled={!chosen.length || busy || restore?.disabled || text?.disabled} onClick={apply}>
        {text?.button ?? restore?.button ?? (replacements?'Import & Replace':filename?'Import':'Export Library')}
      </button>
    </footer>
  </>
}
