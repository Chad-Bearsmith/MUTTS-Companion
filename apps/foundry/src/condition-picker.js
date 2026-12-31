import {withPlayRead} from './play-read.js'
// UI-only catalog controls shared by manual sheet and chat applications.
import {effectDisplayName} from '@mutts/core/domain/bound-name'
import {conditionTargetKind} from '@mutts/core/library/automatic-play'
import {catalog, reference} from './exchange.ts'
import {sceneRecipients} from './scene-recipients.js'
import {alphabetical} from './skill-tags.js'
import {button, choose, el, field, promptActions, sheetDialog, showDialog} from './controls.js'
import {icon} from './icons.js'

const kindOfTarget = {
  'bane.amplify-x':['Damage','Bane'], 'boon.reduce-x':['Damage','Bane'],
  'bane.reduce-x':['Boon'], 'boon.amplify-x':['Boon'],
  'bane.erase-x':['Boon'], 'bane.inactivate-x':['Boon'], 'bane.recurring-x':['Damage'],
  'bane.amplify-remove-x':['Boon'], 'boon.reduce-remove-x':['Boon'],
  'bane.reduce-remove-x':['Bane'], 'boon.amplify-remove-x':['Bane']
}

function display(def) {return def.label==='Z'?'Custom '+def.kind+' (Z)':def.label}

export function conditionPicker(parent,kind,change,allowed=()=>true) {
  const panel=el('div')
  panel.className='condition-picker'
  parent.append(panel)
  let query=''
  function pick(def){
    panel.replaceChildren()
    const heading=el('div');heading.className='condition-choice'
    const back=button('Change',()=>{list();change(null);panel.querySelector('input').focus()})
    heading.append(el('h3',display(def)),back)
    panel.append(heading)
    const text=def.ruleText||''
    const end=text.indexOf('. ')
    if(text.length>230 && end>0){
      panel.append(el('p',text.slice(0,end+1)))
      const rules=el('details');rules.append(el('summary','Full Rule'),el('p',text.slice(end+2)));panel.append(rules)
    }else panel.append(el('p',text))
    change(def)
  }
  function list(){
    panel.replaceChildren()
    const search=field(panel,'Search '+kind+'s',query,'search')
    const results=el('div');results.className='condition-results';panel.append(results)
    function filter(){
      query=search.value
      const q=query.trim().toLowerCase()
      results.replaceChildren()
      for(const def of alphabetical(catalog.conditions.filter(c=>c.kind===kind && allowed(c.id)),display)){
        if(!(display(def)+' '+def.ruleText).toLowerCase().includes(q))continue
        const option=button(display(def),()=>pick(def))
        option.dataset.condition=def.id;option.append(el('span','›'));results.append(option)
      }
      if(!results.childElementCount)results.append(el('small','No Matching '+kind+'s'))
    }
    search.oninput=filter;filter()
  }
  list()
  return panel
}

export function suggestions(input,options){
  const list=el('datalist');list.id='mutts-choices-'+crypto.randomUUID()
  for(const value of new Set(options.filter(Boolean)))list.append(new Option(value,value))
  input.closest('label').after(list);input.setAttribute('list',list.id)
}

export function conditionBinding(panel,def,targets,effects,provided={}){
  panel.replaceChildren();panel.hidden=true
  if(!def || !/\b[XZ]\b/.test(def.label))return ()=>({})
  if(provided.target || provided.variable && !provided.needsTarget){
    return ()=>({variable:provided.variable,target:provided.target})
  }
  const key=def.id.slice('condition.'.length)
  const targetKind=conditionTargetKind(def.id)
  const categories=kindOfTarget[key]??[]
  const controller=key==='bane.controlled-by-x'
  let title=categories.join(' or ')+' Tag'
  if(controller)title='Controller'
  else if(def.label==='Z')title='Condition Name'
  else if(key==='bane.compel-x')title='Compulsion'
  else if(targetKind)title=targetKind==='skill'?'Affected Skill':'Applies to'
  else if(key.endsWith('-remove-x'))title=categories[0]+' to Remove'
  else if(['bane.erase-x','bane.inactivate-x'].includes(key))title='Affected Boon'
  const choices=controller?sceneRecipients().map(r=>({id:r.doc.uuid,label:r.label,value:r.doc.name})):
    targetKind?targets.filter(t=>targetKind!=='skill' ? !t.passive : t.detail==='Skill' && !['skill:health','skill:stamina'].includes(t.id)):[]
  const input=field(panel,title,provided.variable??'')
  const options=new Map()
  for(const t of choices){
    const repeated=choices.filter(o=>o.label===t.label)
    const key=repeated.length>1?t.label+' ('+(t.category??t.detail??'Token')+' '+(repeated.indexOf(t)+1)+')':t.label
    options.set(key,t)
  }
  const names=choices.length?[...options.keys()]:[
    ...reference.tags.filter(t=>categories.includes(t.category)).map(t=>t.label),
    ...effects.filter(e=>categories.includes(e.kind)).map(effectDisplayName),
    ...effects.filter(e=>e.catalog?.definitionId===def.id).map(e=>e.variable)]
  suggestions(input,names)
  panel.hidden=false;input.required=true
  return ()=>{
    const value=input.value.trim(),option=options.get(value)??[...options].find(([label])=>label.toLowerCase()===value.toLowerCase())?.[1]
    const strict=controller || /(?:boost|hinder)-x$/.test(def.id)
    if(!value || strict&&!option)throw new Error((strict?'Choose a value for ':'Enter a value for ')+title+'.')
    if(controller&&!sceneRecipients().some(r=>r.doc.uuid===option.id))throw new Error('Choose a visible controller.')
    return {variable:option?.value??option?.label??value,...(option&&{target:option.id})}
  }
}

export function conditionOutlook(parent){
  const details=el('details'),summary=el('summary'),label=el('div'),count=el('small'),number=el('strong'),rows=el('div'),baseline=el('p')
  details.className='condition-outlook';baseline.className='condition-baseline';number.setAttribute('aria-live','polite')
  label.append(el('b','Effective Magnitude'),count);summary.append(label,number,el('span','›'));details.append(summary,rows);parent.append(details,baseline)
  return model=>{
    count.textContent=model?.caption??'Complete the Application'
    number.textContent=model?model.before+' → '+model.after:'—'
    rows.replaceChildren()
    for(const r of model?.rows??[]){
      const line=el('div');line.className='pool';line.append(el('span',r.source+' · '+(r.static?'Static':'Temporary')+(r.active?'':' · Inactive')),el('b',r.previous==null?r.current:r.previous+' → '+r.current));rows.append(line)
    }
    if(model && !rows.childElementCount)rows.append(el('small','No matching active sources.'))
    baseline.hidden=model?.baseline==null
    if(!baseline.hidden)baseline.textContent='Static Baseline for This Source · '+model.baseline
  }
}

export function openConditionDialog(kind,recipient,getScope,project,apply){
  const dialog=sheetDialog('Apply '+kind,recipient)
  dialog.classList.add('condition-prompt');dialog.dataset.kind=kind
  const emblem=el('span');emblem.className='emblem';emblem.innerHTML=icon(kind.toLowerCase());dialog.querySelector('.heading').prepend(emblem)
  const form=el('form');form.noValidate=true;dialog.append(form)
  let def,bindings=()=>({}),mode='Magnitude',signature
  const picker=conditionPicker(form,kind,selection=>withPlayRead(()=>{
    def=selection
    content.hidden=!def;submit.hidden=!def;alert.textContent=''
    const scope=getScope()
    bindings=conditionBinding(binding,def,scope.targets,scope.effects)
    refresh()
    if(def)(binding.querySelector('input')??amount).focus()
  }))
  const content=el('div');content.className='condition-fields';content.hidden=true;form.append(content)
  const binding=el('div');content.append(binding)
  const amountLine=el('div'),switcher=el('div')
  amountLine.className='condition-amount';switcher.className='condition-method';amountLine.append(switcher)
  for(const method of ['Magnitude','Final DoS']) switcher.append(button(method,()=>{mode=method;refresh()}))
  const amount=field(amountLine,'',1,'number');amount.min='1'
  const conversion=el('small');amountLine.append(conversion);content.append(amountLine)
  const pair=el('div');pair.className='prompt-fields';content.append(pair)
  const source=field(pair,'Source','');source.placeholder='Choose or Enter a Source'
  const scope=getScope()
  suggestions(source,[...scope.effects.map(e=>e.source),...scope.sources])
  const duration=choose(pair,'Duration',[['temporary','Temporary'],['static','Static']])
  const outlook=conditionOutlook(content)
  const alert=el('p');alert.setAttribute('role','alert');alert.className='condition-alert';content.append(alert)
  const submit=el('button','Apply '+kind);submit.type='submit';submit.className='primary';submit.hidden=true
  form.append(promptActions(dialog,submit))
  function data(){
    const bound=bindings(),n=amount.valueAsNumber
    if(!Number.isSafeInteger(n)||n<1)throw new Error('Enter a positive whole '+(mode==='Magnitude'?'Magnitude.':'Final DoS.'))
    if(!source.value.trim())throw new Error('Choose or enter a Source.')
    return {definitionId:def.id,source:source.value.trim(),magnitude:mode==='Magnitude'?n:Math.ceil(n/5),fixed:duration.value==='static',...bound}
  }
  function refresh(){
    if(!def)return
    for(const b of switcher.children)b.setAttribute('aria-pressed',String(b.textContent===mode))
    amount.setAttribute('aria-label',mode);conversion.textContent=mode==='Final DoS'&&amount.valueAsNumber>0?'→ Magnitude '+Math.ceil(amount.valueAsNumber/5):''
    let model
    try{const args=data();model=project(args)}catch{model=null}
    outlook(model);signature=JSON.stringify(model)
    let name=display(def)
    try{name=effectDisplayName({name:def.label,kind:def.kind,catalog:{definitionId:def.id},...bindings()})}catch{ /* Incomplete binding */ }
    submit.textContent='Apply '+name
  }
  content.addEventListener('input',()=>{alert.textContent='';refresh()})
  form.onsubmit=async e=>{
    e.preventDefault();if(!def||submit.disabled)return
    submit.disabled=true
    try{
      const args=data()
      const validate=()=>{if(JSON.stringify(project(args))!==signature){refresh();throw new Error('Sources changed. Review the updated Magnitude before applying.')}}
      validate();await apply(args,validate);dialog.close()
    }catch(error){alert.textContent=error.message}finally{submit.disabled=false}
  }
  showDialog(dialog);picker.querySelector('input').focus()
}
