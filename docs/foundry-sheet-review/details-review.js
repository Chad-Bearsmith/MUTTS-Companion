import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { emptyEntityPlay } from '@mutts/core/domain/play'
import { previewImport, reference } from '../../apps/foundry/src/exchange.ts'
import { customFields, applyCustomDraft } from '../../apps/foundry/src/custom-fields.js'
import { esc } from './effects-review.js'
import { sheet, play } from './model.js'

const now=new Date().toISOString()
export let identity={id:'24913bfa-9ee6-4e78-97f3-84ce15ddbe5f',name:'Mara Vale',createdAt:now,updatedAt:now,rulesRevision:reference.manifest.rulesRevision}
export let packs=[]
const drafts=new Map()
let originalPortrait=''
export function initPortrait(src){originalPortrait=src;sheet.art=src}
export function portraitDialog(owner,modal,dialog,refresh){
  const data=owner?(owner.entity??={}):sheet
  let image=data.art??''
  modal('Change Portrait',`<form class="portrait-form"><div class="portrait-stage"></div><label>Choose Image<input type="file" accept="image/png,image/webp,image/jpeg,image/gif"></label><small>PNG, JPEG, WebP or GIF · Up to 1 MiB</small><p role="status"></p><div class="actions"><button type="button" data-library>Use Sample Art</button><button type="button" data-remove>Remove</button><button class="primary">Save Portrait</button></div></form>`)
  const f=dialog.querySelector('form'),file=f.querySelector('input'),save=f.querySelector('.primary')
  const draw=()=>{f.querySelector('.portrait-stage').innerHTML=image?`<img src="${esc(image)}" alt="Selected portrait">`:'<span>No portrait selected</span>'}
  draw();f.querySelector('[data-library]').onclick=()=>{image=originalPortrait;draw()};f.querySelector('[data-remove]').onclick=()=>{file.value='';image='';draw()}
  file.onchange=async()=>{const chosen=file.files[0];if(!chosen)return
    const status=f.querySelector('[role=status]');status.textContent=''
    if(chosen.size>1048576 || !['image/png','image/jpeg','image/webp','image/gif'].includes(chosen.type)){status.textContent='Choose a supported image under 1 MiB.';return}
    save.disabled=true
    try{const reader=new FileReader();const src=await new Promise((ok,fail)=>{reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(chosen)});const probe=new Image();probe.src=src;await probe.decode();image=src;draw()}
    catch{status.textContent='This file could not be opened as an image.'}finally{save.disabled=false}
  }
  f.onsubmit=e=>{e.preventDefault();if(image)data.art=image;else delete data.art;dialog.close();refresh()}
}
export function detailsPage(pane,{owner,modal,dialog,refresh,loaded,portrait}) {
  const id=owner?.id??'root'
  const fields=drafts.get(id)??{name:owner?.name??identity.name,description:(owner??sheet).description,notes:play.notes,custom:new Map()}
  const art=(owner?owner.entity:sheet)?.art
  pane.innerHTML=`<div class="heading"><h2>${owner?'Independent':'Character'} Details</h2></div><form class="details-form"><section class="detail-card"><div class="section-head"><h3>Identity</h3></div><div class="identity-fields"><button type="button" class="detail-art" aria-label="Change Portrait">${art?`<img src="${esc(art)}" alt="">`:'+'}</button><label>Name<input name="entryName" required value="${esc(fields.name)}"></label></div><label>Description<textarea name="description">${esc(fields.description)}</textarea></label></section>${owner?'':`<section class="detail-card"><div class="section-head"><h3>Session Notes</h3></div><textarea aria-label="Session Notes" name="notes">${esc(fields.notes)}</textarea></section><section class="detail-card" data-extra><div class="section-head"><h3>Custom Fields</h3></div><div data-custom></div></section>`}<div class="detail-save"><small role="status">${drafts.has(id)?'Unsaved changes':''}</small><button class="primary">Save Changes</button></div></form>${owner?'':'<details class="detail-card exchange"><summary>Character Exchange</summary><div class="actions"><button data-import>Import Character</button><button data-export>Export Character</button></div></details>'}`
  const form=pane.querySelector('form'),f=form.elements
  pane.querySelector('.detail-art').onclick=portrait
  if(!owner){const box=pane.querySelector('[data-custom]');customFields(box,{sheet,play},fields.custom,true);pane.querySelector('[data-extra]').hidden=!box.childElementCount}
  form.oninput=()=>{fields.name=f.entryName.value;fields.description=f.description.value;if(f.notes)fields.notes=f.notes.value;drafts.set(id,fields);form.querySelector('[role=status]').textContent='Unsaved changes'}
  form.onsubmit=e=>{e.preventDefault();if(!fields.name.trim())return;(owner??identity).name=fields.name.trim();(owner??sheet).description=fields.description
    if(!owner){play.notes=fields.notes;for(const draft of fields.custom.values())applyCustomDraft(sheet,draft)}
    drafts.delete(id);refresh();pane.querySelector('[role=status]').textContent='Saved'}
  if(owner)return
  pane.querySelector('[data-export]').onclick=()=>{
    const backup=createBackup([{...identity,sheet,play}],packs)
    const data=JSON.stringify(backup,null,2)
    parseBackup(data)
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download=identity.name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
  }
  pane.querySelector('[data-import]').onclick=()=>{
    modal('Import Character','<form><label>Companion Backup<input type="file" accept=".json,application/json" required></label><p role="status">Choose a single-character backup to preview it here.</p><button class="primary" disabled>Open in Preview</button></form>')
    const form=dialog.querySelector('form'),file=form.querySelector('input'),submit=form.querySelector('button')
    let plan
    file.onchange=async()=>{plan=null;submit.disabled=true;if(!file.files[0])return
      try{plan=previewImport(await file.files[0].text());form.querySelector('p').textContent=[plan.record.name,plan.record.sheet.skills.length+' Skills',...plan.warnings].join(' · ');submit.disabled=false}
      catch(error){form.querySelector('p').textContent=error.message}}
    form.onsubmit=e=>{e.preventDefault();if(!plan)return
      const {sheet:next,play:session,...meta}=plan.record
      for(const k of Object.keys(sheet))delete sheet[k];Object.assign(sheet,next)
      for(const k of Object.keys(play))delete play[k];Object.assign(play,session)
      for(const s of sheet.skills.filter(s=>s.function==='Independent'))if(!play.independent.some(i=>i.id===s.id))play.independent.push({id:s.id,state:emptyEntityPlay(null)})
      identity=meta;packs=plan.packs;drafts.clear();dialog.close();loaded()}
  }
}
