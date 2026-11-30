import { ConditionDefinitionEditor, TagDefinitionEditor } from './PackDefinitionEditors'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import type { ReferenceTag } from '@mutts/core/library/reference'
import { layoutFormulaIssue } from '@mutts/core/domain/sheet-validation'
import { calculatedNativeFields, entryNumbers, numericFields, sheetNumbers } from '@mutts/core/domain/layout-calculation'
import type { ComparisonOperand, ConditionalOutput, NumericFormula, NumericOperand } from '@mutts/core/domain/layout-calculation'
import { ConditionalEditor, defaultConditional, defaultFormula, FormulaEditor } from './FormulaEditor'
import type { OperandChoice } from './FormulaEditor'
import { useState } from 'react'
import { nativeFieldSettings, nativeSheetFields, orderedLayoutFields } from '@mutts/core/domain/native-sheet-fields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import { fieldKinds, layoutSections, listKindOf, listPlacement, sectionVisibility, standardSections, summaryPositions, visibilityChoices } from '@mutts/core/domain/sheet-layout'
import type { LayoutField, LayoutSection, ListKind, PlayControl, SheetMode, StandardSection, SummaryPosition, Visibility } from '@mutts/core/domain/sheet-layout'
import type { SheetTypeDefinition } from '@mutts/core/domain/sheet-type'
import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import { emptyPlay } from '@mutts/core/domain/play'
import type { Character } from '@mutts/core/domain/character'
import { emptySheet } from '@mutts/core/domain/sheet'
import { coreReference } from '../library/core'
import { validateContentPack } from '@mutts/core/library/content-pack'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { BuildSheet } from './BuildSheet'
import { PlaySheet } from './PlaySheet'
import { Check } from './Check'
import { OrderedList } from './OrderedList'

const visibilityLabels: Record<Visibility, string> = {
  both: 'Build & Play', build: 'Build only', play: 'Play only', hidden: 'Hidden',
}
const kindLabels: Record<LayoutField['kind'], string> = {
  text: 'Short text', textarea: 'Long text', number: 'Number', checkbox: 'Checkbox', select: 'Dropdown', calculated: 'Calculated Number', conditional: 'Conditional Calculation', divider: 'Divider',
}

function newId(prefix: string) {
  return prefix + '-' + crypto.randomUUID().slice(0, 12)
}

function newSheetType(types: readonly SheetTypeDefinition[]): SheetTypeDefinition {
  const names = new Set(types.map(({ name }) => name.toLowerCase()))
  let count = 1
  while (names.has(count === 1 ? 'custom sheet' : `custom sheet ${count}`)) count += 1
  const suffix = count === 1 ? '' : ' ' + count
  return { id: newId('sheet'), name: 'Custom Sheet' + suffix, plural: 'Custom Sheets' + suffix, base: 'character',
    layout: { sections: layoutSections(), hiddenPlayControls: [], sectionDividers: true } }
}

function draftPack(source?: ContentPack): ContentPack {
  if (source) {
    const [major, minor, patch] = source.manifest.contentVersion.split('.')
    return { ...source, schemaVersion: 7, manifest: {
      ...source.manifest, contentVersion: `${major}.${minor}.${BigInt(patch) + 1n}`,
    }, sheetTypes: source.sheetTypes ?? [] }
  }
  return {
    format: 'mutts-content-pack', schemaVersion: 7,
    manifest: { packId: 'custom.' + newId('layouts'), displayName: 'New Content Pack', kind: 'custom', contentVersion: '1.0.0',
      rulesRevision: coreReference.manifest.rulesRevision, dependencies: [],
      source: { title: 'New Content Pack', attribution: '', license: '' } },
    tags: [], conditions: [], sheetTypes: [],
  }
}

function VisibilitySelect({ value, onChange, label = 'Visibility' }: { value: Visibility; onChange: (value: Visibility) => void; label?: string }) {
  return <label>{label}
    <select value={value} onChange={(event) => onChange(visibilityChoices.find((choice) => choice === event.target.value) ?? 'both')}>
      {visibilityChoices.map((choice) => <option key={choice} value={choice}>{visibilityLabels[choice]}</option>)}
    </select>
  </label>
}

function FieldEditor({ field, update, remove, move, sections, choices, summary }: {
  field: LayoutField
  update: (next: LayoutField) => void
  remove: () => void
  move: (destination: string) => void
  sections: LayoutSection[]
  choices: OperandChoice[]
  summary?: boolean
}) {
  const [options, setOptions] = useState(field.options.join('\n'))
  return <details className="sheet-item">
    <summary>{field.kind === 'divider' ? field.label : `${field.label || 'Unnamed Field'} · ${kindLabels[field.kind]}`}</summary>
    <div className="sheet-fields">
      <label>Field Label<input maxLength={100} value={field.label} onChange={(event) => update({ ...field, label: event.target.value })} /></label>
      {field.kind !== 'divider' && <label>Input Type
        <select value={field.kind} onChange={(event) => {
          const kind = fieldKinds.find((kind) => kind === event.target.value) ?? 'text'
          const next = { ...field, kind, options: kind === 'select' ? options.split('\n').map((line) => line.trim()).filter(Boolean) : [] }
          if (kind === 'calculated' || kind === 'conditional') next.formula ??= defaultFormula
          else delete next.formula
          if (kind === 'conditional') next.conditional ??= defaultConditional
          else delete next.conditional
          update(next)
        }}>
          {fieldKinds.filter((kind) => kind !== 'divider').map((kind) => <option key={kind} value={kind}>{kindLabels[kind]}</option>)}
        </select>
      </label>}
      <VisibilitySelect value={field.visibility} onChange={(visibility) => update({ ...field, visibility })} />
      {field.kind !== 'divider' && <label>Help Text<textarea maxLength={500} value={field.help} onChange={(event) => update({ ...field, help: event.target.value })} /></label>}
      {field.formula && <FormulaEditor formula={field.formula ?? defaultFormula}
        choices={choices.filter(({ operand }) => operand.kind !== 'field' || operand.id !== field.id)}
        onChange={(formula) => update({ ...field, formula })} />}
      {field.conditional && <ConditionalEditor value={field.conditional}
        choices={choices.filter(({ operand }) => operand.kind !== 'field' || operand.id !== field.id)}
        onChange={(conditional) => update({ ...field, conditional })} />}
      {summary && field.kind !== 'divider' && <details className="sheet-item"><summary>Summary Placement</summary><div className="sheet-fields">
        <label>Summary Position<select value={field.summary?.position ?? ''} onChange={(event) => {
          const next = { ...field }
          const position = event.target.value as SummaryPosition
          if (summaryPositions.includes(position)) next.summary = { visibility: 'both', label: false, ...field.summary, position }
          else delete next.summary
          update(next)
        }}>
          <option value="">Off</option>
          {summaryPositions.map((position) => <option key={position} value={position}>{position.split('-')
            .map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')}</option>)}
        </select></label>
        {field.summary && <>
          <VisibilitySelect label="Summary Visibility" value={field.summary.visibility}
            onChange={(visibility) => { if (field.summary) update({ ...field, summary: { ...field.summary, visibility } }) }} />
          <Check label="Show Label in Summary" caption="Show Label in Summary" checked={field.summary.label}
            onChange={(label) => { if (field.summary) update({ ...field, summary: { ...field.summary, label } }) }} />
        </>}
      </div></details>}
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
      <button type="button" className="secondary-button" onClick={remove}>{field.kind === 'divider' ? 'Remove Divider' : 'Remove Field'}</button>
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
  const originals = [...(section.fields ?? []), ...(section.kind === 'custom' ? [] : section.entryFields ?? [])]
  const ids = new Map(originals.map(({ id }) => [id, newId('field')]))
  const copyFields = (fields: LayoutField[] = []) => fields.map((field) => ({
    ...field, id: ids.get(field.id) ?? field.id, options: [...field.options],
    ...(field.formula && { formula: rebindFormula(field.formula, ids) }),
    ...(field.conditional && { conditional: rebindConditional(field.conditional, ids) }),
  }))
  const id = newId('section')
  const fields = copyFields(section.fields)
  if (section.kind === 'custom') return { ...section, id, title: name, fields }
  const source = listKindOf(section)
  return source
    ? { kind: 'list', id, title: name, source, showInPlay: section.showInPlay, ...(section.visibility && { visibility: section.visibility }), fields, ...(section.nativeFields && { nativeFields: section.nativeFields.map((item) => ({
      ...item, ...(item.calculation && { calculation: { ...item.calculation, formula: rebindFormula(item.calculation.formula, ids) } }),
    })) }), ...(section.fieldOrder && { fieldOrder: section.fieldOrder.map((key) => {
      const mapped = key.startsWith('field:') && ids.get(key.slice(6))
      return mapped ? 'field:' + mapped : key
    }) }), entryFields: copyFields(section.entryFields) }
    : { kind: 'custom', id, title: name, visibility: sectionVisibility(section), fields }
}

function rebindFormula(formula: NumericFormula, ids: ReadonlyMap<string, string>): NumericFormula {
  const rebind = (operand: NumericOperand): NumericOperand => operand.kind === 'field'
    ? { ...operand, id: ids.get(operand.id) ?? operand.id } : operand
  return { ...formula, left: rebind(formula.left), ...(formula.right && { right: rebind(formula.right) }) }
}

function rebindConditional(conditional: ConditionalOutput, ids: ReadonlyMap<string, string>): ConditionalOutput {
  const operand = (value: ComparisonOperand): ComparisonOperand => value.kind === 'field' ? { ...value, id: ids.get(value.id) ?? value.id } : value
  const output = (value: ConditionalOutput['otherwise']) => typeof value === 'object' ? { ...value, value: operand(value.value) } : value
  return { cases: conditional.cases.map((rule) => ({ ...rule, output: output(rule.output),
    tests: rule.tests.map((test) => ({ ...test, left: operand(test.left), right: operand(test.right) })) })),
    otherwise: output(conditional.otherwise), unavailable: output(conditional.unavailable) }
}

function BuiltInFieldEditor({ section, entry, update, choices }: {
  section: StandardSection
  entry: NativeFieldSetting
  update: (entry: NativeFieldSetting) => void
  choices: OperandChoice[]
}) {
  const field = nativeSheetFields[section].find(({ id }) => entry.id === id)
  const calculation = entry.calculation
  const mayCalculate = calculatedNativeFields[section]?.includes(entry.id)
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
      {mayCalculate && <>
        <hr className="sheet-divider editor-divider" />
        <label>Calculation<select value={calculation?.scope ?? ''} onChange={(event) => {
          const next = { ...entry }
          const scope = event.target.value
          if (scope === 'display' || scope === 'rules') {
            next.calculation = { scope, formula: calculation?.formula ?? { operation: 'value', left: { kind: 'original' } } }
          } else delete next.calculation
          update(next)
        }}>
          <option value="">Official rule</option>
          <option value="display">Override Display</option>
          <option value="rules">Override Rules & Display</option>
        </select></label>
        {calculation && <>
          <FormulaEditor formula={calculation.formula} choices={[{ label: 'Official value', operand: { kind: 'original' } }, ...choices]}
            onChange={(formula) => update({ ...entry, calculation: { ...calculation, formula } })} />
          <p className="sheet-note">Built-in overrides use whole non-negative numbers. If unavailable, the official result applies.</p>
        </>}
      </>}
      <hr className="sheet-divider editor-divider" />
      <button type="button" className="secondary-button" onClick={() => {
        const next = { ...entry }
        if (entry.removed) delete next.removed
        else next.removed = true
        update(next)
      }}>{entry.removed ? 'Restore to Layout' : 'Remove from Layout'}</button>
    </div>
  </details>
}

function SectionFields({ section, sections, placement, label, addLabel, update, move, hidden, native }: {
  section: LayoutSection
  sections: LayoutSection[]
  placement: FieldPlacement
  label: string
  addLabel: string
  update: (section: LayoutSection) => void
  move: (field: LayoutField, destination: string) => void
  hidden: readonly PlayControl[]
  native?: StandardSection
}) {
  const fields = (placement === 'fields' ? section.fields : section.kind !== 'custom' ? section.entryFields : undefined) ?? []
  const kind = listKindOf(section)
  const settings = native && section.kind !== 'custom' ? section.nativeFields : undefined
  const order = native && section.kind !== 'custom' ? section.fieldOrder : undefined
  const entries = native ? nativeFieldSettings(native, settings, hidden) : []
  const items = orderedLayoutFields(entries, fields, order)
  const choices: OperandChoice[] = [
    ...Object.entries(sheetNumbers).map(([id, label]): OperandChoice => ({ label: 'Sheet · ' + label, operand: { kind: 'sheet', id } })),
    ...(kind && placement === 'entryFields' ? Object.entries(entryNumbers[kind]).map(([id, label]): OperandChoice =>
      ({ label: 'This entry · ' + label, operand: { kind: 'entry', id } })) : []),
    ...numericFields([section, ...sections], section, placement === 'entryFields').map(({ id, label }): OperandChoice =>
      ({ label: 'Field · ' + label, operand: { kind: 'field', id } })),
  ]

  function setFields(next: LayoutField[], fieldOrder = order) {
    if (section.kind === 'custom') {
      update({ ...section, fields: next })
      return
    }
    const changed = { ...section, [placement]: next }
    if (native && fieldOrder) changed.fieldOrder = fieldOrder
    update(changed)
  }

  function add(kind: 'text' | 'divider') {
    const field: LayoutField = {
      id: newId('field'), kind, label: kind === 'divider' ? 'Divider' : 'New Field', visibility: 'both', help: '', options: [],
    }
    setFields([...fields, field], native ? [...items.map(({ id }) => id), 'field:' + field.id] : undefined)
  }

  const controls = <div className="sheet-fields">
    <OrderedList items={items} label={({ field, native: entry }) => field?.label || entry?.label ||
      (native && nativeSheetFields[native].find(({ id }) => id === entry?.id)?.label) || 'Unnamed Field'}
      onChange={(next) => {
        if (native && section.kind !== 'custom') update({ ...section, fieldOrder: next.map(({ id }) => id) })
        else setFields(next.flatMap(({ field }) => field ?? []))
      }}
      render={({ field, native: entry }) => field ? <FieldEditor field={field}
        sections={placement === 'entryFields' ? sections.filter((item) => listKindOf(item) === kind) : sections.filter((item) => item.kind !== 'custom' || !item.divider)} choices={choices}
        summary={placement === 'entryFields'}
        update={(next) => setFields(fields.map((item) => item === field ? next : item),
          order?.map((key) => key === 'field:' + field.id ? 'field:' + next.id : key))}
        remove={() => {
          if (window.confirm(`Remove ${field.label} from this layout draft?`)) {
            setFields(fields.filter((item) => item !== field), order?.filter((key) => key !== 'field:' + field.id))
          }
        }}
        move={(destination) => move(field, destination)} />
        : entry && native && <BuiltInFieldEditor section={native} entry={entry} choices={choices} update={(changed) => {
          if (section.kind !== 'custom') update({ ...section, nativeFields: entries.map((item) => item.id === changed.id ? changed : item) })
        }} />} />
    <div className="inline-actions">
      <button type="button" className="secondary-button" onClick={() => add('text')}>{addLabel}</button>
      <button type="button" className="secondary-button" onClick={() => add('divider')}>Add Divider</button>
      {section.kind !== 'custom' && native && (settings?.length || order) && <button type="button" className="secondary-button" onClick={() => {
        const next = { ...section }
        delete next.nativeFields
        delete next.fieldOrder
        update(next)
      }}>Reset Built-in Fields</button>}
    </div>
  </div>
  return native ? <details className="sheet-item">
    <summary>Built-in Fields</summary>
    <p className="sheet-note">Order built-in fields, custom fields & dividers together.</p>
    {controls}
  </details> : <div className="sheet-fields"><h4>{label}</h4>{controls}</div>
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
  const builtIn = section.kind === 'standard' ? section.id : kind
  const native = builtIn && nativeSheetFields[builtIn].length ? builtIn : undefined
  const sectionProps = { section, hidden, update }
  return <details className="sheet-item layout-section-editor">
    <summary>{sectionTitle(section)}</summary>
    <div className="sheet-fields">
      {section.kind !== 'standard' && <label>Section Title
        <input maxLength={100} value={section.title} onChange={(event) => update({ ...section, title: event.target.value })} />
      </label>}
      <VisibilitySelect label="Section Visibility" value={sectionVisibility(section)}
        onChange={(visibility) => update({ ...section, visibility })} />
      {section.kind !== 'custom' && <Check
        label={`Show ${sectionTitle(section)} in Play`} caption={`Show ${sectionTitle(section)} in Play`}
        checked={['both', 'play'].includes(sectionVisibility(section))}
        onChange={(shown) => {
          const build = ['both', 'build'].includes(sectionVisibility(section))
          update({ ...section, showInPlay: shown, visibility: shown ? build ? 'both' : 'play' : build ? 'build' : 'hidden' })
        }} />}
      {section.kind === 'custom' && section.divider ? <button type="button" className="secondary-button" onClick={remove}>Remove Divider</button> : <>
      {native && <hr className="sheet-divider editor-divider" />}
      {kind && native && <SectionFields {...sectionProps} placement="entryFields" label={`Fields on Each ${entryNames[kind]}`}
        native={native} addLabel={`Add ${entryNames[kind]} Field`} sections={sections}
        move={(field, destination) => move(field, destination, 'entryFields')} />}
      <hr className="sheet-divider editor-divider" />
      <SectionFields {...sectionProps} placement="fields" label="Section Fields" native={!kind ? native : undefined}
        addLabel="Add Field" sections={sections} move={(field, destination) => move(field, destination, 'fields')} />
      {kind && native && <hr className="sheet-divider editor-divider" />}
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
      </>}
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
    if (!kind || section.kind === 'custom' || !section.entryFields?.length && !section.fieldOrder && !section.nativeFields?.some(({ calculation }) => calculation)) return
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

function EditorAction({ label, title, onClick, primary }: { label: string; title: string; onClick: () => void; primary?: boolean }) {
  return <button className={primary ? 'primary-button' : 'secondary-button'} type="button" title={title} onClick={onClick}>{label}</button>
}

function SheetTypeEditor({ type, pack, update, remove }: {
  type: SheetTypeDefinition; pack: ContentPack; update: (type: SheetTypeDefinition) => void; remove: () => void
}) {
  const [view, setView] = useState<SheetMode | null>(null)
  const definition = { ...type, layout: { sections: layoutSections(type.layout),
    hiddenPlayControls: type.layout?.hiddenPlayControls ?? [], sectionDividers: true as const } }
  function withSections(sections: LayoutSection[]) {
    update({ ...definition, layout: { ...definition.layout, sections } })
  }
  return <details className="sheet-item pack-sheet-type"><summary>{type.name || 'Unnamed Sheet Type'}</summary><div className="sheet-fields">
      <details className="sheet-item"><summary>Sheet Type Details</summary><div className="sheet-fields">
        <label>Sheet Type Name<input maxLength={60} value={definition.name} onChange={(event) => update({ ...definition, name: event.target.value })} /></label>
        <label>Library Tab Name<input maxLength={60} value={definition.plural} onChange={(event) => update({ ...definition, plural: event.target.value })} /></label>
        <label>Sheet Type ID<input maxLength={64} value={definition.id} onChange={(event) => update({ ...definition, id: event.target.value })} /></label>
        <label>Base Rules<select value={definition.base} onChange={(event) => update({ ...definition,
          base: event.target.value === 'enemy' ? 'enemy' : 'character',
        })}><option value="character">Character</option><option value="enemy">Enemy</option></select></label>
        <button type="button" className="secondary-button" onClick={() => {
          if (!window.confirm(`Remove ${definition.name} from the draft pack?`)) return
          remove()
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
            const current = placement === 'entryFields' && item.kind !== 'custom' ? item.entryFields ?? [] : item.fields ?? []
            const next = { ...item, [placement]: i === at ? current.filter((entry) => entry !== field) : [...current, field] }
            if (i === at && next.kind !== 'custom' && next.fieldOrder) {
              next.fieldOrder = next.fieldOrder.filter((key) => key !== 'field:' + field.id)
            }
            return next
          }))} />} />
      <div className="inline-actions"><button type="button" className="secondary-button" onClick={() => withSections([...definition.layout.sections,
        { kind: 'custom', id: newId('section'), title: 'New Section', visibility: 'both', fields: [] },
      ])}>Add Section</button>
        <button type="button" className="secondary-button" onClick={() => withSections([...definition.layout.sections,
          { kind: 'custom', id: newId('divider'), title: 'Section Divider', visibility: 'both', divider: true, fields: [] },
        ])}>Add Divider</button></div>
      <hr className="sheet-divider editor-divider" />
      <div className="inline-actions">
        {(['build', 'play'] as const).map((mode) => <button key={mode} type="button" className="secondary-button" aria-pressed={view === mode}
          onClick={() => setView(view === mode ? null : mode)}>{mode === 'build' ? 'Preview Build' : 'Preview Play'}</button>)}
      </div>
      {view && <LayoutPreview key={view + JSON.stringify([pack.manifest, definition])} mode={view} pack={pack} definition={definition} />}
  </div></details>
}

export function SheetLayoutEditor({ source, onClose, onSave }: {
  source?: ContentPack
  onClose: () => void
  onSave: (pack: ContentPack) => void
}) {
  const [pack, setPack] = useState(() => draftPack(source))
  const [error, setError] = useState('')
  const types = pack.sheetTypes ?? []
  const manifest = pack.manifest

  function save() {
    try {
      for (const type of types) {
        const issue = type.layout && layoutFormulaIssue(type.layout.sections)
        if (issue) throw new Error(issue)
      }
      const checked = validateContentPack(pack)
      setError('')
      exportPack(checked)
      onSave(checked)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message + ' Check the names, IDs, and dropdown options in your draft.' : 'Check your layout draft.')
    }
  }

  return <section className="panel sheet-fields layout-editor" aria-labelledby="layout-editor-title">
    <h3 id="layout-editor-title">New Pack Editor</h3>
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
    {types.map((type, index) => <SheetTypeEditor key={index} type={type} pack={pack}
      update={(next) => setPack({ ...pack, sheetTypes: types.map((item, i) => i === index ? next : item) })}
      remove={() => setPack({ ...pack, sheetTypes: types.filter((_, i) => i !== index) })} />)}
    {pack.tags.map((tag, index) => <TagDefinitionEditor key={index} tag={tag}
      onChange={(next) => setPack({ ...pack, tags: pack.tags.map((item, i) => i === index ? next : item) })}
      onRemove={() => { if (window.confirm(`Remove ${tag.label} from the draft?`)) setPack({ ...pack, tags: pack.tags.filter((_, i) => i !== index) }) }} />)}
    {pack.conditions.map((condition, index) => <ConditionDefinitionEditor key={index} condition={condition}
      onChange={(next) => setPack({ ...pack, conditions: pack.conditions.map((item, i) => i === index ? next : item) })}
      onRemove={() => { if (window.confirm(`Remove ${condition.label} from the draft?`)) setPack({ ...pack, conditions: pack.conditions.filter((_, i) => i !== index) }) }} />)}
    <div className="pack-editor-toolbar" aria-label="Pack editor actions" role="group">
      <EditorAction label="Sheet" title="Add a sheet type" onClick={() =>
        setPack({ ...pack, sheetTypes: [...types, newSheetType(types)] })} />
      <EditorAction label="Tag" title="Add a Tag" onClick={() => {
        const tag: ReferenceTag = { id: 'custom.' + newId('tag'), label: 'New Tag', category: 'Unique', contexts: ['Skill'],
          functions: null, cost: { kind: 'fixed', amount: 0, unit: 'BP' }, parameters: [], ruleText: '', section: pack.manifest.displayName }
        setPack({ ...pack, tags: [...pack.tags, tag] })
      }} />
      {(['Bane', 'Boon'] as const).map((kind) => <EditorAction key={kind} label={kind} title={`Add a ${kind}`} onClick={() => {
        const condition: ConditionDefinition = { id: 'condition.' + kind.toLowerCase() + '.' + newId('custom'), kind, label: 'New ' + kind, ruleText: '' }
        setPack({ ...pack, conditions: [...pack.conditions, condition] })
      }} />)}
      <EditorAction label="Save" title="Download the pack and open its installation preview" primary onClick={save} />
      <EditorAction label="Close" title="Close the pack editor" onClick={() => {
        if (window.confirm('Close the pack editor and discard this draft? Save it first to keep a copy.')) onClose()
      }} />
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
  </section>
}
