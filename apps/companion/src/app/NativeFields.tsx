import { createContext, Fragment, useContext } from 'react'
import type { ReactNode } from 'react'
import { nativeFieldSettings, nativeSheetFields, orderedLayoutFields, visibleNativeField } from '@mutts/core/domain/native-sheet-fields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { LayoutField, PlayControl, SheetMode, StandardSection } from '@mutts/core/domain/sheet-layout'

export type FieldViews = Partial<Record<string, (label?: string) => ReactNode>>
export type NativeFieldDraw = (id: string) => ReactNode

export const FieldOrderContext = createContext<{
  section: StandardSection
  fields: LayoutField[]
  order: string[]
  render: (field: LayoutField, entryId?: string) => ReactNode
} | null>(null)

export function NativeFields({ section, settings, mode, views, defaults, legacyHidden, entryId }: {
  section: StandardSection
  settings?: NativeFieldSetting[]
  mode: SheetMode
  views: FieldViews
  defaults?: (draw: NativeFieldDraw) => ReactNode
  legacyHidden?: readonly PlayControl[]
  entryId?: string
}) {
  const context = useContext(FieldOrderContext)
  const mixed = context?.section === section && (!['skills', 'flaws', 'banes', 'boons', 'counters'].includes(section) || entryId)
    ? context : null
  const order = nativeFieldSettings(section, settings, legacyHidden)
  const visible: ReactNode[] = []
  const required: ReactNode[] = []
  const draw = (id: string) => {
    const entry = order.find((item) => item.id === id)
    return entry && visibleNativeField(entry, mode) ? views[id]?.(entry.label) : null
  }

  if (!mixed && !settings?.length && defaults) return defaults(draw)
  for (const { id, native: entry, field: custom } of orderedLayoutFields(order, mixed?.fields ?? [], mixed?.order)) {
    if (custom) {
      visible.push(<Fragment key={id}>{mixed?.render(custom, entryId)}</Fragment>)
      continue
    }
    if (!entry) continue
    const node = views[entry.id]?.(entry.label)
    if (!node) continue
    const field = <Fragment key={entry.id}>{node}{entry.calculation &&
      <small className="sheet-note">{entry.calculation.scope === 'rules' ? 'Pack Rules Formula' : 'Pack Display Formula'}</small>}
    </Fragment>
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
