import { useState } from 'react'
import { fieldKinds, layoutSections, playControls, standardSections, visibilityChoices } from '../domain/sheet-layout'
import type { CustomSection, LayoutField, LayoutSection, PlayControl, SheetMode, Visibility } from '../domain/sheet-layout'
import type { SheetTypeDefinition } from '../domain/sheet-type'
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
    return { ...source, schemaVersion: 3, manifest: {
      ...source.manifest, contentVersion: `${major}.${minor}.${BigInt(patch) + 1n}`,
    }, sheetTypes: source.sheetTypes?.length ? source.sheetTypes : [newSheetType()] }
  }
  return {
    format: 'mutts-content-pack', schemaVersion: 3,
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
  sections: CustomSection[]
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
        {sections.map((section) => <option key={section.id} value={section.id}>{section.title}</option>)}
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

function SectionEditor({ section, update, remove, sections, move }: {
  section: LayoutSection
  update: (next: LayoutSection) => void
  remove: () => void
  sections: CustomSection[]
  move: (field: LayoutField, destination: string) => void
}) {
  if (section.kind === 'standard') return <div className="panel sheet-fields">
    <strong>{standardSections[section.id]}</strong>
    {!['identity', 'settings'].includes(section.id) && <Check label={`Show ${standardSections[section.id]} in Play`} caption="Show in Play"
      checked={section.showInPlay} onChange={(showInPlay) => update({ ...section, showInPlay })} />}
  </div>
  return <details className="sheet-item">
    <summary>{section.title || 'Unnamed Section'}</summary>
    <div className="sheet-fields">
      <label>Section Title<input maxLength={100} value={section.title} onChange={(event) => update({ ...section, title: event.target.value })} /></label>
      <VisibilitySelect value={section.visibility} onChange={(visibility) => update({ ...section, visibility })} />
      <OrderedList items={section.fields} label={({ label }) => label || 'Unnamed Field'}
        onChange={(fields) => update({ ...section, fields })}
        render={(field, index) => <FieldEditor field={field} sections={sections}
          update={(next) => update({ ...section, fields: section.fields.map((item, i) => i === index ? next : item) })}
          remove={() => {
            if (window.confirm(`Remove ${field.label} from this layout draft?`)) {
              update({ ...section, fields: section.fields.filter((_, i) => i !== index) })
            }
          }}
          move={(destination) => move(field, destination)} />} />
      <div className="inline-actions">
        <button type="button" className="secondary-button" onClick={() => update({ ...section, fields: [...section.fields,
          { id: newId('field'), kind: 'text', label: 'New Field', visibility: 'both', help: '', options: [] },
        ] })}>Add Field</button>
        <button type="button" className="secondary-button" onClick={() => {
          if (window.confirm(`Remove ${section.title} and its fields from this layout draft?`)) remove()
        }}>Remove Section</button>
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

function LayoutPreview({ pack, definition, mode }: { pack: ContentPack; definition: SheetTypeDefinition; mode: SheetMode }) {
  const { packId, contentVersion, rulesRevision } = pack.manifest
  const character = { id: 'preview', name: `Sample ${definition.name}`, createdAt: '', updatedAt: '', revision: 1, sheet: {
    ...emptySheet(), description: 'Sample sheet description.', health: { total: null, buildPoints: 50 },
    stamina: { total: null, buildPoints: 40 }, sheetType: { packId, contentVersion, rulesRevision, definition },
  } }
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
      <h4>Sections</h4>
      <OrderedList items={definition.layout.sections}
        label={(item) => item.kind === 'standard' ? standardSections[item.id] : item.title || 'Unnamed Section'}
        onChange={withSections}
        render={(section, at) => <SectionEditor section={section}
          sections={definition.layout.sections.filter((item): item is CustomSection => item.kind === 'custom' && item !== section)}
          update={(next) => withSections(definition.layout.sections.map((item, i) => i === at ? next : item))}
          remove={() => withSections(definition.layout.sections.filter((_, i) => i !== at))}
          move={(field, destination) => withSections(definition.layout.sections.map((item, i) => {
            if (item.kind === 'standard') return item
            if (i === at) return { ...item, fields: item.fields.filter((entry) => entry !== field) }
            return item.id === destination ? { ...item, fields: [...item.fields, field] } : item
          }))} />} />
      <button type="button" className="secondary-button" onClick={() => withSections([...definition.layout.sections,
        { kind: 'custom', id: newId('section'), title: 'New Section', visibility: 'both', fields: [] },
      ])}>Add Section</button>
      <details className="sheet-item"><summary>Play Tracker Visibility</summary><div className="sheet-fields">
        {(Object.keys(playControls) as PlayControl[]).map((control) => <Check key={control}
          label={`Show ${playControls[control]} in Play`} caption={playControls[control]}
          checked={!definition.layout.hiddenPlayControls.includes(control)} onChange={(visible) => update({ ...definition, layout: {
            ...definition.layout, hiddenPlayControls: visible ? definition.layout.hiddenPlayControls.filter((item) => item !== control) :
              [...definition.layout.hiddenPlayControls, control],
          } })} />)}
      </div></details>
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
