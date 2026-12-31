import { bindPlacementButtons } from './independent-token.js'
import { zonePortraitUpdate } from './import-art.js'
import { sizeWealth } from './wealth-input.js'
import { emptyIndependentBuild } from '@mutts/core/domain/sheet'
import { isCharacterArt } from '@mutts/core/domain/sheet-validation'
import { button, el, field, sheetDialog, showDialog } from './controls.js'
import { deploying } from './combat-phases.js'
import { applyResource } from './play.js'
import { cleanupDialog } from './cleanup.js'

export function portraitDialog(app){
  const doc=app.document, item=doc.documentName==='Item'
  const read=stored=>item?stored.entry.entity?.art:stored.sheet.art
  const zone=doc.type==='environment'
  const initial=zone?doc.system.art:read(JSON.parse(doc.system.portable)),initialImg=doc.img
  let art=initial,path=initialImg===doc.constructor.DEFAULT_ICON?null:initialImg
  const nativePortrait=zone || !item && doc.getFlag('mutts','importedPortrait')!==undefined
  const dialog=sheetDialog(zone?'Environmental Zone Portrait':'Change Portrait',doc.name), stage=el('div')
  stage.className='portrait-stage'
  const preview=()=>{stage.replaceChildren();const src=nativePortrait?path:art||path;if(src){const image=el('img');image.src=src;image.alt='Selected portrait';stage.append(image)}else stage.textContent='No portrait selected'}
  dialog.append(stage);preview()
  const upload=field(dialog,'Choose Image','','file')
  dialog.append(el('small','PNG, JPEG, WebP or GIF · Up to 1 MiB'))
  upload.accept='image/png,image/jpeg,image/webp,image/gif'
  const save=button('Apply Portrait',async()=>{
    if(!doc.isOwner || !app.isEditable)throw new Error('Only an owner can edit this portrait.')
    if(zone){
      const token=doc.prototypeToken.texture.src,random=doc.prototypeToken.randomImg
      const changes=await zonePortraitUpdate(doc,art,path)
      if(initial!==doc.system.art || initialImg!==doc.img || token!==doc.prototypeToken.texture.src || random!==doc.prototypeToken.randomImg)
        throw new Error('The portrait or token changed. Reopen it before saving.')
      await doc.update(changes)
      dialog.close()
      return
    }
    const stored=JSON.parse(doc.system.portable)
    if(initial!==read(stored)||initialImg!==doc.img)throw new Error('The portrait changed. Reopen it before saving.')
    const target=item?(stored.entry.entity??=emptyIndependentBuild()):stored.sheet
    if(art)target.art=art;else delete target.art
    await doc.update({'system.portable':JSON.stringify(stored),img:path||doc.constructor.DEFAULT_ICON})
    dialog.close()
  })
  save.className='primary'
  upload.onchange=async()=>{
    const file=upload.files[0];if(!file)return
    save.disabled=true
    try{
      if(file.size>1048576)throw new Error('Choose an image up to 1 MiB.')
      const reader=new globalThis.FileReader()
      const value=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)})
      if(!isCharacterArt(value))throw new Error('Choose a PNG, JPEG, WebP or GIF image.')
      const check=new globalThis.Image();check.src=value;await check.decode()
      path=art=value;preview()
    }catch(error){globalThis.ui.notifications.error(error.message)}
    finally{save.disabled=false}
  }
  const actions=el('div');actions.className='actions'
  if(globalThis.game.user.can('FILES_BROWSE'))actions.append(button('Browse Files',async()=>{
    dialog.close()
    const picker=new globalThis.foundry.applications.apps.FilePicker.implementation({type:'image',current:art?'':path,callback:value=>{art=null;path=value;preview()}})
    picker.addEventListener('close',()=>showDialog(dialog),{once:true})
    try{await picker.browse()}catch(error){showDialog(dialog);throw error}
  }))
  actions.append(button('Cancel',()=>dialog.close()))
  actions.append(button('Remove Portrait',()=>{art=null;path=null;upload.value='';preview()}),save)
  dialog.append(actions);showDialog(dialog)
}

export function bindPlaySheet(app,root){
  bindPlacementButtons(root,app.document)
  const doc=app.document,actor=doc.actor??doc
  // Combat membership can change without a document update. Reuse the
  // normal sheet render so the rail, parent AP and retained drafts agree.
  const rail=root.querySelector('.rail')
  if(rail){
    let pending=deploying(doc)
    rail.addEventListener('refreshSkill',()=>{
      const next=deploying(doc)
      if(next===pending)return
      pending=next
      void app.render()
    })
  }
  root.addEventListener('click',e=>{
    if(!app.isEditable)return
    const b=e.target.closest('button')
    if(!b)return
    try{
      if(b.hasAttribute('data-art'))portraitDialog(app)
      if(b.hasAttribute('data-end-session')||b.dataset.action==='end-scene')cleanupDialog(actor,b.hasAttribute('data-end-session'))
    }catch(error){globalThis.ui.notifications.error(error.message)}
  })
  for(const input of root.querySelectorAll('[data-balance]')){
    if(input.dataset.balance==='wealth'){
      sizeWealth(input)
      input.addEventListener('input',()=>sizeWealth(input))
    }
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur()}}
    input.onchange=async()=>{
      if(input.value==='')input.value='0'
      const n=input.valueAsNumber,prior=Number(input.defaultValue),key=input.dataset.balance
      if(n===prior ||input.disabled)return
      input.disabled=true
      try{
        if(!app.isEditable||!doc.isOwner||!Number.isSafeInteger(n)||n<0)throw new Error('Enter a non-negative whole balance.')
        const target='parentAp' in input.dataset?actor:doc
        const stored=JSON.parse(target.system.portable)
        const state=target.documentName==='Item'?stored.session?.state:stored.play.root
        const current=key==='wealth'?stored.play.wealth??0:state?.[key]??0
        if(current!==prior)throw new Error('The balance changed. Review its current value before editing.')
        if(key==='wealth'){
          if(doc.type==='enemy'&&stored.play.wealth==null)throw new Error('This Enemy has no Wealth balance.')
          stored.play.wealth=n;await doc.update({'system.portable':JSON.stringify(stored)})
        }else await applyResource(target,key,n-current)
      }catch(error){globalThis.ui.notifications.error(error.message);await app.render()}
      finally{input.disabled=false}
    }
  }
}
