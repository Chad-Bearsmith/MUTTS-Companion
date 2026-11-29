import { useState } from 'react'
import { nativeFieldSettings, nativeSheetFields } from '../domain/native-sheet-fields'
import type { NativeFieldSetting } from '../domain/native-sheet-fields'
import { fieldKinds, layoutSections, listKindOf, listPlacement, standardSections, visibilityChoices } from '../domain/sheet-layout'
import type { LayoutField, LayoutSection, ListKind, PlayControl, SheetMode, StandardSection, Visibility } from '../domain/sheet-layout'
import type { SheetTypeDefinition } from '../domain/sheet-type'
import { sheetTypeKey } from '../domain/sheet-type'
import { emptyPlay } from '../domain/play'
import type { Character } from '../domain/character'
import { emptySheet } from '../domain/sheet'
import { coreReference } from '../library/core'
import { validateContentPack } from '../library/content-pack'
import type { ContentPack } from '../library/content-pack'
import { BuildSheet } from './BuildSheet'
import { PlaySheet } from './PlaySheet'
import { Check } from './Check'
import { OrderedList } from './OrderedList'

const visibilityLabels: Record<Visibility, string> = {
  both: 'Build & Play', build: 'Build only', play: 'Play only', hidden: 'Hidden',
}
const kindLabels: Record<LayoutField['kind'], string> = {
  text: 'Short text', textarea: 'Long text', number: 'Number', checkbox: 'Checkbox', select: 'Dropdown',
}

function newId(prefix: string) {
  return prefix + '-' + crypto.randomUUID().slice(0, 12)
}

function newSheetType(): SheetTypeDefinition {
  return { id: 'custom-sheet', name: 'Custom Sheet', plural: 'Custom Sheets', base: 'character',
    layout: { sections: layoutSections(), hiddenPlayControls: [] } }
}

function draftPack(source?: ContentPack): ContentPack {
  if (source) {
    const [major, minor, patch] = source.manifest.contentVersion.split('.')
    return { ...source, schemaVersion: 5, manifest: {
      ...source.manifest, contentVersion: `${major}.${minor}.${BigInt(patch) + 1n}`,
    }, sheetTypes: source.sheetTypes?.length ? source.sheetTypes : [newSheetType()] }
  }
  return {
    format: 'mutts-content-pack', schemaVersion: 5,
    manifest: { packId: 'custom.' + newId('layouts'), displayName: 'Custom Sheet Layouts', kind: 'custom', contentVersion: '1.0.0',
      rulesRevision: coreReference.manifest.rulesRevision, dependencies: [],
      source: { title: 'Custom Sheet Layouts', attribution: '', license: '' } },
    tags: [], conditions: [], sheetTypes: [newSheetType()],
  }
}

function VisibilitySelect({ value, onChange }: { value: Visibility; onChange: (value: Visibility) => void }) {
  return <label>Visibility
    <select value={value} onChange={(event) => onChange(visibilityChoices.find((choice) => choice === event.target.value) ?? 'both')}>
      {visibilityChoices.map((choice) => <option key={choice} value={choice}>{visibilityLabels[choice]}</option>)}
    </select>
  </label>
}

function FieldEditor({ field, update, remove, move, sections }: {
  field: LayoutField
  update: (next: LayoutField) => void
  remove: () => void
  move: (destination: string) => void
  sections: LayoutSection[]
}) {
  const [options, setOptions] = useState(field.options.join('\n'))
  return <details className="sheet-item">
    <summary>{field.label || 'Unnamed Field'} · {kindLabels[field.kind]}</summary>
    <div className="sheet-fields">
      <label>Field Label<input maxLength={100} value={field.label} onChange={(event) => update({ ...field, label: event.target.value })} /></label>
      <label>Input Type
        <select value={field.kind} onChange={(event) => {
          const kind = fieldKinds.find((kind) => kind === event.target.value) ?? 'text'
          update({ ...field, kind, options: kind === 'select' ? options.split('\n').map((line) => line.trim()).filter(Boolean) : [] })
        }}>
          {fieldKinds.map((kind) => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}
        </select>
      </label>
      <VisibilitySelect value={field.visibility} onChange={(visibility) => update({ ...field, visibility })} />
      <label>Help Text<textarea maxLength={500} value={field.help} onChange={(event) => update({ ...field, help: event.target.value })} /></label>
      {field.kind === 'select' && <label>Dropdown Options, One per Line
        <textarea value={options} onChange={(event) => {
          setOptions(event.target.value)
          update({ ...field, options: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean) })
        }} />
      </label>}
      {sections.length > 0 && <label>Move Field to Section<select value="" onChange={(event) => { if (event.target.value) move(event.target.value) }}>
        <option value="">Choose a section</option>
        {sections.map((section) => <option key={section.id} value={section.id}>{sectionTitle(section)}</option>)}
      </select></label>}
      <details className="sheet-item"><summary>Field ID</summary><div className="sheet-fields">
        <label>Stable Field ID<input defaultValue={field.id} maxLength={64} onBlur={(event) => {
          if (field.id !== event.target.value) update({ ...field, id: event.target.value.trim() })
        }} /></label>
        <p className="sheet-note">Keep the same ID when renaming or moving a field to preserve its saved values.</p>
      </div></details>
      <button type="button" className="secondary-button" onClick={remove}>Remove Field</button>
    </div>
  </details>
}

const entryNames: Record<ListKind, string> = {
  skills: 'Skill', flaws: 'Flaw', banes: 'Bane', boons: 'Boon', counters: 'Counter',
}

function sectionTitle(section: LayoutSection) {
  return section.kind === 'standard' ? standardSections[section.id] : section.title || 'Unnamed Section'
}

type FieldPlacement = 'fields' | 'entryFields'

function duplicateSection(section: LayoutSection, sections: LayoutSection[]): LayoutSection {
  const names = new Set(sections.map((item) => sectionTitle(item).toLowerCase()))
  const title = sectionTitle(section)
  let serial = 1
  let name: string
  do {
    const suffix = serial === 1 ? ' Copy' : ` Copy ${serial}`
    name = title.slice(0, 100 - suffix.length).trimEnd() + suffix
    serial += 1
  } while (names.has(name.toLowerCase()))
  const copyFields = (fields: LayoutField[] = []) => fields.map((field) => ({ ...field, id: newId('field'), options: [...field.options] }))
  const id = newId('section')
  const fields = copyFields(section.fields)
  if (section.kind === 'custom') return { ...section, id, title: name, fields }
  const source = listKindOf(section)
  return source
    ? { kind: 'list', id, title: name, source, showInPlay: section.showInPlay, fields, ...(section.nativeFields && { nativeFields: section.nativeFields.map((item) => ({ ...item })) }), entryFields: copyFields(section.entryFields) }
    : { kind: 'custom', id, title: name, visibility: section.showInPlay && !['identity', 'settings', 'character:profile'].includes(section.id) ? 'both' : 'build', fields }
}

function SectionFields({ fields, sections, label, addLabel, update, move }: {
  fields: LayoutField[]
  sections: LayoutSection[]
  label: string
  addLabel: string
  update: (fields: LayoutField[]) => void
  move: (field: LayoutField, destination: string) => void
}) {
  return <div className="sheet-fields">
    <h4>{label}</h4>
    <OrderedList items={fields} label={({ label }) => label || 'Unnamed Field'}
      onChange={update}
      render={(field, index) => <FieldEditor field={field} sections={sections}
        update={(next) => update(fields.map((item, i) => i === index ? next : item))}
        remove={() => {
          if (window.confirm(`Remove ${field.label} from this layout draft?`)) update(fields.filter((_, i) => i !== index))
        }}
        move={(destination) => move(field, destination)} />} />
    <button type="button" className="secondary-button" onClick={() => update([...fields,
      { id: newId('field'), kind: 'text', label: 'New Field', visibility: 'both', help: '', options: [] },
    ])}>{addLabel}</button>
  </div>
}

function BuiltInFieldEditor({ section, settings, hidden, onChange }: {
  section: StandardSection
  settings?: NativeFieldSetting[]
  hidden: readonly PlayControl[]
  onChange: (settings?: NativeFieldSetting[]) => void
}) {
  if (!nativeSheetFields[section].length) return null
  const entries = nativeFieldSettings(section, settings, hidden)

  function update(field: NativeFieldSetting) {
    onChange(entries.map((entry) => entry.id === field.id ? field : entry))
  }

  return <details className="sheet-item">
    <summary>Built-in Fields</summary>
    <div className="sheet-fields">
      <OrderedList items={entries} label={(entry) => entry.label ?? nativeSheetFields[section].find(({ id }) => id === entry.id)?.label ?? entry.id}
        onChange={onChange} render={(entry) => {
          const field = nativeSheetFields[section].find(({ id }) => entry.id === id)
          return <details className="sheet-item">
            <summary>{entry.label ?? field?.label}{entry.removed && ' · Removed'}</summary>
            <div className="sheet-fields">
              <label>Field Label
                <input key={entry.label ?? field?.label} defaultValue={entry.label ?? field?.label} maxLength={100} onBlur={(event) => {
                  const { label, ...rest } = entry
                  const nextLabel = event.target.value.trim()
                  event.currentTarget.value = nextLabel || field?.label || ''
                  if (nextLabel === label || (!label && nextLabel === field?.label)) return
                  update(nextLabel && nextLabel !== field?.label ? { ...rest, label: nextLabel } : rest)
                }} />
              </label>
              <VisibilitySelect value={entry.visibility ?? 'both'} onChange={(visibility) => update({ ...entry, visibility })} />
              {field?.required && <p className="sheet-note">Available under Required Fields in Build when hidden or removed.</p>}
              <hr className="sheet-divider editor-divider" />
              <button type="button" className="secondary-button" onClick={() => {
                if (entry.removed) {
                  const next = { ...entry }
                  delete next.removed
                  update(next)
                } else update({ ...entry, removed: true })
              }}>{entry.removed ? 'Restore to Layout' : 'Remove from Layout'}</button>
            </div>
          </details>
        }} />
      {settings?.length ? <button type="button" className="secondary-button" onClick={() => onChange()}>Reset Built-in Fields</button> : null}
    </div>
  </details>
}

function SectionEditor({ section, update, remove, duplicate, sections, move, hidden }: {
  section: LayoutSection
  update: (next: LayoutSection) => void
  remove: () => void
  duplicate: () => void
  sections: LayoutSection[]
  hidden: readonly PlayControl[]
  move: (field: LayoutField, destination: string, placement: FieldPlacement) => void
}) {
  const kind = listKindOf(section)
  return <details className="sheet-item">
    <summary>{sectionTitle(section)}</summary>
    <div className="sheet-fields">
      {section.kind !== 'standard' && <label>Section Title
        <input maxLength={100} value={section.title} onChange={(event) => update({ ...section, title: event.target.value })} />
      </label>}
      {section.kind === 'custom'
        ? <VisibilitySelect value={section.visibility} onChange={(visibility) => update({ ...section, visibility })} />
        : (section.kind === 'list' || !['identity', 'settings', 'character:profile'].includes(section.id)) && <Check
          label={`Show ${sectionTitle(section)} in Play`} caption="Show in Play"
          checked={section.showInPlay} onChange={(showInPlay) => update({ ...section, showInPlay })} />}
      {section.kind !== 'custom' && nativeSheetFields[kind ?? (section.kind === 'standard' ? section.id : section.source)].length > 0 && <>
        {!(section.kind === 'standard' && ['identity', 'settings', 'character:profile'].includes(section.id)) && <hr className="sheet-divider editor-divider" />}
        <BuiltInFieldEditor section={kind ?? (section.kind === 'standard' ? section.id : section.source)}
          settings={section.nativeFields} hidden={hidden} onChange={(nativeFields) => {
            const next = { ...section }
            if (nativeFields) next.nativeFields = nativeFields
            else delete next.nativeFields
            update(next)
          }} />
      </>}
      <hr className="sheet-divider editor-divider" />
      <SectionFields label="Section Fields" addLabel="Add Field" fields={section.fields ?? []} sections={sections}
        update={(fields) => update({ ...section, fields })}
        move={(field, destination) => move(field, destination, 'fields')} />
      {kind && section.kind !== 'custom' && <><hr className="sheet-divider editor-divider" /><SectionFields label={`Fields on Each ${entryNames[kind]}`} addLabel={`Add ${entryNames[kind]} Field`}
        fields={section.entryFields ?? []} sections={sections.filter((item) => listKindOf(item) === kind)}
        update={(entryFields) => update({ ...section, entryFields })}
        move={(field, destination) => move(field, destination, 'entryFields')} /></>}
      {(section.kind !== 'standard' || kind || !!section.fields?.length) && <hr className="sheet-divider editor-divider" />}
      <div className="inline-actions">
        {(section.kind !== 'standard' || kind || !!section.fields?.length) &&
          <button type="button" className="secondary-button" onClick={duplicate}>
            {section.kind === 'standard' && !kind ? 'Duplicate Custom Fields' : 'Duplicate Section'}
          </button>}
        {section.kind !== 'standard' && <button type="button" className="secondary-button" onClick={() => {
          const question = section.kind === 'list'
            ? `Remove ${section.title} from the layout? Entries on this list will appear in the standard ${standardSections[section.source]} section.`
            : `Remove ${section.title} and its fields from this layout draft?`
          if (window.confirm(question)) remove()
        }}>Remove Section</button>}
      </div>
    </div>
  </details>
}

function exportPack(pack: ContentPack) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${pack.manifest.packId}-${pack.manifest.contentVersion}.json`
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

const noop = async () => {}
const ignoreDirty = () => {}

function previewCharacter(pack: ContentPack, definition: SheetTypeDefinition): Character {
  const { packId, contentVersion, rulesRevision } = pack.manifest
  const sheetType = { packId, contentVersion, rulesRevision, definition }
  const sheet = {
    ...emptySheet(), description: 'Sample sheet description.', health: { total: null, buildPoints: 50 },
    stamina: { total: null, buildPoints: 40 }, sheetType,
  }
  const play = emptyPlay()
  layoutSections(definition.layout).forEach((section, index) => {
    const kind = listKindOf(section)
    if (!kind || section.kind === 'custom' || !section.entryFields?.length) return
    const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
    const placement = section.kind === 'list' ? { layoutList: listPlacement(sheetTypeKey(sheetType), section) } : {}
    const entry = { id, name: `Sample ${entryNames[kind]}`, ...placement }
    switch (kind) {
      case 'skills': sheet.skills.push({ ...entry, function: 'Action', description: '', buildPoints: 40, total: null, tags: [] }); break
      case 'flaws': sheet.flaws.push({ ...entry, description: '', flawPoints: 5, magnitude: null, tags: [], bane: null }); break
      case 'banes':
      case 'boons': play.root.effects.push({
        ...entry, kind: kind === 'banes' ? 'Bane' : 'Boon', source: '', static: false, baseline: null, current: 1, active: true,
      }); break
      case 'counters': play.root.trackers.push({ ...entry, skillName: '', skillId: null, count: 1, scope: 'Manual' }); break
    }
  })
  return { id: 'preview', name: `Sample ${definition.name}`, createdAt: '', updatedAt: '', revision: 1, sheet, play }
}

function LayoutPreview({ pack, definition, mode }: { pack: ContentPack; definition: SheetTypeDefinition; mode: SheetMode }) {
  const character = previewCharacter(pack, definition)
  return <section className="panel sheet-fields layout-preview" aria-label={`${mode === 'play' ? 'Play' : 'Build'} Layout Preview`}>
    <h3>{mode === 'play' ? 'Play' : 'Build'} Preview</h3>
    <p className="sheet-note">This sample uses the same layout as a real sheet.</p>
    <fieldset disabled className="layout-preview-fields">
      {mode === 'play' ? <PlaySheet character={character} onChange={noop} /> :
        <BuildSheet character={character} onSave={noop} onMigrate={noop} onDirtyChange={ignoreDirty} onCancel={noop} />}
    </fieldset>
  </section>
}

export function SheetLayoutEditor({ source, onClose, onReview }: {
  source?: ContentPack
  onClose: () => void
  onReview: (pack: ContentPack) => void
}) {
  const [pack, setPack] = useState(() => draftPack(source))
  const [index, setIndex] = useState(0)
  const [view, setView] = useState<SheetMode | null>(null)
  const [error, setError] = useState('')
  const types = pack.sheetTypes ?? []
  const raw = types[index]
  const definition = raw && { ...raw, layout: { sections: layoutSections(raw.layout), hiddenPlayControls: raw.layout?.hiddenPlayControls ?? [] } }
  const manifest = pack.manifest

  function update(next: SheetTypeDefinition) {
    setError('')
    setPack({ ...pack, sheetTypes: types.map((type, i) => i === index ? next : type) })
  }

  function withSections(sections: LayoutSection[]) {
    if (definition) update({ ...definition, layout: { ...definition.layout, sections } })
  }

  function finish(action: (checked: ContentPack) => void) {
    try {
      const checked = validateContentPack(pack)
      setError('')
      action(checked)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message + ' Check the names, IDs, and dropdown options in your draft.' : 'Check your layout draft.')
    }
  }

  return <section className="panel sheet-fields layout-editor" aria-labelledby="layout-editor-title">
    <h3 id="layout-editor-title">Sheet Layout Editor</h3>
    <details className="sheet-item"><summary>Pack Details</summary><div className="sheet-fields">
      <label>Pack Name<input value={manifest.displayName} onChange={(event) => setPack({ ...pack, manifest: { ...manifest, displayName: event.target.value } })} /></label>
      <label>Pack ID<input value={manifest.packId} onChange={(event) => setPack({ ...pack, manifest: { ...manifest, packId: event.target.value } })} /></label>
      <label>Pack Version<input value={manifest.contentVersion} onChange={(event) => setPack({ ...pack, manifest: { ...manifest, contentVersion: event.target.value } })} /></label>
      {(['title', 'attribution', 'license'] as const).map((field) => <label key={field}>
        {field === 'title' ? 'Source Title' : field === 'attribution' ? 'Author / Attribution' : 'License'}
        <input value={manifest.source[field]} onChange={(event) => setPack({ ...pack, manifest: {
          ...manifest, source: { ...manifest.source, [field]: event.target.value },
        } })} />
      </label>)}
    </div></details>
    {types.length > 0 && <label>Sheet Type to Edit
      <select value={index} onChange={(event) => { setIndex(Number(event.target.value)); setView(null) }}>
        {types.map((type, i) => <option key={i} value={i}>{type.name || 'Unnamed Sheet Type'}</option>)}
      </select>
    </label>}
    {definition && <>
      <details className="sheet-item"><summary>Sheet Type Details</summary><div className="sheet-fields">
        <label>Sheet Type Name<input maxLength={60} value={definition.name} onChange={(event) => update({ ...definition, name: event.target.value })} /></label>
        <label>Library Tab Name<input maxLength={60} value={definition.plural} onChange={(event) => update({ ...definition, plural: event.target.value })} /></label>
        <label>Sheet Type ID<input maxLength={64} value={definition.id} onChange={(event) => update({ ...definition, id: event.target.value })} /></label>
        <label>Base Rules<select value={definition.base} onChange={(event) => update({ ...definition,
          base: event.target.value === 'enemy' ? 'enemy' : 'character',
        })}><option value="character">Character</option><option value="enemy">Enemy</option></select></label>
        <button type="button" className="secondary-button" onClick={() => {
          if (!window.confirm(`Remove ${definition.name} from the draft pack?`)) return
          setPack({ ...pack, sheetTypes: types.filter((_, i) => i !== index) }); setIndex(0)
        }}>Remove Sheet Type</button>
      </div></details>
      <hr className="sheet-divider editor-divider" />
      <h4>Sections</h4>
      <OrderedList items={definition.layout.sections}
        label={sectionTitle}
        onChange={withSections}
        render={(section, at) => <SectionEditor section={section} hidden={definition.layout.hiddenPlayControls}
          sections={definition.layout.sections.filter((item) => item !== section)}
          update={(next) => withSections(definition.layout.sections.map((item, i) => i === at ? next : item))}
          remove={() => withSections(definition.layout.sections.filter((_, i) => i !== at))}
          duplicate={() => {
            const sections = [...definition.layout.sections]
            sections.splice(at + 1, 0, duplicateSection(section, sections))
            withSections(sections)
          }}
          move={(field, destination, placement) => withSections(definition.layout.sections.map((item, i) => {
            if (i !== at && item.id !== destination) return item
            if (placement === 'entryFields' && item.kind !== 'custom') {
              const current = item.entryFields ?? []
              return { ...item, entryFields: i === at ? current.filter((entry) => entry !== field) : [...current, field] }
            }
            const current = item.fields ?? []
            return { ...item, fields: i === at ? current.filter((entry) => entry !== field) : [...current, field] }
          }))} />} />
      <button type="button" className="secondary-button" onClick={() => withSections([...definition.layout.sections,
        { kind: 'custom', id: newId('section'), title: 'New Section', visibility: 'both', fields: [] },
      ])}>Add Section</button>
      <hr className="sheet-divider editor-divider" />
      <div className="inline-actions">
        {(['build', 'play'] as const).map((mode) => <button key={mode} type="button" className="secondary-button" aria-pressed={view === mode}
          onClick={() => setView(view === mode ? null : mode)}>{mode === 'build' ? 'Preview Build' : 'Preview Play'}</button>)}
      </div>
      {view && <LayoutPreview key={view + JSON.stringify([manifest, definition])} mode={view} pack={pack} definition={definition} />}
    </>}
    <div className="inline-actions">
      <button type="button" className="secondary-button" onClick={() => {
        setPack({ ...pack, sheetTypes: [...types, { ...newSheetType(), id: newId('sheet') }] }); setIndex(types.length)
      }}>Add Sheet Type</button>
      <button type="button" className="primary-button" onClick={() => finish(onReview)}>Review Pack</button>
      <button type="button" className="secondary-button" onClick={() => finish(exportPack)}>Download Pack</button>
      <button type="button" className="secondary-button" onClick={() => {
        if (window.confirm('Close the layout editor and discard this draft? Download it first to keep a copy.')) onClose()
      }}>Close Editor</button>
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
  </section>
}
