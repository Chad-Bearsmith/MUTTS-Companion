import { useState } from 'react'
import type { FocusEvent } from 'react'

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

function compareNames(a: string, b: string) {
  return Number(!a.trim()) - Number(!b.trim()) || collator.compare(a.trim(), b.trim())
}

export function alphabetical<T>(entries: readonly T[], name: (entry: T) => string): T[] {
  return [...entries].sort((a, b) => compareNames(name(a), name(b)))
}

export function useDraftNameOrder() {
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  return {
    sort: <T extends { id: string; name: string }>(items: readonly T[]) =>
      alphabetical(items, (item) => editing?.id === item.id ? editing.name : item.name),
    events: (item: { id: string; name: string }) => ({
      onFocus: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(relatedTarget)) setEditing(item)
      },
      onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
        if (!currentTarget.contains(relatedTarget)) setEditing(null)
      },
    }),
  }
}
