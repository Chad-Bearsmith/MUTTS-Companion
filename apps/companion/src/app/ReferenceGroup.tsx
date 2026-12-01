import { useId, useState } from 'react'
import type { ReactNode } from 'react'

export function ReferenceGroup({ title, count, filtered, children }: {
  title: string; count: number; filtered: boolean; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return <section className="reference-group" aria-label={title}>
    <h3 className="group-bar">{filtered ? title : <button type="button" aria-label={title} aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(!expanded)}>{title}<small aria-hidden="true">{count}</small></button>}</h3>
    <div id={id} hidden={!filtered && !expanded}>{(filtered || expanded) && children}</div>
  </section>
}
