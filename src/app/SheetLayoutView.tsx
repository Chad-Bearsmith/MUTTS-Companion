import { Fragment, useId } from 'react'
import type { ReactNode } from 'react'
import { layoutSections, readLayoutValue, visibleIn } from '../domain/sheet-layout'
import type { CustomSection, LayoutField, LayoutValue, SavedLayoutValue, SheetLayout, SheetMode, StandardSection } from '../domain/sheet-layout'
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

function CustomSheetSection({ section, mode, values, scope, onChange }: {
  section: CustomSection
  mode: SheetMode
  values?: SavedLayoutValue[]
  scope: string
  onChange: (field: LayoutField, value: LayoutValue) => void
}) {
  const id = useId()
  const fields = section.fields.filter((field) => visibleIn(field.visibility, mode))
  return <section className="sheet-fields panel custom-sheet-section" aria-labelledby={id}>
    <h2 id={id}>{section.title}</h2>
    {fields.map((field) => <LayoutInput key={field.id} field={field} value={readLayoutValue(values, scope, field)}
      live={mode === 'build'} onChange={(value) => onChange(field, value)} />)}
  </section>
}

export function SheetLayoutView({ layout, mode, standard, values, scope, onChange }: {
  layout?: SheetLayout
  mode: SheetMode
  standard: Partial<Record<StandardSection, ReactNode>>
  values?: SavedLayoutValue[]
  scope: string
  onChange: (field: LayoutField, value: LayoutValue) => void
}) {
  const sections = layoutSections(layout)
  if (!layout && mode === 'play') {
    const index = sections.findIndex(({ id }) => id === 'enemy')
    const [enemy] = sections.splice(index, 1)
    sections.splice(sections.findIndex(({ id }) => id === 'trackers'), 0, enemy)
  }
  return sections.map((section) => {
    if (section.kind === 'standard') return (mode === 'build' || section.showInPlay) &&
      <Fragment key={section.id}>{standard[section.id]}</Fragment>
    return visibleIn(section.visibility, mode) &&
      <CustomSheetSection key={scope + '/' + section.id} section={section} mode={mode} values={values} scope={scope} onChange={onChange} />
  })
}
