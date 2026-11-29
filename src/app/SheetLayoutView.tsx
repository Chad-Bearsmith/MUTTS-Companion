import type { NativeFieldSetting } from '../domain/native-sheet-fields'
import { Fragment, useId } from 'react'
import type { ReactNode } from 'react'
import { belongsToList, layoutSections, listKindOf, listPlacement, readLayoutValue, standardSections, visibleIn } from '../domain/sheet-layout'
import type { LayoutEntry, LayoutField, LayoutValue, ListKind, SavedLayoutValue, SheetLayout, SheetMode, StandardSection } from '../domain/sheet-layout'
import { Check } from './Check'

function LayoutInput({ field, value, onChange, live }: {
  field: LayoutField
  value: LayoutValue | undefined
  onChange: (value: LayoutValue) => void
  live: boolean
}) {
  const id = useId()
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
  listKey?: string
  headingId: string
  contains: (entry: LayoutEntry) => boolean
  fields: ReactNode
  entryFields: (id: string) => ReactNode
}

export type SheetListRenderers = Record<ListKind, (list: ListRender) => ReactNode>

function LayoutInputs({ fields, mode, values, scope, entryId, onChange }: {
  fields: LayoutField[]
  mode: SheetMode
  values?: SavedLayoutValue[]
  scope: string
  entryId?: string
  onChange: (field: LayoutField, value: LayoutValue, entryId?: string) => void
}) {
  return fields.map((field) => <LayoutInput key={scope + '/' + field.id} field={field} value={readLayoutValue(values, scope, field, entryId)}
    live={mode === 'build'} onChange={(value) => onChange(field, value, entryId)} />)
}

export function SheetLayoutView({ layout, mode, standard, lists, values, scope, onChange }: {
  layout?: SheetLayout
  mode: SheetMode
  standard: Partial<Record<StandardSection, ReactNode | ((nativeFields?: NativeFieldSetting[]) => ReactNode)>>
  lists: SheetListRenderers
  values?: SavedLayoutValue[]
  scope: string
  onChange: (field: LayoutField, value: LayoutValue, entryId?: string) => void
}) {
  const headingPrefix = useId()
  const sections = layoutSections(layout)
  if (!layout && mode === 'play') {
    const index = sections.findIndex(({ id }) => id === 'enemy')
    const [enemy] = sections.splice(index, 1)
    sections.splice(sections.findIndex(({ id }) => id === 'trackers'), 0, enemy)
  }
  return sections.map((section) => {
    if (section.kind === 'custom' ? !visibleIn(section.visibility, mode) : mode === 'play' && !section.showInPlay) return null
    const title = section.kind === 'standard' ? standardSections[section.id] : section.title
    const headingId = headingPrefix + '-' + section.id
    const fields = section.fields?.filter((field) => visibleIn(field.visibility, mode))
    const inputProps = { mode, values, scope, onChange }
    const inputs = fields?.length ? <LayoutInputs fields={fields} {...inputProps} /> : null
    const kind = listKindOf(section)

    if (kind && section.kind !== 'custom') {
      const listKey = section.kind === 'list' ? listPlacement(scope, section) : undefined
      const entryFields = section.entryFields?.filter((field) => visibleIn(field.visibility, mode))
      return <Fragment key={section.id}>{lists[kind]({
        title, headingId, listKey, fields: inputs, nativeFields: section.nativeFields,
        contains: (entry) => belongsToList(layout, scope, kind, entry, listKey),
        entryFields: (id) => entryFields?.length ? <LayoutInputs fields={entryFields} entryId={id} {...inputProps} /> : null,
      })}</Fragment>
    }

    if (section.kind === 'standard') {
      const view = standard[section.id]
      const content = typeof view === 'function' ? view(section.nativeFields) : view
      if (!inputs || (!content && section.id !== 'art')) return <Fragment key={section.id}>{content}</Fragment>
      return <section className="sheet-fields layout-augmented" aria-label={title + ' Section'} key={section.id}>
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
