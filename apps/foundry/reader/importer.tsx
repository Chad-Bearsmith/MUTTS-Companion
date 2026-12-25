import {ChoiceBody} from '../../companion/src/app/LibraryChoice'
import {flushSync} from 'react-dom'
import {createRoot} from 'react-dom/client'
import type {ComponentProps} from 'react'
import type {BuildEntry} from '@mutts/core/library/item-exchange'
import {EntryContext} from '../../companion/src/app/entry-context'
import {entryRecord} from '../../companion/src/domain/saved-entries'
import {TextImport} from '../../companion/src/app/TextImport'

// Keep the Companion picker available for adding more files and for browsers
// that require another user gesture after loading the review screen.
export function mountImporter(host: HTMLElement, onImport: ComponentProps<typeof TextImport>['onImport'], existing: BuildEntry[]) {
  const root=createRoot(host)
  const saved=existing.map(entry=>entryRecord({entry}))
  const library={saved, add:(entries:BuildEntry[])=>onImport(entries.map(entry=>entryRecord({entry})))}
  flushSync(()=>root.render(<EntryContext.Provider value={library}>
    <TextImport embedded close={()=>host.closest('dialog')?.close()} onImport={async records=>{
      await onImport(records)
      for (const record of records) if ('entry' in record) saved.push(record)
    }} />
  </EntryContext.Provider>))
  host.querySelector<HTMLInputElement>('input[type=file]')?.click()
  return ()=>root.unmount()
}

export function mountChoice(host: HTMLElement, props: ComponentProps<typeof ChoiceBody>) {
  const root=createRoot(host)
  flushSync(()=>root.render(<ChoiceBody {...props} />))
  return ()=>root.unmount()
}
