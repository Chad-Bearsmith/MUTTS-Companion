export type Appearance = 'system' | 'light' | 'dark'
export const preferenceKey = 'mutts-appearance'

export function readAppearance(): Appearance {
  try {
    const saved = localStorage.getItem(preferenceKey)
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* The control still works for this visit. */ }
  return 'system'
}

export function applyAppearance(preference: Appearance) {
  const dark = preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#33262a' : '#50292f')
}
