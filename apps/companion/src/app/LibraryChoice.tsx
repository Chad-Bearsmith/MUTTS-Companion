import { useId, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { displayChoices, allChoices, buildSelection, copyNames, planSelection, type MatchAction, type ImportDecisions, looseChoices, categories, searchChoices, selectionLeaves, type Choice } from '@mutts/core/library/library-selection'
import { isSkillEntry, itemWarnings, type BuildEntry } from '@mutts/core/library/item-exchange'
import { parseTextItems, textDetails } from '@mutts/core/library/text-items'
import { TagChoices } from './TagChoices'
import { SheetIcon } from './SheetIcon'
import { ActionButton } from './ActionButton'

interface Props {
  nodes: Choice[]
  scopes?: string[]
  savedNames?: string[]
  build?: boolean
  fromLibrary?: boolean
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
  commit: (ids: Set<string>, entries: BuildEntry[], scope: string, updates: Set<string>, decisions: ImportDecisions) => void | Promise<void>
}

export function ChoiceDialog({owner,...props}: Props & {owner:string}) {
  const title = props.fromLibrary ? 'Add from Library' : props.build ? 'Import Skills & Flaws' : props.filename ? 'Import Sheets & Library' : 'Export Library'
  return <ChoiceFrame owner={props.filename ?? owner} title={title} close={props.close}><ChoiceBody {...props} /></ChoiceFrame>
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
    if (row.choices.some(c=>!c.selected)) { n.needsReview=true; n.points='—' }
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

function Tree({nodes, scopes, savedNames, build, fromLibrary, filename, existing=[], subordinate=false, preselect=!build, review, commit, close, tools, text}: Props) {
  const leaves = useMemo(()=>selectionLeaves(nodes),[nodes])
  const preset = (scope:string) => new Set(leaves.filter(n=>!n.blocked && (!scope || n.file===scope)).map(n=>n.id))
  const [scope,setScope] = useState('')
  const [local,setSelected] = useState(()=>preselect ? preset('') : new Set<string>())
  const selected = text ? new Set(leaves.filter(n=>!text.excluded.has(n.id)).map(n=>n.id)) : local
  const [updates,setUpdates] = useState(new Set<string>())
  const [query,setQuery] = useState('')
  const [expanded,setExpanded] = useState(new Set<string>())
  const [policy,setPolicy] = useState<MatchAction>('Skip')
  const [overrides,setOverrides] = useState(new Map<string,MatchAction>())
  const defaults = useMemo(()=>savedNames ? copyNames(leaves,savedNames) : new Map<string,string>(),[leaves,savedNames])
  const [renamed,setRenamed] = useState(new Map<string,string>())
  const copies = renamed.size ? new Map([...defaults,...renamed]) : defaults
  const [editing,setEditing] = useState<{node:Choice;name:string}>()
  const [confirming,setConfirming] = useState(false)
  const [searchOpen,setSearchOpen] = useState(new Set<string>())
  const [tab,setTab] = useState('')
  const [beforeSearch,setBeforeSearch] = useState('')
  const panelId = useId()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const tree = useRef<HTMLDivElement>(null)
  const searching = !!query.trim()
  const display = useMemo(()=>displayChoices(nodes),[nodes])
  const top = display.flatMap(n=>n.children ?? [])
  const direct = !!filename && !text && !fromLibrary && preselect && top.length===1 && !top[0].folder
  const actor = direct && top[0].actor ? top[0] : undefined
  const tabs = Object.entries(categories).filter(([id])=>fromLibrary ? ['skills','flaws'].includes(id) : !build || id!=='environment')
  if (text && nodes.some(n=>n.id==='review')) tabs.unshift(['review','Review'])
  const roots = new Map(nodes.map(n=>[n.id,n.children ?? []]))
  const active = roots.has(tab) ? tab : tabs.find(([id])=>roots.has(id))?.[0] ?? ''
  const filtered = useMemo(()=>new Map(display.map(n=>[n.id,searchChoices(n.children ?? [],query).visible])),[display,query])
  const visible = filtered.get(active) ?? []
  const caption = searching ? 'All Results' : categories[active as keyof typeof categories] ?? 'Review'
  const hits = selectionLeaves(visible)
  const eligible = hits.filter(n=>!n.blocked && !n.folder)
  const marked = eligible.filter(n=>selected.has(n.id)).length
  useLayoutEffect(()=>{ if (tree.current) tree.current.scrollTop=0 },[active,query])
  const matches = leaves.filter(n=>n.match)
  const plan = planSelection(nodes,selected,policy,overrides,copies)
  const {ids,replacements,skipped} = plan
  const chosen = leaves.filter(n=>ids.has(n.id))
  const {selected:byId,entries,available} = buildSelection(leaves,ids,existing)
  const skills=entries.filter(isSkillEntry).length, flaws=entries.length-skills
  const names = new Set(existing.map(e=>e.name))
  const duplicate = entries.some(e=>{
    if (names.has(e.name)) return true
    names.add(e.name)
    return false
  })
  const restore = review?.(ids)
  const changes = new Set([...updates].filter(id=>ids.has(id)))
  const empty = chosen.filter(n=>n.folder).length
  const search = build ? 'Search Skills, Flaws and sources…' : text ? 'Search Sheets and Files' : 'Search Sheets and Folders'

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
    const open = (searching ? searchOpen : expanded).has(n.id)
    const count = items.filter(i=>i.match).length
    const needsReview = n.needsReview || items.some(i=>i.needsReview && selected.has(i.id))
    const decision = plan.action(n)
    function fold() {
      const keys = open ? allChoices([n]).map(child=>child.id) : [n.id]
      if (searching) setSearchOpen(toggle(searchOpen,keys,!open))
      else setExpanded(toggle(expanded,keys,!open))
    }
    const entry = byId.get(n.id)
    const warnings = n.warnings ?? (entry && n.points!=='—' ? itemWarnings(entry,available,subordinate) : [])
    return <div key={n.id} className="choice-node">
      <div className="choice-row">
        {check(text && !n.children ? 'Import '+n.name : n.name,items)}
        {n.children ? <button type="button" className="choice-toggle" aria-expanded={open} aria-label={n.name}
          disabled={!text && !n.children.length} onClick={fold}>
          <SheetIcon name="Chevron" />{n.folder && <SheetIcon name="Folder" />}
          <span>{n.name}{n.description && <small>{n.description}</small>}</span>
          {needsReview ? <b className="choice-review">Needs Review</b> : count>0 && <span className="choice-existing">{count} existing</span>}
          <small>{n.folder && !n.children.length ? 'Empty' : items.filter(item=>!item.folder).length}</small>
        </button> : text ? <div className="choice-description">{text.content(n.id)}</div> : <>
          <div className="choice-description">{n.name}
            {direct && !actor && <small>{({character:'Character',enemy:'Enemy',skills:'Skill',flaws:'Flaw',environment:'Environmental Zone'})[active]}</small>}
            {needsReview && <small className="choice-warning">Needs Review</small>}
            {n.description && <small>{n.description}</small>}
            {!!n.build?.length && <details><summary>View Build</summary>{n.build.map((line,i)=><small key={i}>{line}</small>)}</details>}
            {n.blocked && n.entry && <small>Only Characters and Enemies can add an Independent.</small>}
            {n.match && n.name!==n.match.name && <small>Matches {n.match.name}</small>}
            {n.match?.copyOnly && <small className="choice-warning">Different sheet type · Copy only</small>}
            {n.match && decision==='Copy' && <small className="choice-copy">{copies.get(n.id)}</small>}
            {selected.has(n.id) && restore?.detail(n.id)}
            {warnings.map(message=><small className="choice-warning" key={message}>{message}</small>)}
          </div>
          {n.match ? <>
            {decision==='Copy' && <ActionButton className="choice-pencil" icon="Build" label={'Rename copy of '+n.name}
              disabled={!selected.has(n.id) || busy} onClick={()=>setEditing({node:n,name:copies.get(n.id)!})} />}
            <select className="choice-decision" data-choice={decision} aria-label={'Action for '+n.name}
              disabled={!selected.has(n.id) || busy} value={decision} onChange={e=>{
                const next=new Map(overrides)
                if (e.target.value==='default') next.delete(n.id)
                else next.set(n.id,e.target.value as MatchAction)
                setOverrides(next)
              }}>
              <option>Skip</option>
              {!n.match.copyOnly && <option>Replace</option>}
              <option>Copy</option>
              {overrides.has(n.id) && <option value="default">Use default ({n.match.copyOnly && policy==='Replace'?'Skip':policy})</option>}
            </select>
          </> : savedNames && !n.blocked && <span className="choice-new">New</span>}
          {n.points && <b>{n.points}</b>}
        </>}
      </div>
      {text && n.children && open && text.header(n.id)}
      {n.updateFolder && (open || !n.children?.length) && ids.has(n.id) && <div className="choice-extra">
        <input type="checkbox" aria-label={'Update Folder '+n.name} checked={updates.has(n.id)} disabled={busy}
          onChange={e=>setUpdates(toggle(updates,[n.id],e.target.checked))} /> Update Folder Name and Location
      </div>}
      {open && !!n.children?.length && <div className="choice-children">{n.children.map(row)}</div>}
    </div>
  }

  async function apply() {
    if (busy || !chosen.length) return
    if (replacements.size && !confirming) {
      setConfirming(true)
      return
    }
    setBusy(true)
    setError('')
    try {
      await commit(ids,entries,scope,changes,{copies:plan.copies,replacements})
      if (text) {
        setBusy(false)
        filter('')
      } else close()
    } catch (cause) {
      setConfirming(false)
      setPolicy('Skip')
      setOverrides(new Map())
      setRenamed(new Map())
      setUpdates(new Set())
      setError((cause as Error).message)
      setBusy(false)
    }
  }

  function filter(value:string) {
    setQuery(value)
    const result=searchChoices(nodes.flatMap(n=>n.children ?? []),value)
    setSearchOpen(result.expanded)
    if (!searching) setBeforeSearch(active)
    if (!value.trim()) setTab(searching ? beforeSearch : active)
    else {
      const hits=new Set(result.visible.map(n=>n.id))
      const matching=nodes.filter(n=>n.children?.some(child=>hits.has(child.id)))
      if (matching.length && !matching.some(n=>n.id===active)) setTab(matching[0].id)
    }
  }
  function selectTab(id:string) {
    setTab(id)
    document.getElementById(panelId+'-'+id)?.focus({preventScroll:true})
  }
  const tabBar = <div role="tablist" aria-label="Sheet Types" className="choice-tabs" data-count={tabs.length}
    onKeyDown={event=>{
      const enabled=tabs.map(([id])=>id).filter(id=>roots.has(id))
      const step=['ArrowLeft','ArrowUp'].includes(event.key)?-1:['ArrowRight','ArrowDown'].includes(event.key)?1:0
      if (!step || !enabled.length) return
      event.preventDefault()
      selectTab(enabled[(enabled.indexOf(active)+step+enabled.length)%enabled.length])
    }}>
    {tabs.map(([id,label])=>{
      const rows=filtered.get(id) ?? []
      const items=selectionLeaves(rows)
      const count=build && (id==='character' || id==='enemy') ? allChoices(rows).filter(n=>n.actor).length : items.filter(n=>!n.folder).length
      return <button type="button" role="tab" key={id} id={panelId+'-'+id}
        disabled={!roots.has(id) || busy || text?.busy} tabIndex={active===id?0:-1} aria-controls={panelId}
        aria-selected={active===id} aria-label={label} onClick={()=>selectTab(id)}>
        {label}<small className={items.some(n=>n.needsReview && selected.has(n.id)) || rows.some(n=>n.needsReview) ? 'choice-pending' : undefined}>{count}</small>
      </button>
    })}
  </div>
  const selectionCount=<small>{marked}<span className="choice-of"> of </span><span className="choice-slash">/</span>{eligible.length}<span className="choice-selected"> selected</span></small>
  const imported = chosen.length-empty
  const name = editing?.name.trim() ?? ''
  const taken = editing && [...savedNames ?? [],...leaves.map(n=>n.name),...[...copies].filter(([id])=>id!==editing.node.id).map(([,value])=>value)]
    .some(value=>value.trim().toLocaleLowerCase()===name.toLocaleLowerCase())
  const reviewRows: React.ReactNode[] = []
  function collect(rows:Choice[],path:string[]) {
    for (const n of rows) {
      if (n.children) collect(n.children,[...path,n.name])
      else if (replacements.has(n.id)) reviewRows.push(<li key={n.id}><strong>{n.match?.name}</strong>
        {n.match?.name!==n.name && <> → {n.name}</>}<small>{path.join(' › ')}</small></li>)
    }
  }
  if (confirming) collect(display,[])
  return <>
    {editing && <>
      <div className="choice-step">
        <h3>Rename Copy</h3>
        <label>Copy of {editing.node.name}<input autoFocus value={editing.name} onChange={e=>setEditing({...editing,name:e.target.value})} /></label>
        {taken && <small role="alert">This name is already in use.</small>}
      </div>
      <footer className="choice-footer">
        <button type="button" className="secondary-button" onClick={()=>setEditing(undefined)}>Back</button>
        <button type="button" className="primary-button primary" disabled={!name || taken} onClick={()=>{
          setRenamed(new Map(renamed).set(editing.node.id,name))
          setEditing(undefined)
        }}>Save Name</button>
      </footer>
    </>}
    {confirming && <>
      <div className="choice-step">
        <h3>Replace Existing Sheets?</h3>
        <strong className="choice-warning">{replacements.size} saved {replacements.size===1?'sheet':'sheets'} will be overwritten.</strong>
        <p>This includes current progress and tracked values.</p>
        <ul>{reviewRows}</ul>
      </div>
      <footer className="choice-footer">
        <button type="button" className="secondary-button" autoFocus disabled={busy} onClick={()=>setConfirming(false)}>Back</button>
        <button type="button" className="primary-button primary" disabled={busy} onClick={apply}>Replace &amp; Import</button>
      </footer>
    </>}
    <div className="choice-list" hidden={!!editing || confirming}>
      {!direct && <>
        {tabBar}
        <div className="choice-row choice-all">
          {check('Select All',leaves)}Select All
          <span className="choice-tab-check">{check(caption,hits)}{caption}</span>
          {selectionCount}
        </div>
      </>}
      {actor && <div className="choice-row choice-all choice-actor">{check('Select All',leaves)}
        <b>{actor.name}</b><span>{active==='enemy'?'Enemy':'Character'}</span>{selectionCount}
      </div>}
      {!!matches.length && !direct && <div className="choice-source choice-policy">
        {/* Keep Chromium's touch targeting from redirecting taps beside the field to the select. */}
        <b onClick={event=>event.stopPropagation()}>Existing Sheets <small>{matches.length} {matches.length===1?'match':'matches'}</small></b>
        <select aria-label="Existing Sheets" value={policy} disabled={busy} onChange={e=>setPolicy(e.target.value as MatchAction)}>
          <option value="Skip">Skip Existing</option>
          <option value="Replace">Replace Existing</option>
          <option value="Copy">Create Copies</option>
        </select>
      </div>}
      {tools}
      {!!scopes?.length && <label className="choice-source">Select Library<select value={scope} disabled={busy} onChange={e=>{
        const value=e.target.value
        setScope(value)
        setSelected(value==='/' ? new Set() : preset(value))
        filter('')
      }}>
        <option value="">All World Sheets, Items and Folders</option>
        {scopes.map(name=><option key={name}>{name}</option>)}
        <option value="/">Choose Individually</option>
      </select></label>}
      {!direct && <div className="choice-search"><SheetIcon name="Search" />
        <input type="search" placeholder={search} aria-label={search} value={query} onChange={e=>filter(e.target.value)} />
      </div>}
      <div className={'choice-tree'+(build || text || leaves[0]?.entry?' choice-build':'')} ref={tree}
        id={panelId} role={direct?undefined:'tabpanel'} aria-labelledby={direct?undefined:panelId+'-'+active}>
        {(actor?.children ?? visible).map(row)}
        {!visible.length && <p>{searching?'No matches found.':'No sheets or folders available.'}</p>}
      </div>
      {text?.notice}
      {duplicate && <small className="choice-warning">Matching names will create new copies. Nothing will be replaced.</small>}
      {restore?.notice && <small className="choice-warning">{restore.notice}</small>}
      {!!matches.length && !direct && <div className="choice-totals" aria-live="polite">
        <span>{imported-plan.copies.size-replacements.size} New</span>
        <span>{plan.copies.size} {plan.copies.size===1?'Copy':'Copies'}</span>
        <span>{replacements.size} Replacement{replacements.size===1?'':'s'}</span>
        <span>{skipped.size} Skipped</span>
      </div>}
      {!!changes.size && <small className="choice-warning">Updating {changes.size} existing folder{changes.size===1?'':'s'}.</small>}
      {error && <small role="alert">{error}</small>}
      <footer className="choice-footer">
        <strong aria-live="polite">{build && (!direct || actor) ?
          <><span>{skills}</span> Skill{skills===1?'':'s'} · <span>{flaws}</span> Flaw{flaws===1?'':'s'}</> :
          <><span>{imported}</span> {filename || text ? 'to import' : 'Selected'}</>}
          {!!empty && <small>+ {empty} Empty Folder{empty===1?'':'s'}</small>}
        </strong>
        <button type="button" disabled={busy || text?.busy} className="secondary-button" onClick={close}>{text?'Close':'Cancel'}</button>
        <button type="button" className="primary-button primary" aria-label={text?.button ?? (!filename && !build ? 'Export Library' : undefined)} disabled={!chosen.length || busy || restore?.disabled || text?.disabled} onClick={apply}>
          {fromLibrary?'Add':restore?.button ?? (filename || text?'Import':'Export')}
        </button>
      </footer>
    </div>
  </>
}
