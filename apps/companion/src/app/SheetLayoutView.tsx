import { orderedLayoutFields } from '@mutts/core/domain/native-sheet-fields'
import type { SummaryFields } from './sheet-display'
import { entryNumberValues, layoutCalculator } from '@mutts/core/domain/layout-calculation'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import type { EntityPlay } from '@mutts/core/domain/play'
import { FieldOrderContext } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import { useId } from 'react'
import type { ReactNode } from 'react'
import { belongsToList, layoutSections, listKindOf, listPlacement, readLayoutValue, sectionVisibility, standardSections, visibleIn } from '@mutts/core/domain/sheet-layout'
import type { LayoutSection, LayoutEntry, LayoutField, LayoutValue, ListKind, SheetLayout, SheetMode, StandardSection } from '@mutts/core/domain/sheet-layout'
import { Check } from './Check'

function LayoutInput({ field, value, onChange, live, calculated }: {
  field: LayoutField
  value: LayoutValue | undefined
  onChange: (value: LayoutValue) => void
  live: boolean
  calculated?: number | string
}) {
  const id = useId()
  if (field.kind === 'divider') return <hr className="sheet-divider layout-field-divider" />
  if (field.kind === 'calculated' || field.kind === 'conditional') return <div className="sheet-fields layout-input">
    <label htmlFor={id}>{field.label}</label>
    <output id={id}>{calculated ?? 'Unavailable'}</output>
    {field.help && <p className="sheet-note">{field.help}</p>}
  </div>
  if (field.kind === 'checkbox') return <div className="sheet-fields">
    <Check label={field.label} caption={field.label} checked={value === true} onChange={onChange} />
    {field.help && <p className="sheet-note">{field.help}</p>}
  </div>

  function save(value: string) {
    onChange(field.kind === 'number' && value !== '' ? Number(value) : value)
  }

  const shown = typeof value === 'string' || typeof value === 'number' ? value : ''
  const shared = { id, 'aria-describedby': field.help ? id + '-help' : undefined }
  return <div className="sheet-fields layout-input">
    <label htmlFor={id}>{field.label}</label>
    {field.kind === 'select' ? <select {...shared} value={shown} onChange={(event) => save(event.target.value)}>
      <option value="">Select a value</option>
      {!!shown && !field.options.includes(String(shown)) && <option value={shown}>Saved value · {shown}</option>}
      {field.options.map((option) => <option key={option}>{option}</option>)}
    </select> : field.kind === 'textarea' ? <textarea {...shared} key={live ? undefined : shown} defaultValue={shown} maxLength={20000}
      onChange={live ? (event) => save(event.target.value) : undefined}
      onBlur={live ? undefined : (event) => { if (event.target.value !== String(shown)) save(event.target.value) }} />
      : <input {...shared} key={live ? undefined : shown} defaultValue={shown}
        type={field.kind} step={field.kind === 'number' ? 'any' : undefined} maxLength={20000}
        onChange={live ? (event) => save(event.target.value) : undefined}
        onBlur={live ? undefined : (event) => { if (event.target.value !== String(shown)) save(event.target.value) }} />}
    {field.help && <p id={id + '-help'} className="sheet-note">{field.help}</p>}
  </div>
}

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

export type SheetListRenderers = Record<ListKind, (list: ListRender) => ReactNode>

export function SheetLayoutView({ layout, sections: selectedSections, mode, standard, lists, sheet, state, scope, onChange }: {
  layout?: SheetLayout
  sections?: readonly StandardSection[]
  mode: SheetMode
  standard: Partial<Record<StandardSection, ReactNode | ((nativeFields?: NativeFieldSetting[]) => ReactNode)>>
  lists: SheetListRenderers
  sheet: CharacterSheet
  state?: EntityPlay
  scope: string
  onChange: (field: LayoutField, value: LayoutValue, entryId?: string) => void
}) {
  function renderField(section: LayoutSection, field: LayoutField, entryId?: string) {
    if (!visibleIn(field.visibility, mode)) return null
    const calculated = field.formula && layout
      ? layoutCalculator(sheet, layout, section, entryId, entryNumberValues(section, entryId, sheet, state)).calculate(field)
      : undefined
    return <LayoutInput key={field.id} field={field} value={readLayoutValue(sheet.layoutValues, scope, field, entryId)}
      calculated={calculated} live={mode === 'build'} onChange={(value) => onChange(field, value, entryId)} />
  }

  const headingPrefix = useId()
  const sections = layoutSections(layout)
  if (!layout && mode === 'play') {
    const index = sections.findIndex(({ id }) => id === 'enemy')
    const [enemy] = sections.splice(index, 1)
    sections.splice(sections.findIndex(({ id }) => id === 'trackers'), 0, enemy)
  }
  const ordered = selectedSections && !layout ? selectedSections.flatMap(id => sections.filter(section => section.id === id)) : sections
  return ordered.map((section) => {
    if (!visibleIn(sectionVisibility(section), mode)) return null
    if (section.kind === 'custom' && section.divider) {
      if (!layout?.sectionDividers && section.id.startsWith('divider-before-')) {
        const target = sections.find(({ id }) => id === section.id.slice(15))
        if (target && !visibleIn(sectionVisibility(target), mode)) return null
      }
      return <hr key={section.id} className="sheet-divider layout-section-divider" />
    }
    const title = section.kind === 'standard' ? standardSections[section.id] : section.title
    const headingId = headingPrefix + '-' + section.id
    const kind = listKindOf(section)
    const sectionFields = section.fields ?? []
    const fieldOrder = section.kind === 'custom' ? undefined : section.fieldOrder
    const inputs = !kind && fieldOrder ? null : sectionFields.map((field) => renderField(section, field)).filter(Boolean)
    const arrange = (sectionId: StandardSection, fields: LayoutField[], children: ReactNode) =>
      <FieldOrderContext.Provider key={section.id} value={fieldOrder
        ? { section: sectionId, fields, order: fieldOrder, render: (field, entryId) => renderField(section, field, entryId) }
        : null}>{children}</FieldOrderContext.Provider>

    if (kind && section.kind !== 'custom') {
      const listKey = section.kind === 'list' ? listPlacement(scope, section) : undefined
      const entryFields = section.entryFields ?? []
      return arrange(kind, entryFields, lists[kind]({
        title, headingId, listKey, fields: inputs, arranged: fieldOrder !== undefined, nativeFields: section.nativeFields,
        contains: (entry) => belongsToList(layout, scope, kind, entry, listKey),
        entryFields: (id) => !fieldOrder && entryFields.map((field) => renderField(section, field, id)),
        summaryFields: layout && entryFields.some(({ summary }) => summary) ? (id) => {
          const calculator = layoutCalculator(sheet, layout, section, id, entryNumberValues(section, id, sheet, state))
          const result: SummaryFields = {}
          for (const { field } of orderedLayoutFields([], entryFields, fieldOrder)) {
            if (!field?.summary || !visibleIn(field.summary.visibility, mode)) continue
            const value = field.formula ? calculator.calculate(field) : readLayoutValue(sheet.layoutValues, scope, field, id)
            if (value === undefined || value === '') continue
            const text = typeof value === 'boolean' ? value ? 'Yes' : 'No' : String(value)
            const position = field.summary.position
            const atPosition = result[position] ??= []
            atPosition.push(field.summary.label ? field.label + ' · ' + text : text)
          }
          return result
        } : undefined,
      }))
    }

    if (section.kind === 'standard') {
      const view = standard[section.id]
      // An empty settings array signals ordered layout even when all built-in settings are defaults.
      const content = typeof view === 'function' ? view(section.nativeFields ?? (fieldOrder ? [] : undefined)) : view
      if (!inputs?.length || (!content && section.id !== 'art')) return arrange(section.id, sectionFields, content)
      return <section className="panel sheet-fields layout-augmented" aria-label={title + ' Section'} key={section.id}>
        {content || <h2>{title}</h2>}
        <div className="panel sheet-fields" role="group" aria-label={title + ' Custom Fields'}>{inputs}</div>
      </section>
    }

    return <section key={scope + '/' + section.id} className="sheet-fields panel custom-sheet-section" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {inputs}
    </section>
  })
}
