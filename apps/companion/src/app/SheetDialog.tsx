import { useLayoutEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SheetIcon } from './SheetIcon'
import { ActionButton } from './ActionButton'

export function SheetDialog({ title, caption, emblem, tools, children, onClose, busy, wide, required }: {
  title: string; caption?: string; emblem?: 'Bane' | 'Boon'; tools?: ReactNode; children: ReactNode
  onClose: () => void; busy?: boolean; wide?: boolean; required?:boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return createPortal(<dialog ref={dialog} data-emblem={emblem} aria-labelledby={id} className={'sheet-dialog' + (wide ? ' entry-dialog' : '')}
    onCancel={e => { e.preventDefault(); if (!busy&&!required) onClose() }}>
    <header>{emblem && <SheetIcon name={emblem}/>}<div>{caption && <small>{caption}</small>}<h2 id={id}>{title}</h2></div>
      {tools}{!required&&<ActionButton icon="Close" label="Close" disabled={busy} onClick={onClose}/>}</header>
    <div className="dialog-body">{children}</div>
  </dialog>, document.body)
}
