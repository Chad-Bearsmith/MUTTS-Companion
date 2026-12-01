import { useEffect, useState } from 'react'
import { applyAppearance, preferenceKey, readAppearance } from './appearance'
import type { Appearance } from './appearance'
import { SheetIcon } from './SheetIcon'

export function AppearanceControl() {
  const [preference, setPreference] = useState(readAppearance)

  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)')
    const refresh = () => applyAppearance(preference)
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === preferenceKey) setPreference(readAppearance())
    }
    refresh()
    system.addEventListener('change', refresh)
    window.addEventListener('storage', sync)
    return () => {
      system.removeEventListener('change', refresh)
      window.removeEventListener('storage', sync)
    }
  }, [preference])

  function change(value: Appearance) {
    applyAppearance(value)
    setPreference(value)
    try { localStorage.setItem(preferenceKey, value) } catch { /* Keep the in-memory choice. */ }
  }

  return <label className="appearance-control"><SheetIcon name="Appearance" /><span>Theme</span>
    <select aria-label="Color theme" value={preference} onChange={event => change(event.target.value as Appearance)}>
      <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
    </select>
  </label>
}
