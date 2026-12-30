import { independentInvestments } from '@mutts/core/library/build-profile'
import { bindItemExchange } from './item-exchange.js'
import { isUniversalId, universalStatus, universalRow } from '@mutts/core/library/universal-improvement'
import { creationPackages, enemyTiers, enemyThreats } from '@mutts/core/domain/sheet-type'
import { alphabetical } from './skill-tags.js'
import { setImprovement } from './play.js'
import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'

function pool(name,spent,cap) {
  return {name,spent,cap,max:Math.max(1,cap),left:Math.abs(cap-spent),caption:spent>cap?'over':'left',meter:true}
}
function selector(label,path,choices,current) {
  return {label,path,options:choices.map(value=>({value,text:value || 'No package selected',selected:value===(current ?? '')}))}
}
function pendingMarks(state,skills) {
  const names=new Map(skills.map(s=>[s.id,s.name]))
  return state.improvement.filter(m=>m.status==='pending').map(m=>({...m,name:names.get(m.skillId) ?? m.name}))
}
function overview(heading,editable,cards,skills,pools,extra) {
  const flawCount=cards.filter(c=>c.flaw).length
  const functions=extra.independent ? skillFunctions.filter(fn=>fn!=='Independent') : skillFunctions
  return {heading,editable,cards,skills,pools,functions,flawCount,skillCount:cards.length-flawCount,...extra}
}
export function actorBuild(view,editable) {
  const {sheet,play}=view.record
  const showImprovement=view.kind!=='Enemy'
  const selectors=view.kind==='Enemy' ? [
    selector('Enemy tier','sheet.enemyProfile.tier',enemyTiers,sheet.enemyProfile?.tier ?? 'Basic'),
    selector('Threat','sheet.enemyProfile.threat',enemyThreats,sheet.enemyProfile?.threat ?? 'Foe'),
  ] : [selector('Creation Package','sheet.creationPackage',['',...creationPackages],sheet.creationPackage)]
  const b=view.budget
  const pools=b ? [
    pool('Universal',b.universal,b.caps.universal),
    ...['expertise','defend','general'].filter(k=>b.caps[k]).map(k=>
      pool(k[0].toUpperCase()+k.slice(1),
        b.pools.spent[k]+(k==='general'?b.pools.uncovered:0),
        b.caps[k])),
    {
       ...pool('Flaw BP',b.pools.spent.flaws+b.pools.remaining.flaws,b.caps.flaws),
       left:b.pools.remaining.flaws,
      caption:'available',
      earned:true
    }
  ] : []
  const status=universalStatus(play.root.improvement)
  const pending=pendingMarks(play.root,sheet.skills).filter(m=>!isUniversalId(m.skillId))
  if(status==='pending')pending.push({name:universalRow.label})
  const skills=view.universals.map(stat=>{
    return {...stat,rollId:stat.id,icon:stat.id,path:'sheet.'+stat.id+'.buildPoints',bp:sheet[stat.id].buildPoints,
      showImprovement,trackImprovement:showImprovement && editable && status!=='resolved',checked:Boolean(status),resolved:status==='resolved'}
  })
  return overview(view.kind+' Build',editable,view.cards,skills,pools,{pending:alphabetical(pending),showImprovement,selectors,over:b?.overBudget,
    character:view.kind==='Character',creationComplete:view.kind==='Character' && sheet.creationComplete===true,packageName:sheet.creationPackage ?? 'No Package Selected'})
}

export function independentBuild(entry,health,parentCard,cards,state,editable) {
  const entity = entry.entity ?? emptyIndependentBuild()
  const {skillBP, flawPoints} = independentInvestments(entity)
  return overview('Independent Build',editable,cards,[{...parentCard,...health,rollId:health.id,id:entry.id,markName:entry.name,icon:'health',
    path:'entry.buildPoints',bp:entry.buildPoints}],[
    {name:'Subordinate Skills',left:skillBP,caption:'BP invested'},
    {name:'Flaw Points',left:flawPoints,caption:'FP invested'},
    {name:'Creation Flaw BP',left:entity.flawAllowance ?? '—',caption:'BP',
      path:'entry.entity.flawAllowance',inputValue:entity.flawAllowance ?? ''},
  ],{showImprovement:parentCard.showImprovement,independent:true,pending:alphabetical([...(parentCard.marked ? [{skillId:entry.id,name:entry.name}] : []),...pendingMarks(state,entity.skills)])})
}

// Keep rapid edits in order and patch only the chosen path on the latest portable record.
const writes=new WeakMap()
function enqueue(doc,run) {
  const job=(writes.get(doc) ?? Promise.resolve()).catch(()=>{}).then(run)
  writes.set(doc,job)
  return job
}

export function bindBuild(app,root,view,{edit,remove,markOwner,sharedCards=[]}) {
  const doc=app.document
  const build=root.querySelector('.build-study')
  const state=app.buildState ??= {list:'Skills',search:''}
  bindItemExchange(app,root)
  if (build) {
    const pending=app.buildInputs ??= new Map()
    const expected=new Map()
    for(const control of build.querySelectorAll('[data-build-path]')) {
      const path=control.dataset.buildPath
      if(pending.has(path)) control.value=pending.get(path) ?? ''
      expected.set(path,control.value)
    }
    for(const row of build.querySelectorAll('.universal-points')){
      // replaceSheet preserves the focused input across renders to keep its caret.
      const minus=row.querySelector('[data-bp-step="-1"]')
      const syncStep=()=>{
        const input=row.querySelector('input')
        minus.disabled=input.disabled || !(input.valueAsNumber>0)
      }
      row.addEventListener('input',syncStep)
      syncStep()
      for(const button of row.querySelectorAll('[data-bp-step]'))button.onclick=()=>{
        const input=row.querySelector('input')
        if(!app.isEditable || input.disabled)return
        if(button===minus)input.stepDown()
        else input.stepUp()
        input.dispatchEvent(new globalThis.Event('input',{bubbles:true}))
      }
    }
    const search=build.querySelector('[data-build-search]')
    const filter=build.querySelector('[data-build-function]')
    const empty=build.querySelector('[data-build-empty]')
    const clear=empty.querySelector('[data-clear-filters]')
    const sync=()=>{
      for (const b of build.querySelectorAll('[data-ledger]')) b.setAttribute('aria-pressed',String(b.dataset.ledger===state.list))
      const addButton=build.querySelector('[data-build-add]')
      if(addButton) addButton.textContent='+ Add '+state.list.slice(0,-1)
      const upload=build.querySelector('[data-build-import]')
      if(upload){
        upload.title='Import Skills & Flaws'
        upload.setAttribute('aria-label',upload.title)
      }
      const skills=state.list==='Skills'
      const total=skills ? view.skillCount : view.flawCount
      const query=state.search.trim().toLowerCase()
      search.value=state.search
      search.closest('label').hidden=total<2 && !state.search
      build.querySelector('[data-search-label]').textContent='Search '+state.list
      filter.value=state.functionFilter ?? ''
      filter.closest('label').hidden=!skills || (total<2 && !filter.value)
      let count=0
      for(const row of build.querySelectorAll('[data-kind]')) {
        row.hidden=row.dataset.kind!==state.list ||
          (skills && Boolean(filter.value) && row.dataset.function!==filter.value) ||
          !row.dataset.text.toLowerCase().includes(query)
        if(!row.hidden) count++
      }
      empty.hidden=Boolean(count)
      empty.querySelector('span').textContent=total ? 'No matching '+state.list.toLowerCase()+'.' : 'No '+state.list.toLowerCase()+' yet.'
      clear.hidden=!total
    }
    sync()
    const toggle=build.querySelector('[data-profile-toggle]')
    const confirmation=build.querySelector('[data-profile-confirm]')
    if(toggle && confirmation){
      const complete=view.creationComplete===true
      const showConfirmation=open=>{
        toggle.hidden=open
        confirmation.hidden=!open
      }
      toggle.onclick=()=>showConfirmation(true)
      confirmation.querySelector('[data-profile-cancel]').onclick=()=>{showConfirmation(false);toggle.focus()}
      const accept=confirmation.querySelector('[data-profile-accept]')
      accept.onclick=async()=>{
        accept.disabled=true
        try{
          await enqueue(doc,async()=>{
            if(!doc.isOwner || !app.isEditable) throw new Error('An owner or GM must edit this build.')
            const stored=JSON.parse(doc.system.portable)
            if(Boolean(stored.sheet.creationComplete)!==complete) return
            if(complete) delete stored.sheet.creationComplete
            else stored.sheet.creationComplete=true
            stored.character.updatedAt=new Date().toISOString()
            await doc.update({'system.portable':JSON.stringify(stored)})
          })
        }catch(error){globalThis.ui.notifications.error(error.message)}
        finally{accept.disabled=false}
      }
    }
    search.oninput=()=>{state.search=search.value;sync()}
    filter.onchange=()=>{state.functionFilter=filter.value;sync()}
    clear.onclick=()=>{
      state.search=''
      state.functionFilter=''
      sync()
      if(!search.closest('label').hidden)search.focus()
      else build.querySelector('[aria-pressed=true]')?.focus()
    }
    build.addEventListener('click',async e=>{
      const b=e.target.closest('button')
      if(b?.dataset.ledger){state.list=b.dataset.ledger;state.search='';sync()}
      if(b?.dataset.buildRemove && app.isEditable){
        b.disabled=true
        try {await remove(b.dataset.buildRemove)} catch(error){globalThis.ui.notifications.error(error.message)}
        finally {b.disabled=false}
      }
      if(b?.dataset.buildEdit || b?.hasAttribute('data-build-add') && app.isEditable) {
        b.disabled=true
        try {await edit(state.list==='Skills'?'skill':'flaw',b.dataset.buildEdit)} catch(error){globalThis.ui.notifications.error(error.message)}
        finally {b.disabled=false}
      }
    })
    build.addEventListener('input',e=>{
      const input=e.target,path=input.dataset.buildPath
      if(!path || !app.isEditable) return
      const numeric=input.type==='number'
      const value=numeric ? input.value===''?null:input.valueAsNumber : input.value
      const status=build.querySelector('[data-build-status]')
      const invalid=numeric && (!input.validity.valid || value!==null && !Number.isSafeInteger(value))
      input.setAttribute('aria-invalid',String(invalid))
      if(invalid){
        status.textContent='Enter whole, non-negative values';return
      }
      const previous=expected.get(path)
      expected.set(path,input.value)
      pending.set(path,value)
      enqueue(doc,async()=>{
        if(!doc.isOwner) throw new Error('An owner or GM must edit this build.')
        const stored=JSON.parse(doc.system.portable)
        if(path.startsWith('sheet.enemyProfile.')) stored.sheet.enemyProfile ??= {tier:'Basic',threat:'Foe'}
        if(path==='entry.entity.flawAllowance') {
  if(stored.entry?.function!=='Independent')
    throw new Error('Only Independent Skills have Creation Flaw BP.')
  stored.entry.entity ??= emptyIndependentBuild()
}
        const parts=path.split('.'),leaf=parts.pop()
        const parent=parts.reduce((o,key)=>o[key],stored)
        if(String(parent[leaf] ?? '')!==previous && String(parent[leaf] ?? '')!==String(value ?? '')) throw new Error('This field changed. Review its current value before editing again.')
        if(path==='sheet.creationPackage' && !value) delete parent[leaf]
        else parent[leaf]=value
        if(stored.character) stored.character.updatedAt=new Date().toISOString()
        await doc.update({'system.portable':JSON.stringify(stored)})
      }).catch(error=>{globalThis.ui.notifications.error(error.message);app.render()})
        .finally(()=>{if(pending.get(path)===value) pending.delete(path)})
    })
  }
  async function mark(id,status){
    // Shared Skills have play controls but are never investments in the Independent's Build.
    const shared=sharedCards.find(s=>s.id===id)
    const c=shared ?? [...view.skills,...view.cards].find(s=>s.id===id)
    if(!doc.isOwner || !app.isEditable || !c?.trackImprovement)throw new Error('This Improvement mark is unavailable.')
    const target=shared ? doc.actor : markOwner?.(id)??doc
    await enqueue(target,()=>setImprovement(target,{id:c.portableId??id,name:c.markName??c.name},status,Boolean(shared)))
    if(target!==doc && !shared)await app.render()
  }
  root.addEventListener('change',e=>{
    const input=e.target
    if(!input.dataset.improve || input.disabled)return
    const checked=input.checked
    mark(input.dataset.improve,checked?'pending':null).catch(error=>{
      input.checked=!checked
      globalThis.ui.notifications.error(error.message)
      if(app.rendered)void app.render()
    })
  })
}
