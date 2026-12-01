import { Fragment, useId } from 'react'
import type { ReactNode } from 'react'
import { isListKind, standardSections } from '@mutts/core/domain/sheet-layout'
import type { LayoutEntry, ListKind, StandardSection } from '@mutts/core/domain/sheet-layout'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { SummaryFields } from './sheet-display'

export type ListRender = {
  title: string
  nativeFields?: NativeFieldSetting[]
  arranged?: boolean
  listKey?: string
  headingId: string
  contains: (entry: LayoutEntry) => boolean
  fields: ReactNode
  entryFields: (id: string) => ReactNode
  summaryFields?: (id: string) => SummaryFields
}

export type SheetListRenderers = Partial<Record<ListKind, (list: ListRender) => ReactNode>>

export function SheetLayoutView({ sections, standard, lists }: {
  sections: readonly StandardSection[]
  standard: Partial<Record<StandardSection, ReactNode | ((nativeFields?: NativeFieldSetting[]) => ReactNode)>>
  lists: SheetListRenderers
}) {
  const id = useId()
  return sections.map(section => {
    const view = standard[section]
    return <Fragment key={section}>{isListKind(section)
      ? lists[section]?.({ title: standardSections[section], headingId: id + section, contains: () => true, fields: null, entryFields: () => null })
      : typeof view === 'function' ? view() : view}</Fragment>
  })
}
