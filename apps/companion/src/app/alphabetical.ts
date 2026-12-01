import { useState } from 'react'
import type { FocusEvent } from 'react'

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function compareNames(a: string, b: string) {
  return Number(!a.trim()) - Number(!b.trim()) || collator.compare(a.trim(), b.trim())
}

export function alphabetical<T>(entries: readonly T[], name: (entry: T) => string): T[] {
  return [...entries].sort((a, b) => compareNames(name(a), name(b)))
}

export function useDraftOrder<T extends { id: string }>() {
  const [editing, setEditing] = useState<T | null>(null)
  return {
    editingId: editing?.id,
    sortKey: (item: T) => editing?.id === item.id ? editing : item,
    events: (item: T) => ({
      onFocus: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(relatedTarget)) setEditing(item)
      },
      onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(relatedTarget)) setEditing(null)
      },
    }),
  }
}

export function useDraftNameOrder() {
  const drafts = useDraftOrder<{ id: string; name: string }>()
  return {
    sort: <T extends { id: string; name: string }>(items: readonly T[]) =>
      alphabetical(items, (item) => drafts.sortKey(item).name),
    events: drafts.events,
    editingId: drafts.editingId,
  }
}
