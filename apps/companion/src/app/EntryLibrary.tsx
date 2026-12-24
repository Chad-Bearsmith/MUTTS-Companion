import { useContext } from 'react'
import { isSkillEntry } from '@mutts/core/library/item-exchange'
import { type SavedEntry } from '../domain/saved-entries'
import { LibraryActions } from './CharacterActions'
import { EntryContext } from './entry-context'
import { ExportEntry } from './ItemExchange'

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
