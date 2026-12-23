import { useContext, useState } from 'react'
import { isSkillEntry, type EntryKind } from '@mutts/core/library/item-exchange'
import { entryKind, type SavedEntry } from '../domain/saved-entries'
import { LibraryActions } from './CharacterActions'
import { EntryContext } from './entry-context'
import { downloadEntries, ExportEntry, ImportEntries } from './ItemExchange'

export function EntryActions({row, onAction, dirty}: {
  row: SavedEntry; dirty?: boolean
  onAction: (row: SavedEntry, action:'duplicate'|'delete')=>Promise<void>
}) {
  const library=useContext(EntryContext)!
  const siblings=library.saved.map(r=>r.entry).filter(isSkillEntry)
  return <LibraryActions name={row.name} kind={isSkillEntry(row.entry)?'skill':'flaw'} dirty={dirty}
    exportButton={disabled=><ExportEntry entry={row.entry} skills={siblings}
      button={open=><button className="secondary-button" type="button" disabled={disabled} onClick={open}>Export</button>} />}
    onDuplicate={()=>onAction(row,'duplicate')} onDelete={()=>onAction(row,'delete')} />
}

export function EntryFiles({kind}: {kind:EntryKind}) {
  const library=useContext(EntryContext)!
  const rows=library.saved.map(row=>row.entry).filter(entry=>entryKind(entry)===kind)
  const label=kind==='skills'?'Skills':'Flaws'
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  return <section className="panel backups" aria-labelledby="backups-title">
    <h2 id="backups-title">Import &amp; Export</h2>
    <div className="backup-workflows">
      <div className="transfer-export"><div><button className="secondary-button" type="button" disabled={!rows.length} onClick={()=>{
        setError('')
        try {downloadEntries(rows,'mutts-'+kind+'.json')}
        catch (cause) {setError((cause as Error).message)}
      }}>Export {label}</button></div></div>
      <ImportEntries panel kind={kind} owner={'Saved '+label} existing={rows} skills={rows.filter(isSkillEntry)} subordinate={false}
        onImport={async copy=>{
          await library.add(copy[kind])
          setMessage('Imported '+copy[kind].length+' '+(copy[kind].length===1?label.slice(0,-1):label)+'.')
        }} />
    </div>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>
}
