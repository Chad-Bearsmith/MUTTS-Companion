import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { nativeFieldSettings, visibleNativeField } from '@mutts/core/domain/native-sheet-fields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { PlayControl, SheetMode, StandardSection } from '@mutts/core/domain/sheet-layout'

export type FieldViews = Partial<Record<string, (label?: string) => ReactNode>>
export type NativeFieldDraw = (id: string) => ReactNode

export function NativeFields({ section, settings, mode, views, defaults, legacyHidden }: {
  section: StandardSection
  settings?: NativeFieldSetting[]
  mode: SheetMode
  views: FieldViews
  defaults?: (draw: NativeFieldDraw) => ReactNode
  legacyHidden?: readonly PlayControl[]
  entryId?: string
}) {
  const order = nativeFieldSettings(section, settings, legacyHidden)
  const draw = (id: string) => {
    const entry = order.find((item) => item.id === id)
    return entry && visibleNativeField(entry, mode) ? views[id]?.(entry.label) : null
  }

  if (defaults) return defaults(draw)
  return order.map(entry => <Fragment key={entry.id}>{draw(entry.id)}</Fragment>)
}
