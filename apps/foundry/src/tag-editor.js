import { inheritedFlaw, inheritanceTag, summonBinding, summonConflict } from '@mutts/core/library/summon-flaws'
import {whenBinding,whenChoices,whenHelp,whenIssue,whenValue,selectWhen} from '@mutts/core/library/flaw-events'
import { canApproveTagCost, editableTagCost, tagNeedsValue, referencesChild } from '@mutts/core/library/build-cost'
import {buildTagChoice} from '@mutts/core/library/build-tag-choices'
import { categoryOrder, tagCategories, modifierFunctions } from '@mutts/core/domain/sheet'
import { canUseTagDefinition, findLinkedTag, findTags, rankedMatches, referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { icon } from './icons.js'
import { button, choose, el, field } from './controls.js'
import { repeatBinding } from './build-review.js'
import { entryTags, sortedTags } from './skill-tags.js'
import { reference } from './exchange.ts'

const official = reference.manifest
export const definitions = reference.tags.map(def => ({
  def, pin:{packId:official.id,contentVersion:official.contentVersion,rulesRevision:official.rulesRevision},
  attribution:[official.source.title,official.source.attribution,official.source.license].filter(Boolean).join(' · ')
}))

export function tagInstance({def,pin,attribution}) {
  return {id:crypto.randomUUID(),label:def.label,category:def.category,variables:def.parameters.map(p => ({name:p.name,value:''})),
    reference:{...pin,definitionId:def.id,snapshot:tagSnapshot(def,attribution)}}
}

function sortedDefinitions(options, categories) {
  return sortedTags(options, categories, option => option.def.label, option => option.def.category)
}

export function tagEditor(panel,entry,refresh,bindings,ui,editable,subordinate=false,available=[],stamina=true,parentSkills=available) {
  let skills = available
  const categories = categoryOrder[entry.function] ?? ['Flaw','Bane']
  const catalog = sortedDefinitions(definitions.filter(({def}) => canUseTagDefinition(def,categories,entry.function)), categories)
  const unit = entry.function ? 'BP' : 'FP'
  const rows = new Map()
  const approvalFields = new Map()
  let lines = []
  const content=el('div'),heading=el('div'),title=el('h3')
  heading.className='builder-section-heading'
  const picker=el('section'),pickerHeader=el('div')
  pickerHeader.className='builder-section-heading'
  picker.className='builder-picker'
  panel.append(heading,content)
  if(editable)panel.append(picker)
  function switchTo(view) {
    ui.view=view
    ui.open=null
    rebuild()
    if(view==='library')picker.querySelector('input[type=search]')?.focus()
  }
  function add(tag) {
    if(!entry.function && tag.category==='Bane')entry.bane=tag
    else entry.tags.push(tag)
    switchTo('tags')
    refresh()
    rows.get(tag)?.name.closest('button')?.focus()
  }
  function updateRows(costs) {
    lines=costs
    for(const [tag,{name,hint,amount,removeButton}] of rows){
      const cost=lines.find(line=>line.id===tag.id)
      const bound=tag.whenTarget?.id && skills.find(s=>s.id===tag.whenTarget.id)
      name.textContent=tagDisplayName(bound ? {...tag,variables:[...tag.variables,{name:'X',value:bound.name}]} : tag)
      if(removeButton){
        removeButton.title='Remove Tag: '+name.textContent
        removeButton.setAttribute('aria-label',removeButton.title)
      }
      const approval=canApproveTagCost(findLinkedTag(reference,tag),tag,cost?.needsCreditApproval)
      hint.textContent=[tagNeedsValue(reference,tag) && 'Needs Value', approval && !tag.creditConfirmed && 'Needs Approval'].filter(Boolean).join(' · ')
      if(amount){
        amount.textContent=(cost?.amount??'—')+' '+unit
        amount.title=cost?.note??''
      }
    }
    for(const [tag,control] of approvalFields){
      control.parentElement.hidden=!canApproveTagCost(findLinkedTag(reference,tag),tag,lines.some(line=>line.id===tag.id && line.needsCreditApproval))
      control.disabled=!editable || (!tag.creditConfirmed && editableTagCost(reference,tag)===null)
    }
  }
  function tagHeading(tag,amount) {
    const group=el('span'),name=el('strong'),hint=el('small')
    group.className='builder-tag-name'
    group.append(name,hint)
    rows.set(tag,{name,hint,amount})
    return group
  }
  function removeControl(tag,remove) {
    const control=button('',()=>{
      const toggles=[...content.querySelectorAll('.builder-tag')]
      const index=toggles.indexOf(control.closest('.builder-tag-row')?.querySelector('.builder-tag'))
      remove()
      rebuild()
      refresh()
      const remaining=content.querySelectorAll('.builder-tag')
      const focus=remaining[Math.min(index,remaining.length-1)]??content.querySelector('.builder-tag[aria-expanded=true]')??pickerHeader.querySelector('button')
      focus?.focus()
    })
    control.className='builder-remove-tag'
    control.innerHTML=icon('trash')
    rows.get(tag).removeButton=control
    return control
  }
  function tagFields(article,tag,depth=0,referenced=false,parents=[]) {
    const definition=findLinkedTag(reference,tag)
    if (tag.reference) {
      article.append(el('p',tag.reference.snapshot.description),el('small',tag.reference.snapshot.printedCost))
      if (!definition) article.append(el('p','Review this saved Tag. Its official definition is unavailable in this release.'))
      if (canApproveTagCost(definition,tag,true)) {
        const label=el('label'),credit=el('input')
        label.className='builder-tag-approval'
        credit.type='checkbox'
        credit.checked=Boolean(tag.creditConfirmed)
        credit.onchange=()=>{tag.creditConfirmed=credit.checked;refresh()}
        label.append(credit,'Approved Cost')
        article.append(label)
        approvalFields.set(tag,credit)
      }
    } else {
      const label = field(article,'Custom Tag Name',tag.label)
      label.oninput = () => { tag.label = label.value; refresh() }
      const category = choose(article,'Category',(entry.function ? tagCategories : [tag.category]).filter(Boolean).map(c => [c,c]))
      category.value = tag.category
      category.onchange = () => { tag.category = category.value; rebuild(); refresh() }
      const cost = field(article,'Manual Cost',tag.cost,'number')
      cost.removeAttribute('min')
      cost.oninput = () => { tag.cost = cost.value === '' ? null : cost.valueAsNumber; refresh() }
    }

    if (!tag.reference) {
      const addName = field(article,'New Variable Name','')
      article.append(button('Add Variable',() => {
        const name = addName.value.trim()
        if (!name || tag.variables.some(v => v.name === name)) throw new Error('Enter a distinct variable name.')
        tag.variables.push({name,value:''})
        rebuild(); refresh()
      }))
    }
    const missing=(definition?.parameters??[]).filter(p=>!tag.variables.some(v=>v.name===p.name))
    for (const variable of [...tag.variables,...missing.map(p=>({name:p.name,value:''}))]) {
      const param=definition?.parameters.find(p=>p.name===variable.name)
      const numeric=param?.kind==='integer'
      const nested=param?.kind==='tag' && depth<8 && !whenBinding(definition?.id)
      const summon=summonBinding(definition?.id)
      const when=variable.name==='X' && (summon || whenBinding(definition?.id))
      const label=when && summon?'Summon Skill (X)':when?'Skill or Tag (X)':numeric ? variable.name+' · Whole Number' : nested ? param.categories.join(' / ')+' Tag' : variable.name==='X'?'Binding (X)':variable.name
      const row=tag.reference?article:el('div')
      if(!tag.reference){
        row.className='builder-variable'
        article.append(row)
      }
      const optional=referenced && numeric && variable.name==='N'
      const input=field(row,optional?'N · Optional':label,optional && variable.value==='N'?'':variable.value,numeric?'number':'text')
      if(optional)input.placeholder='Any N'
      if(numeric) {
        if(param.minimum==null)input.removeAttribute('min');else input.min=String(param.minimum)
        if(param.maximum!=null)input.max=String(param.maximum)
        if(param.minimum!=null || param.maximum!=null){
          article.append(el('small',param.minimum==null?'Maximum '+param.maximum:param.maximum==null?'Minimum '+param.minimum:param.minimum+' to '+param.maximum))
        }
      }
      const choices=new Map()
      if(nested){
        const options=sortedDefinitions(definitions.filter(o=>param.categories.includes(o.def.category)),param.categories)
        for(const option of options){
          const {def}=option
          let text=def.label+' · '+def.category+' · '+referenceCost(def)
          if(choices.has(text))text+=' · '+def.id
          choices.set(text,option)
          if(tag.nestedTag?.reference?.definitionId===def.id)input.value=text
        }
      }
      const suggestions=definition?.id.endsWith('-x-function') && variable.name==='X'?modifierFunctions:bindings
      const optionsForX=when?whenChoices(skills,stamina,summon):[]
      const guidance=el('small')
      if(!numeric && (when || choices.size || suggestions.length)){
        const list=el('datalist')
        list.id='bindings-'+crypto.randomUUID()
        if(when){
          for(const {value,detail} of optionsForX)list.append(new Option(detail,value))
          input.value=whenValue(tag,variable.value,optionsForX)
          guidance.textContent=whenIssue(variable.value,optionsForX,tag.whenTarget)||(summon?'Choose an [Independent] [Summon] Skill.':whenHelp)
          article.append(guidance)
        }else for(const text of nested?choices.keys():new Set(suggestions))list.append(new Option(text))
        input.setAttribute('list',list.id)
        input.placeholder=summon?'Search Summon Skills…':when?'Search Skills or Tags…':nested?'Search Tags or Enter a Binding':'Search or Enter a Binding'
        article.append(list)
      }
      input.oninput=()=>{
        if(!tag.variables.includes(variable))tag.variables.push(variable)
        if(when){
          const next=selectWhen(tag,input.value,optionsForX)
          variable.value=next.variables.find(v=>v.name==='X').value
          if(next.whenTarget)tag.whenTarget=next.whenTarget
          else delete tag.whenTarget
          guidance.textContent=whenIssue(variable.value,optionsForX,tag.whenTarget)||(summon?'Choose an [Independent] [Summon] Skill.':whenHelp)
          refresh()
          return
        }
        const match=choices.get(input.value)
        if(match) {
          if(tag.nestedTag?.reference?.definitionId!==match.def.id)tag.nestedTag=tagInstance(match)
          variable.value=tagDisplayName(tag.nestedTag)
        }else{
          variable.value=input.value
          if(variable.name==='X' && tag.nestedTag) {
            delete tag.nestedTag
            article.querySelector(':scope > .builder-nested')?.remove()
          }
        }
        for(const parent of parents){
          const x=parent.variables.find(v=>v.name==='X')
          if(x && parent.nestedTag)x.value=tagDisplayName(parent.nestedTag)
        }
        refresh()
      }
      // Updating nested controls on change keeps typing and native suggestion navigation intact.
      if(nested)input.onchange=()=>{rebuild();refresh()}
      if (!tag.reference && editable) {
        const remove=button('',()=>{
          const index=tag.variables.indexOf(variable)
          tag.variables.splice(index,1)
          rebuild()
          refresh()
          const inputs=content.querySelectorAll('.builder-tag-fields:not([hidden]) .builder-variable input')
          const focus=inputs[Math.min(index,inputs.length-1)]??content.querySelector('.builder-tag[aria-expanded=true]')
          focus?.focus()
        })
        remove.title='Remove Variable: '+variable.name
        remove.setAttribute('aria-label',remove.title)
        remove.className='builder-icon-button'
        remove.innerHTML=icon('trash')
        row.append(remove)
      }
    }
    if (tag.nestedTag) {
      const nested=el('div'),header=el('div')
      nested.className='builder-nested'
      header.className='builder-tag-row'
      header.append(tagHeading(tag.nestedTag))
      if(editable)header.append(removeControl(tag.nestedTag,()=>{
        delete tag.nestedTag
        const binding=tag.variables.find(v=>v.name==='X')
        if(binding)binding.value=''
      }))
      nested.append(header)
      article.append(nested)
      tagFields(nested,tag.nestedTag,depth+1,referenced||referencesChild(definition?.id),[tag,...parents])
    }
    if(!editable)for(const field of article.querySelectorAll('input,select,button'))field.disabled=true
  }
  function selected() {
    const tags=entryTags(entry)
    title.append(el('small',String(tags.length)))
    let category
    for(const tag of tags) {
      const amount=el('small'),arrow=el('span','›')
      arrow.className='builder-chevron'
      const summary=el('button')
      summary.type='button';summary.className='builder-tag'
      summary.append(el('small',category===tag.category?'':tag.category),tagHeading(tag,amount),amount,arrow)
      category=tag.category
      const detail=el('div');detail.className='builder-tag-fields'
      const row=el('div')
      row.className='builder-tag-row'
      row.append(summary)
      if(editable)row.append(removeControl(tag,()=>{
        if(entry.bane===tag)entry.bane=null
        else entry.tags=entry.tags.filter(t=>t!==tag)
        if(ui.open===tag.id)ui.open=null
      }))
      content.append(row,detail)
      function toggle(open){
        summary.setAttribute('aria-expanded',String(open))
        detail.hidden=!open
        if(open && !detail.childElementCount){
          tagFields(detail,tag)
          updateRows(lines)
        }
      }
      toggle(ui.open===tag.id)
      summary.onclick=()=>{
        ui.open=ui.open===tag.id?null:tag.id
        for(const sibling of content.querySelectorAll('.builder-tag[aria-expanded=true]')){
          sibling.setAttribute('aria-expanded','false');sibling.parentElement.nextElementSibling.hidden=true
        }
        toggle(ui.open===tag.id)
      }
    }
    if(!tags.length)content.append(el('p','No Tags Selected'))
    updateRows(lines)
  }
  function library(){
    pickerHeader.append(button('Close Tag Selection',()=>switchTo('tags')))
    const available=catalog.filter(({def})=>entry.function ? buildTagChoice(def,entry.function,entry.tags,subordinate) : !subordinate || !inheritanceTag(def.id))
    const availableCategories=categories.filter(category=>available.some(({def})=>def.category===category))
    const filters=el('div');filters.className='builder-filters'
    const search=field(filters,'Search Tags',ui.search??'','search')
    search.placeholder='Name or Rule Text'
    const filter=choose(filters,'Category',[['','All Categories'],...availableCategories.map(c=>[c,c])])
    filter.value=availableCategories.includes(ui.filter)?ui.filter:''
    const results=el('div');results.className='builder-options'
    const custom=button('+ Custom Tag',()=>switchTo('custom'))
    custom.className='builder-link'
    picker.append(filters,custom,results)
    function list(){
      ui.search=search.value;ui.filter=filter.value
      results.replaceChildren()
      const term=search.value.trim().toLowerCase()
      const selectedTags=entryTags(entry)
      const selectedIds=new Set(selectedTags.filter(tag=>tag.reference?.packId===official.id).map(tag=>tag.reference.definitionId))
      const matches=findTags(available.map(o=>o.def),term,filter.value,'')
      const choices=term?rankedMatches(matches,term):matches
      const byId=new Map(available.map(o=>[o.def.id,o]))
      for(const def of choices){
        const option=byId.get(def.id)
        const row=el('div'),text=el('details'),summary=el('summary')
        row.className='builder-option'
        summary.append(el('strong',def.label),el('small',def.category),el('small',referenceCost(def)))
        text.append(summary,el('p',def.ruleText??def.summary??''))
        const alreadySelected=selectedIds.has(def.id)
        const replace=!entry.function && def.category==='Bane' && entry.bane
        const expertiseTaken=def.category==='Expertise' && selectedTags.some(tag=>tag.category==='Expertise')
        const conflict=summonConflict(def.id,selectedTags)
        const unavailable=conflict || expertiseTaken || (alreadySelected && (replace || !repeatBinding(def)))
        const action=button(conflict?'Incompatible':unavailable?(alreadySelected?'Added':'Add'):replace?'Replace Bane':alreadySelected?'Add Another':'Add',()=>{
          add(tagInstance(option))
        })
        if(unavailable){
          action.disabled=true
          if(expertiseTaken && !alreadySelected)text.append(el('small','One Expertise Tag per Skill'))
        }
        row.append(text,action);results.append(row)
      }
      if(!results.childElementCount)results.append(el('p','No Matching Tags'))
    }
    search.oninput=filter.onchange=list
    list()
  }
  function custom(){
    pickerHeader.append(button('Back to Library',()=>switchTo('library')))
    const fields=el('div');fields.className='builder-filters'
    const draft=ui.custom??={name:'',category:ui.filter || categories[0],cost:null}
    const name=field(fields,'Name',draft.name)
    const category=choose(fields,'Category',categories.map(c=>[c,c]))
    category.value=draft.category
    const cost=field(fields,'Manual Cost',draft.cost,'number');cost.removeAttribute('min')
    fields.oninput=()=>Object.assign(draft,{name:name.value,category:category.value,cost:cost.value})
    picker.append(fields,button('Add Custom Tag',()=>{
      if(!name.value.trim())throw new Error('Enter a Custom Tag name.')
      if(!cost.validity.valid)throw new Error('Enter a whole-number cost or leave it blank.')
      add({id:crypto.randomUUID(),label:name.value.trim(),category:category.value,cost:cost.value===''?null:cost.valueAsNumber,variables:[]})
      delete ui.custom
    }))
  }
  function rebuild(){
    // Re-evaluate after adding or removing inheritance while the editor is open.
    skills = !entry.function && !subordinate && inheritedFlaw(entry) ? parentSkills : available
    rows.clear();approvalFields.clear();heading.replaceChildren(title);content.replaceChildren()
    title.textContent='Selected Tags'
    selected()
    picker.replaceChildren(pickerHeader)
    pickerHeader.replaceChildren(el('h3',ui.view==='custom'?'Custom Tag':'Tag Selection'))
    if(editable && ui.view==='library')library()
    else if(editable && ui.view==='custom')custom()
    else if(editable)pickerHeader.append(button('+ Add Tag',()=>switchTo('library')))
  }
  rebuild()
  return updateRows
}
