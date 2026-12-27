import {orderedTags} from '@mutts/core/domain/tag-display'
// Skill Rules → Skill Stunting. Price the temporary Tags separately from the permanent build.
import {buildTagChoice} from '@mutts/core/library/build-tag-choices'
import {requiredFunctions,skillWarnings} from '@mutts/core/library/build-warnings'
import {repeatBinding,validateBuildTags} from './build-review.js'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { editableTagCost } from '@mutts/core/library/build-cost'
import { canUseTagDefinition, findLinkedTag, hasTagBinding, referenceCost, tagVariableValue } from '@mutts/core/library/reference'
import { reference } from './exchange.ts'
import { definitions, tagInstance } from './tag-editor.js'
import { sortedTags } from './skill-tags.js'
import { button, choose, el, field, sheetDialog, showDialog } from './controls.js'

export function allowsStunt(entry){
  return ['Action','Reaction'].includes(entry?.function) && !entry.tags.some(t=>
    ['restriction.automatic','reward-restriction.no-stunt'].includes(findLinkedTag(reference,t)?.id))
}
export function stuntOption(def,fn){
  if(def.id==='unique.deployment')return false
  return (!requiredFunctions.has(def.id) || requiredFunctions.get(def.id)===fn) && def.contexts.includes('Skill') && canUseTagDefinition(def,categoryOrder[fn]??[],fn) &&
    !['Function','Trigger','Restriction','Independent','Expertise'].includes(def.category) &&
    (def.category!=='Range'||def.id==='range.any')
}
const positiveCounts=new Set(['unique.n-targets','unique.n-free','unique.explosive-n','unique.multitarget-n','bane.delayed-n-x','boon.delayed-n-x'])

export function stuntIssue(entry,combined){
  const previous=new Set(skillWarnings(reference,entry))
  const issue=skillWarnings(reference,combined).find(warning=>!previous.has(warning))
  if(issue)return issue
  try{validateBuildTags(reference,entry,combined)}catch(error){return error.message}
}

function complete(tag){
  const def=findLinkedTag(reference,tag)
  if(positiveCounts.has(def?.id) && Number(tagVariableValue(tag,'N'))<1)return false
  return def && def.parameters.every(p=>hasTagBinding(tagVariableValue(tag,p.name),p)) && (!tag.nestedTag || complete(tag.nestedTag))
}
export function stuntCost(entry,tags){
  const base=tags.length?10:0
  let cost=0
  for(const tag of tags){
    const def=findLinkedTag(reference,tag)
    if(!allowsStunt(entry)||!def||!stuntOption(def,entry.function)||!complete(tag))return null
    const n=def.category==='Damage'?10:editableTagCost(reference,tag)
    if(!Number.isSafeInteger(n))return null
    cost+=n
  }
  return Number.isSafeInteger(base+cost)?{base,cost,penalty:base+cost}:null
}

export function stuntDialog(entry,selected,inspect,apply,actorName){
  const dialog=sheetDialog('Choose Stunt Tags',[actorName,entry.name].filter(Boolean).join(' · '))
  dialog.classList.add('mutts-stunt')
  const tags=globalThis.structuredClone(selected),summary=el('div'),list=el('div')
  const search=field(dialog,'Search Tags','','search')
  search.placeholder='Search by Tag or Category'
  const selectedSection=el('section'),selectedList=el('div')
  selectedSection.className='stunt-selected'
  selectedSection.append(el('h3','Selected Tags'),selectedList)
  list.className='stunt-catalog';summary.className='stunt-summary';summary.setAttribute('aria-live','polite')
  const catalog=sortedTags(definitions.filter(o=>stuntOption(o.def,entry.function) && (repeatBinding(o.def) || !entry.tags.some(t=>t.reference?.definitionId===o.def.id))),categoryOrder[entry.function],o=>o.def.label,o=>o.def.category)
  const submit=button('Use These Tags',()=>{
    if(!stuntCost(entry,tags))throw new Error('Complete the selected Tag bindings.')
    const issue=stuntIssue(entry,skillInspection(entry,tags))
    if(issue)throw new Error(issue)
    apply(tags);dialog.close()
  })
  submit.className='primary'
  function update(){
    const pricing=stuntCost(entry,tags)
    const issue=stuntIssue(entry,skillInspection(entry,tags))
    const total=pricing && !issue && inspect(tags)
    summary.replaceChildren(el('small',!tags.length?'No temporary Tags selected':issue?issue:pricing?'Base Penalty '+pricing.base+' + Tag Costs '+pricing.cost:'Review the selected Tag values and bindings.'))
    const numbers=el('div');numbers.className='stunt-figures'
    const figures=[['Adjusted Skill Total',Number.isSafeInteger(total)&&pricing?(pricing.penalty?total+' → '+(total-pricing.penalty):total):'—']]
    if(tags.length && (!pricing||pricing.penalty))figures.unshift(['Skill Stunting Penalty',pricing?-pricing.penalty:'—'])
    for(const [name,value] of figures){
      const column=el('div');column.append(el('small',name),el('strong',value));numbers.append(column)
    }
    summary.append(numbers);submit.disabled=!pricing || Boolean(issue)
  }
  function parameters(parent,tag,def,change,depth=0){
    for(const param of def.parameters){
      const variable=tag.variables.find(v=>v.name===param.name)
      if(param.kind==='tag'){
        const choices=definitions.filter(o=>param.categories.includes(o.def.category)&&o.def.contexts.includes('Skill'))
        const select=choose(parent,'Bind '+param.name,[['','Choose a Tag'],...choices.map(o=>[o.def.id,o.def.label+' · '+o.def.category])])
        select.value=tag.nestedTag?.reference?.definitionId??''
        const nested=el('div');parent.append(nested)
        const bind=()=>{
          nested.replaceChildren()
          const option=choices.find(o=>o.def.id===select.value)
          if(option&&tag.nestedTag&&depth<8)parameters(nested,tag.nestedTag,option.def,change,depth+1)
        }
        select.onchange=()=>{
          const option=choices.find(o=>o.def.id===select.value)
          if(option)tag.nestedTag=tagInstance(option)
          else delete tag.nestedTag
          variable.value=option?.def.label??'';bind();change()
        }
        bind()
      }else{
        const input=field(parent,param.name,variable.value,param.kind==='integer'?'number':'text')
        if(param.kind==='integer'){
          if(positiveCounts.has(def.id))input.min=Math.max(1,param.minimum??0)
          else if(param.minimum==null)input.removeAttribute('min')
          else input.min=param.minimum
          if(param.maximum!=null)input.max=param.maximum
        }
        input.oninput=()=>{variable.value=input.value;change()}
      }
    }
  }
  const entries=catalog.map(option=>{
    const {def}=option,description=def.ruleText??def.summary??''
    const row=el('div'),label=el('label'),check=el('input'),price=el('small'),panel=el('div'),fields=el('div')
    check.type='checkbox';check.setAttribute('aria-label',def.label)
    let tag=tags.find(t=>t.reference.definitionId===def.id)
    check.checked=!!tag
    label.append(check,el('b',def.label),price)
    const disclosure=button('Details',()=>expand(panel.hidden))
    disclosure.className='stunt-disclosure'
    function expand(open){
      panel.hidden=!open
      disclosure.setAttribute('aria-expanded',String(open))
    }
    expand(false)
    row.className='stunt-entry';panel.className='stunt-description'
    panel.append(el('small',description),fields);row.append(label,disclosure,panel)
    function priceTag(){
      const amount=tag && editableTagCost(reference,tag)
      price.textContent=def.category==='Damage'?'10 BP':amount!=null?amount+' BP':referenceCost(def)
    }
    function bindings(){
      fields.replaceChildren()
      if(tag)parameters(fields,tag,def,()=>{priceTag();update()})
      const text=tag && def.parameters.length?'Rules and Bindings':'Details'
      disclosure.textContent=text
      disclosure.setAttribute('aria-label',text+' for '+def.label)
      priceTag()
    }
    check.onchange=()=>{
      if(check.checked){tag=tagInstance(option);tags.push(tag)}
      else {tags.splice(tags.indexOf(tag),1);tag=null}
      expand(Boolean(tag && def.parameters.length))
      bindings();filter();update()
      if(check.isConnected)check.focus({preventScroll:true})
      else search.focus({preventScroll:true})
    }
    bindings()
    return {row,check,def,category:def.category,searchText:(def.label+' '+def.category+' '+description).toLowerCase()}
  })
  function filter(){
    const chosen=[],matches=[]
    const combinedTags=[...entry.tags,...tags]
    let category=''
    const query=search.value.trim().toLowerCase()
    for(const option of entries){
      if(option.check.checked){chosen.push(option.row);continue}
      if(!option.searchText.includes(query) || !buildTagChoice(option.def,entry.function,combinedTags,false))continue
      if(category!==option.category){category=option.category;matches.push(el('h3',category))}
      matches.push(option.row)
    }
    selectedList.replaceChildren(...chosen);selectedSection.hidden=!chosen.length
    list.replaceChildren(...(matches.length?matches:[el('small','No matching Tags.')]))
  }
  const actions=el('div');actions.className='actions';actions.append(button('Cancel',()=>dialog.close()),submit)
  dialog.append(selectedSection,list,summary,actions);search.oninput=filter;filter();update();showDialog(dialog)
}

// Damage Tags are alternatives for a single roll (Skill Rules → Damage Tags).
export function damageDeclaration(entry,extra=[],selectedId){
  const options=orderedTags([...(entry?.tags??[]),...extra].filter(tag=>tag.category==='Damage'),['Damage'])
  const selected=options.length===1?options[0]:options.find(tag=>tag.id===selectedId)
  return {options,selected}
}

export function skillInspection(entry,extra=[],damageId){
  const tags=[...entry.tags,...extra]
  return {...entry,tags:tags.filter(t=>damageId===undefined||t.category!=='Damage'||t.id===damageId)}
}
