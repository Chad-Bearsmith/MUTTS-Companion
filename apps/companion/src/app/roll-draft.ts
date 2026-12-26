import { useState } from 'react'

// Drafts stay on this seat. Never broadcast unconfirmed choices or apply a saved
// confirmation against a different preview. A different payment gets a fresh key.
export function useRollDraft<T>(id: string, initial: T) {
  const key = 'mutts.draft.' + id
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? initial
    } catch {
      return initial
    }
  })
  return [
    value,
    (next: T) => {
      set(next)
      try {
        sessionStorage.setItem(key, JSON.stringify(next))
      } catch {
        /* keep in memory */
      }
    },
  ] as const
}
