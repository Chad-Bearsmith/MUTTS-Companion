import {alphabetical,tagLabels,tagChips} from './skill-tags.js'
// The ledger edits common fields. Its full editor handles Tags, bindings and nested builds.
import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { tagSnapshot } from '@mutts/core/library/reference'
import { button, choose, el, field, promptActions, sheetDialog } from './controls.js'
import { newItem, readItem, reference } from './exchange.ts'

export function editBuildEntry({type,entry,subordinate=false,save,open}) {
  const flaw=type==='flaw', kind=flaw?'Flaw':'Skill'
  const dialog=sheetDialog((entry?'Edit ':'Add ')+kind,entry?.name)
  const form=el('form')
  const name=field(form,'Name',entry?.name)
  name.required=true
  const fn=!entry && !flaw && choose(form,'Function Tag',skillFunctions.filter(k=>!subordinate || k!=='Independent').map(k=>[k,k]))
  const pointsKey=flaw?'flawPoints':'buildPoints'
  const points=field(form,flaw?'Flaw Points':'Build Points',entry ? entry[pointsKey] : 0,'number')
  const description=field(form,'Description',entry?.description,'textarea')
  const banes=alphabetical(reference.tags.filter(t=>t.id.startsWith('flaw-bane.') && !t.parameters.length),t=>t.label)
  const bane=flaw && choose(form,'Bane Tag',[
    ...(entry ? [['',entry.bane ? tagDisplayName(entry.bane) : 'Choose a Bane']] : []),
    ...banes.map(t=>[t.id,t.label])
  ])
  // Preserve a bound, custom or exact-version Bane unless the user chooses a replacement.
  const candidate=()=>{
    const next=entry ? globalThis.structuredClone(entry) : readItem(newItem(type,name.value.trim() || 'New '+kind,fn?.value)).entry
    next.name=name.value.trim()
    next.description=description.value
    next[pointsKey]=points.value==='' ? null : points.valueAsNumber
    if(next.function==='Independent') next.entity ??= emptyIndependentBuild()
    if(bane?.value) {
      const def=banes.find(t=>t.id===bane.value), m=reference.manifest
      next.bane={id:entry?.bane?.id ?? crypto.randomUUID(),label:def.label,category:def.category,variables:[],
        reference:{packId:m.id,contentVersion:m.contentVersion,rulesRevision:m.rulesRevision,definitionId:def.id,snapshot:tagSnapshot(def,m.source.attribution)}}
    }
    return next
  }
  const summary=el('p')
  const submit=el('button','Save '+kind)
  submit.className='primary'
  const preview=el('div')
  const editors=open?[button('Open Full Editor',async()=>{await open();dialog.close()})]:[]
  form.append(preview,summary,promptActions(dialog,submit,...editors))
  function estimate() {
    const next=candidate()
    preview.replaceChildren(tagChips(next.function ?? 'Flaw',tagLabels(next)))
    const cost=(flaw?flawCost:skillCost)(reference,next)
    summary.textContent='Tag Cost '+(cost.total ?? '—')+' · '+(cost.result ?? cost.message ?? '')
  }
  form.oninput=estimate
  form.onsubmit=async event=>{
    event.preventDefault()
    if(submit.disabled || !form.reportValidity()) return
    if(!name.value.trim() || points.value!=='' && !Number.isSafeInteger(points.valueAsNumber)) {
      globalThis.ui.notifications.warn('Enter a name and whole Build Points or Flaw Points.');return
    }
    submit.disabled=true
    try {await save(candidate());dialog.close()}
    catch(error){globalThis.ui.notifications.error(error.message)}
    finally {submit.disabled=false}
  }
  estimate()
  dialog.append(form)
  dialog.addEventListener('close',()=>dialog.remove(),{once:true})
  document.body.append(dialog)
  dialog.showModal()
}
