import {reactionModes} from '@mutts/core/library/reaction-modes'
import {button,el,promptActions,sheetDialog,showDialog} from './controls.js'

function combatSettings(){
  const {game}=globalThis
  const editable=game.user.isGM
  const dialog=sheetDialog('Combat Settings',editable?'MUTTS':'MUTTS · View Only')
  const list=el('section')
  list.className='mode-list'
  list.setAttribute('role','radiogroup')
  list.setAttribute('aria-label','Reaction Mode')
  list.append(el('strong','Reaction Mode'))
  for(const [mode,description] of Object.entries(reactionModes)){
    const label=el('label'),radio=el('input'),text=el('span')
    label.className='mode-choice'
    radio.type='radio'
    radio.name='reaction-mode'
    radio.value=mode
    radio.setAttribute('aria-label',mode)
    radio.checked=game.settings.get('mutts','reactionMode')===mode
    radio.disabled=!editable
    text.append(el('b',mode))
    if(mode==='Assisted')text.append(el('small','Default'))
    text.append(el('span',description))
    label.append(radio,text)
    list.append(label)
  }
  const note=el('div')
  note.className='mode-note'
  note.append(el('b','[Automatic]'),' Reactions are always mandatory.')
  list.append(note)
  dialog.append(list)
  if(editable){
    dialog.append(promptActions(dialog,button('Save',async()=>{
      if(!game.user.isGM)throw new Error('Only the GM can change this setting.')
      await game.settings.set('mutts','reactionMode',list.querySelector('input:checked').value)
      dialog.close()
    })))
  }else{
    list.append(el('em','Only the GM can change this setting.'))
    const footer=el('footer')
    footer.className='actions'
    footer.append(button('Close',()=>dialog.close()))
    dialog.append(footer)
  }
  showDialog(dialog)
}

export function trackerSettings(header,shortcut){
  if(!header || header.querySelector('.mutts-combat-settings'))return
  const gear=button('',combatSettings)
  gear.className='mutts-combat-settings'
  gear.title='Combat Settings'
  gear.setAttribute('aria-label',gear.title)
  gear.innerHTML='<i class="fa-solid fa-gear" aria-hidden="true"></i>'
  // The phase label is added by a separate render hook.
  if(shortcut)header.append(shortcut)
  globalThis.queueMicrotask(()=>{
    const anchor=shortcut??header.querySelector('[data-mutts-phase]')
    const menu=header.querySelector('.encounter-controls .right button')
    if(!anchor && menu)return menu.before(gear)
    const row=el('div')
    row.className='mutts-combat-actions'
    if(anchor){anchor.before(row);row.append(anchor)}
    else header.append(row)
    row.append(gear)
  })
}
