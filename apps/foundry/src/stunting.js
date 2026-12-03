// Skill Rules → Skill Stunting. Price the temporary Tags separately from the permanent build.
import { categoryOrder } from '@mutts/core/domain/sheet'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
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
  return def.contexts.includes('Skill') && canUseTagDefinition(def,categoryOrder[fn]??[],fn) &&
    !['Function','Trigger','Restriction','Independent','Expertise'].includes(def.category) &&
    def.id!=='unique.stunt' && (def.category!=='Range'||def.id==='range.any')
}
function complete(tag){
  const def=findLinkedTag(reference,tag)
  if(def?.id==='unique.n-targets' && Number(tagVariableValue(tag,'N'))<1)return false
  return def && def.parameters.every(p=>hasTagBinding(tagVariableValue(tag,p.name),p)) && (!tag.nestedTag || complete(tag.nestedTag))
}
export function stuntCost(entry,tags){
  const reduced=entry.tags.some(t=>findLinkedTag(reference,t)?.id==='unique.stunt')
  const base=tags.length&&!reduced?25:0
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
  const dialog=sheetDialog('Choose Stunt Tags')
  dialog.classList.add('mutts-stunt')
  dialog.prepend(el('small',[actorName,entry.name].filter(Boolean).join(' · ')))
  const tags=globalThis.structuredClone(selected),summary=el('div'),list=el('div')
  const search=field(dialog,'Search Tags','','search')
  search.placeholder='Search by Tag or Category'
  list.className='stunt-catalog';summary.className='stunt-summary';summary.setAttribute('aria-live','polite')
  const catalog=sortedTags(definitions.filter(o=>stuntOption(o.def,entry.function)),categoryOrder[entry.function],o=>o.def.label,o=>o.def.category)
  const submit=button('Use These Tags',()=>{
    if(!stuntCost(entry,tags))throw new Error('Complete the selected Tag bindings.')
    apply(tags);dialog.close()
  })
  submit.className='primary'
  function update(){
    const pricing=stuntCost(entry,tags)
    const total=pricing && inspect(tags)
    summary.replaceChildren(el('small',!tags.length?'No temporary Tags selected':pricing?'Base Penalty '+pricing.base+' + Tag Costs '+pricing.cost:'Review the selected Tag values and bindings.'))
    const numbers=el('div');numbers.className='stunt-figures'
    for(const [name,value] of [['Skill Stunting Penalty',pricing?-pricing.penalty:'—'],['Adjusted Skill Total',Number.isSafeInteger(total)&&pricing?(pricing.penalty?total+' → '+(total-pricing.penalty):total):'—']]){
      const column=el('div');column.append(el('small',name),el('strong',value));numbers.append(column)
    }
    summary.append(numbers);submit.disabled=!pricing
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
          if(def.id==='unique.n-targets')input.min=1
          else if(param.minimum==null)input.removeAttribute('min')
          else input.min=param.minimum
          if(param.maximum!=null)input.max=param.maximum
        }
        input.oninput=()=>{variable.value=input.value;change()}
      }
    }
  }
  function filter(){
    list.replaceChildren()
    let category=''
    const query=search.value.trim().toLowerCase()
    for(const option of catalog){
      const {def}=option,description=def.ruleText??def.summary??''
      if(!(def.label+' '+def.category+' '+description).toLowerCase().includes(query))continue
      if(category!==def.category){list.append(el('h3',def.category));category=def.category}
      const row=el('div'),label=el('label'),check=el('input'),copy=el('span'),price=el('small'),fields=el('div')
      check.type='checkbox';check.setAttribute('aria-label',def.label)
      let tag=tags.find(t=>t.reference.definitionId===def.id)
      check.checked=!!tag;copy.append(el('b',def.label),el('small',description));label.append(check,copy,price)
      row.className='stunt-entry';row.append(label,fields);list.append(row)
      function reprice(){
        const amount=tag && editableTagCost(reference,tag)
        price.textContent=def.category==='Damage'?'10 BP':amount!=null?amount+' BP':referenceCost(def)
        update()
      }
      function bindings(){
        fields.replaceChildren()
        if(tag)parameters(fields,tag,def,reprice)
        price.textContent=def.category==='Damage'?'10 BP':tag && editableTagCost(reference,tag)!=null?editableTagCost(reference,tag)+' BP':referenceCost(def)
      }
      check.onchange=()=>{
        if(check.checked){tag=tagInstance(option);tags.push(tag)}
        else {tags.splice(tags.indexOf(tag),1);tag=null}
        bindings();update()
      }
      bindings()
    }
    if(!list.childElementCount)list.append(el('small','No matching Tags.'))
  }
  const actions=el('div');actions.className='actions';actions.append(button('Cancel',()=>dialog.close()),submit)
  dialog.append(list,summary,actions);search.oninput=filter;filter();update();showDialog(dialog)
}

export function skillInspection(entry,extra=[],damageId){
  const tags=[...entry.tags,...extra]
  return {...entry,tags:tags.filter(t=>!damageId||t.category!=='Damage'||t.id===damageId)}
}

export function describeStunt(tags){return tags.map(tagDisplayName).join(', ')}
