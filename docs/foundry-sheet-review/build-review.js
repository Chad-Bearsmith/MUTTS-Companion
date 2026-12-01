// Editable Character Build study. Only the disposable review character is changed.
import '../../apps/foundry/public/build.css'
import { canImprove } from './session-review.js'
import { characterBudget } from '@mutts/core/library/build-profile'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { skillCost, flawCost } from '@mutts/core/library/build-cost'
import { readTotal, play, sheet, universals } from './model.js'
import { reference } from '../../apps/foundry/src/exchange.ts'
import { emptyIndependentBuild, skillFunctions } from '@mutts/core/domain/sheet'
import { emptyEntityPlay } from '@mutts/core/domain/play'
import { tagSnapshot } from '@mutts/core/library/reference'
import { icon } from '../../apps/foundry/src/icons.js'

const esc = v => String(v ?? '').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const banes = reference.tags.filter(t=>t.id.startsWith('flaw-bane.') && !t.parameters.length)
const packages = ['Flexible Basic Package','Well-Rounded Basic Package']
let list = 'Skills', search = ''
const option = (name,current) => '<option '+(name === current ? 'selected' : '')+'>'+esc(name)+'</option>'
export function markControl(entry, state) {
  const resolved = state.improvement.some(m => m.skillId === entry.id && m.status === 'resolved')
  const checked = state.improvement.some(m => m.skillId === entry.id)
  const name = esc(entry.name)
  return `<label class="improvement-check" title="${resolved ? 'Resolved this session' : 'Mark '+name+' for Improvement'}">
    <input type="checkbox" data-improve="${esc(entry.id)}" aria-label="Mark ${name} for Improvement"
      ${checked ? 'checked' : ''} ${resolved || !canImprove(entry) ? 'disabled' : ''}>${resolved ? '<small>Resolved</small>' : ''}</label>`
}
export function characterBuild(pane,{refresh,modal,dialog}) {
  const entries = () => list === 'Skills' ? sheet.skills : sheet.flaws
  function ledger() {
    return entries().filter(e=>(e.name+' '+(e.function??'')).toLowerCase().includes(search.toLowerCase())).map(e=>
      '<div class="build-entry">'+(e.function?markControl(e,play.root):'')+'<button data-entry="'+esc(e.id)+'" class="entry-name"><b>'+esc(e.name)+'</b><small>'+esc(e.function ?? e.bane?.label ?? 'Flaw')+'</small></button><b>'+esc(e.buildPoints ?? e.flawPoints)+' '+(e.function?'BP':'FP')+'</b><button data-entry="'+esc(e.id)+'" aria-label="Edit '+esc(e.name)+'">'+icon('build')+'</button></div>').join('') || '<p class="subtle">No matching entries.</p>'
  }
  function pending() {
    const marks=play.root.improvement.filter(m=>m.status==='pending')
    return '<div class="build-cap"><h3>Improvements</h3><button type="button" data-action="end-session">End Session</button></div>'+(marks.map(m=>'<div class="build-entry"><b>'+esc(m.name)+'</b><small>Pending</small></div>').join('') || '<small>No pending marks.</small>')
  }
  function render() {
    pane.innerHTML='<div class="build-study"><div class="heading"><h2>Character Build</h2></div><section class="build-budget"><div class="build-cap"><h3>BP Budget</h3><select aria-label="Creation Package" id="build-package">'+packages.map(p=>option(p,sheet.creationPackage)).join('')+'</select></div><div id="build-pools" class="build-pools"></div></section>'+
      '<section class="build-universals"><div class="build-cap"><h3>Universal Skills</h3></div>'+universals.map(u=>'<div class="build-universal">'+markControl(u,play.root)+'<b>'+icon(u.id)+u.name+'</b><label>BP<input aria-label="'+u.name+' BP" data-bp="'+u.id+'" type="number" step="1" min="0" value="'+esc(sheet[u.id].buildPoints)+'"></label><div class="build-stat" id="stat-'+u.id+'"></div></div>').join('')+
      '<small role="status" id="build-status"></small></section>'+
      '<section><div class="build-cap"><div class="build-switch">'+['Skills','Flaws'].map(k=>'<button aria-pressed="'+(k===list)+'" data-list="'+k+'">'+k+' <small>'+sheet[k.toLowerCase()].length+'</small></button>').join('')+'</div><button id="build-new">+ Add '+(list==='Skills'?'Skill':'Flaw')+'</button></div><input type="search" aria-label="Search '+list+'" placeholder="Search '+list.toLowerCase()+'" id="build-search" value="'+esc(search)+'"><div id="build-ledger">'+ledger()+'</div></section><section id="build-pending">'+pending()+'</section></div>'
    update()
  }
  function update() {
    const b=characterBudget(sheet)
    const pools=b ? [['Universal',b.universal,b.caps.universal],...['expertise','defend','general','flaws'].filter(k=>b.caps[k]).map(k=>[k==='flaws'?'Earned Flaw':k[0].toUpperCase()+k.slice(1),b.pools.spent[k],b.pools.spent[k]+b.pools.remaining[k]])] : []
    const valid=[...pane.querySelectorAll('input[type=number]')].every(i=>i.validity.valid && (i.value==='' || Number.isSafeInteger(i.valueAsNumber)))
    pane.querySelector('#build-pools').innerHTML=pools.map(([name,spent,cap])=>'<div><small>'+name+'</small><div class="budget-figure"><strong>'+Math.max(0,cap-spent)+'</strong> left</div><progress max="'+Math.max(cap,1)+'" value="'+spent+'"></progress><small>'+spent+' / '+cap+' BP used</small></div>').join('')
    for (const u of universals) {
      const s=sheet[u.id],v=readTotal(u)
      pane.querySelector('#stat-'+u.id).innerHTML='<strong>'+esc(v.total ?? '—')+'</strong> Skill Total<small>'+((s.buildPoints==null && s.total!=null)?'Manual base ':'Base ')+esc(v.base ?? '—')+'</small>'
    }
    pane.querySelector('#build-status').textContent=[valid?'':'Enter whole, non-negative values',b?.overBudget?b.overBudget+' BP over budget':''].filter(Boolean).join(' · ')
  }
  function editor(entry) {
    const flaw=list==='Flaws', isNew=!entry
    const e=entry ?? {id:crypto.randomUUID(),name:'',description:'',tags:[],...(flaw?{flawPoints:0,bane:null,magnitude:null}:{function:'Action',total:null,buildPoints:0})}
    const points=flaw?'flawPoints':'buildPoints'
    const baneField = flaw ? '<label>Bane Tag<select name="bane">'+banes.map(t=>'<option value="'+esc(t.id)+'" '+(e.bane?.reference.definitionId===t.id?'selected':'')+'>'+esc(t.label)+'</option>').join('')+'</select></label>' : ''
    function selectedBane() {
      const def=banes.find(t=>t.id===f.bane.value)
      const m=reference.manifest
      return {id:e.bane?.id ?? crypto.randomUUID(),label:def.label,category:def.category,variables:[],reference:{packId:m.id,contentVersion:m.contentVersion,rulesRevision:m.rulesRevision,definitionId:def.id,snapshot:tagSnapshot(def,m.source.attribution)}}
    }
    modal((isNew?'Add ':'Edit ')+(flaw?'Flaw':'Skill'),'<form id="build-entry-form"><label>Name<input required name="entryName" value="'+esc(e.name)+'"></label>'+(!flaw && isNew?'<label>Function<select name="fn">'+skillFunctions.map(n=>option(n,e.function)).join('')+'</select></label>':'')+'<label>'+(flaw?'Flaw Points':'Build Points')+'<input required type="number" name="points" min="0" step="1" value="'+esc(e[points])+'"></label><label>Description<textarea name="description">'+esc(e.description)+'</textarea></label>'+baneField+'<small>'+e.tags.filter(Boolean).map(t=>esc(tagDisplayName(t))).join(' · ')+'</small><p id="entry-cost"></p><button class="primary">Save '+(flaw?'Flaw':'Skill')+'</button></form>')
    const form=dialog.querySelector('form'),f=form.elements
    function estimate() {
      const candidate={...e,[points]:f.points.valueAsNumber}
      if(f.fn) candidate.function=f.fn.value
      if(f.bane) candidate.bane=selectedBane()
      const cost=(flaw?flawCost:skillCost)(reference,candidate)
      form.querySelector('#entry-cost').textContent='Tag Cost '+(cost.total ?? '—')+' · '+(cost.result ?? cost.message ?? '')
    }
    form.oninput=estimate;estimate()
    form.onsubmit=event=>{
      event.preventDefault()
      if (!f.entryName.value.trim() || !Number.isSafeInteger(f.points.valueAsNumber)) return
      Object.assign(e,{name:f.entryName.value.trim(),description:f.description.value,[points]:f.points.valueAsNumber})
      if(f.fn) e.function=f.fn.value
      if(isNew && e.function==='Passive'){delete e.total;e.magnitude=null;e.remainder=null}
      if(f.bane) e.bane=selectedBane()
      if(isNew && e.function==='Independent') {
        e.entity=emptyIndependentBuild()
        play.independent.push({id:e.id,state:emptyEntityPlay(null)})
      }
      if(isNew) entries().push(e)
      const mark=play.root.improvement.find(m=>m.skillId===e.id)
      if(mark) mark.name=e.name
      dialog.close();render()
    }
  }
  render()
  // Delegate from the pane only while this view is mounted.
  pane.oninput=event=>{
    if (!pane.querySelector('.build-study')) return
    const i=event.target
    if(i.id==='build-search'){search=i.value;pane.querySelector('#build-ledger').innerHTML=ledger();return}
    if(i.id==='build-package') sheet.creationPackage=i.value
    else if(i.dataset.bp) {
      const valid=i.validity.valid && (i.value==='' || Number.isSafeInteger(i.valueAsNumber))
      i.setAttribute('aria-invalid',String(!valid))
      if (!valid) {update();return}
      sheet[i.dataset.bp].buildPoints=i.value===''?null:i.valueAsNumber
    } else return
    update()
    refresh()
  }
  pane.onchange=event=>{
    if (event.target.matches('[data-improve]') && pane.querySelector('.build-study')) {
      // The sheet updates the shared mark before refreshing this summary.
      pane.querySelector('#build-pending').innerHTML=pending()
    }
  }
  pane.onclick=event=>{
    if (!pane.querySelector('.build-study')) return
    const b=event.target.closest('button')
    if(!b)return
    if(b.dataset.list){list=b.dataset.list;search=''}
    else if(b.dataset.entry || b.id==='build-new'){editor(entries().find(e=>e.id===b.dataset.entry));return}
    else return
    render()
  }
}
