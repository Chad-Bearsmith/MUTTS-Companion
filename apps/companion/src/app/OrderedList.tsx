import { useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export function OrderedList<T extends { id: string }>({ items, label, onChange, render }: {
  items: T[]
  label: (item: T) => string
  onChange: (items: T[]) => void
  render: (item: T, index: number) => ReactNode
}) {
  const group = useId()
  const start = useRef<number | null>(null)
  const [target, setTarget] = useState<number | null>(null)

  function drop(from: number, to: number) {
    if (to < 0 || to >= items.length || to === from) return
    const next = [...items]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }

  function indexAt(x: number, y: number) {
    const selector = `[data-reorder-group="${group}"]`
    const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(selector)
    return row ? Number(row.dataset.reorderIndex) : null
  }

  return <ol className="layout-order">{items.map((item, index) => <li key={`${item.id}-${items.filter(({ id }) => id === item.id).length > 1 ? index : ''}`}
    data-reorder-group={group} data-reorder-index={index} data-target={target === index ? 'inside' : undefined}>
    <div className="layout-reorder inline-actions">
      <button type="button" className="secondary-button drag-handle" aria-label={`Drag ${label(item)} to reorder`}
        tabIndex={-1} onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return
          start.current = index
          event.currentTarget.setPointerCapture(event.pointerId)
        }} onPointerMove={(event) => {
          if (start.current !== null) setTarget(indexAt(event.clientX, event.clientY))
        }} onPointerUp={(event) => {
          const to = indexAt(event.clientX, event.clientY)
          if (start.current !== null && to !== null) drop(start.current, to)
          start.current = null
          setTarget(null)
        }} onPointerCancel={() => { start.current = null; setTarget(null) }}>⠿</button>
      <button type="button" className="secondary-button" aria-label={`Move ${label(item)} Up`} disabled={index === 0}
        onClick={() => drop(index, index - 1)}>↑</button>
      <button type="button" className="secondary-button" aria-label={`Move ${label(item)} Down`} disabled={index === items.length - 1}
        onClick={() => drop(index, index + 1)}>↓</button>
    </div>
    {render(item, index)}
  </li>)}</ol>
}
