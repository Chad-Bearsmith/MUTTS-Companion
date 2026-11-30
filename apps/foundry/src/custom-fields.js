import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import { belongsToList, listKindOf, listPlacement, readLayoutValue, setLayoutValue } from '@mutts/core/domain/sheet-layout'
import { choose, field } from './controls.js'

export function customFields(parent,record,drafts,editable) {
  const { sheet,play } = record
  const layout = sheet.sheetType?.definition?.layout
  if (!layout) return
  const scope = sheetTypeKey(sheet.sheetType)
  function add(def,entry) {
    if (def.visibility === 'hidden' || !['text','textarea','number','select','checkbox'].includes(def.kind)) return
    const key = JSON.stringify([scope,def.id,entry?.id])
    const original = readLayoutValue(sheet.layoutValues,scope,def,entry?.id)
    const label = entry ? entry.name+' · '+def.label : def.label
    const control = def.kind === 'select' ? choose(parent,label,[['',''],...def.options.map(v => [v,v])]) : field(parent,label,original,def.kind)
    const saved = drafts.get(key)
    const value = saved ? saved.value : original
    if (def.kind === 'checkbox') control.checked = Boolean(value)
    else control.value = value ?? ''
    control.disabled = !editable
    if (def.kind === 'number') control.removeAttribute('min')
    control.title = def.help
    control.oninput = () => drafts.set(key,{layout:true,def,scope,entryId:entry?.id,original:saved ? saved.original : original,
      value:def.kind === 'checkbox' ? control.checked : def.kind === 'number' ? control.value === '' ? null : control.valueAsNumber : control.value})
  }
  const lists = {skills:sheet.skills,flaws:sheet.flaws,banes:play.root.effects.filter(e => e.kind === 'Bane'),
    boons:play.root.effects.filter(e => e.kind === 'Boon'),counters:play.root.trackers}
  for (const section of layout.sections) {
    if (section.visibility === 'hidden') continue
    for (const def of section.fields ?? []) add(def)
    const kind = listKindOf(section)
    if (!kind) continue
    for (const entry of lists[kind]) {
      if (!belongsToList(layout,scope,kind,entry,section.kind === 'list' ? listPlacement(scope,section) : undefined)) continue
      for (const def of section.entryFields ?? []) add(def,entry)
    }
  }
}

export function applyCustomDraft(sheet,{def,scope,entryId,original,value}) {
  if (readLayoutValue(sheet.layoutValues,scope,def,entryId) !== original) throw new Error(def.label+' changed in another edit.')
  if (def.kind === 'number' && value !== null && !Number.isFinite(value)) throw new Error('Enter a number for '+def.label+'.')
  if (value === null) sheet.layoutValues = (sheet.layoutValues ?? []).filter(v => v.scope !== scope || v.field !== def.id || v.entryId !== entryId)
  else sheet.layoutValues = setLayoutValue(sheet.layoutValues,scope,def.id,value,entryId)
}
