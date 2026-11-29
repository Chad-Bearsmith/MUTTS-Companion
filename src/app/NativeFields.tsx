import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { nativeFieldSettings, nativeSheetFields, visibleNativeField } from '../domain/native-sheet-fields'
import type { NativeFieldSetting } from '../domain/native-sheet-fields'
import type { PlayControl, SheetMode, StandardSection } from '../domain/sheet-layout'

export type FieldViews = Partial<Record<string, (label?: string) => ReactNode>>
export type NativeFieldDraw = (id: string) => ReactNode

export function NativeFields({ section, settings, mode, views, defaults, legacyHidden }: {
  section: StandardSection
  settings?: NativeFieldSetting[]
  mode: SheetMode
  views: FieldViews
  defaults?: (draw: NativeFieldDraw) => ReactNode
  legacyHidden?: readonly PlayControl[]
}) {
  const order = nativeFieldSettings(section, settings, legacyHidden)
  const visible: ReactNode[] = []
  const required: ReactNode[] = []
  const draw = (id: string) => {
    const entry = order.find((item) => item.id === id)
    return entry && visibleNativeField(entry, mode) ? views[id]?.(entry.label) : null
  }

  if (!settings?.length && defaults) return defaults(draw)
  for (const entry of order) {
    const node = views[entry.id]?.(entry.label)
    if (!node) continue
    const field = <Fragment key={entry.id}>{node}</Fragment>
    if (visibleNativeField(entry, mode)) visible.push(field)
    else if (mode === 'build' && nativeSheetFields[section].some(({ id, required }) => id === entry.id && required)) required.push(field)
  }
  return <>
    {visible}
    {required.length > 0 && <details className="sheet-item required-native-fields">
      <summary>Required Fields</summary>
      <div className="sheet-fields">{required}</div>
    </details>}
  </>
}
