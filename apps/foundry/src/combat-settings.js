import {reactionModes} from '@mutts/core/library/reaction-modes'
import {button,el,promptActions,sheetDialog,showDialog} from './controls.js'

const descriptions = {
  ...reactionModes,
  Manual: 'Skip optional prompts. Players can roll Reactions manually from their sheets. Combat targets are still required.',
}
const mandatory = '[Automatic] Reactions are always mandatory.'
export const reactionSetting = {
  choices: Object.fromEntries(Object.keys(descriptions).map(mode=>[mode,mode])),
  hint: [...Object.entries(descriptions).map(([mode,description]) =>
    mode+(mode==='Guided'?' (default)':'')+ ' — '+description),mandatory].join('\n'),
}

function combatSettings(){
  const {game}=globalThis
  const editable=game.user.isGM
  const dialog=sheetDialog('Combat Settings',editable?'MUTTS':'MUTTS · View Only')
  const list=el('section')
  list.className='mode-list'
  list.setAttribute('role','radiogroup')
  list.setAttribute('aria-label','Reaction Mode')
  list.append(el('strong','Reaction Mode'))
  for(const [mode,description] of Object.entries(descriptions)){
    const label=el('label'),radio=el('input'),text=el('span')
    label.className='mode-choice'
    radio.type='radio'
    radio.name='reaction-mode'
    radio.value=mode
    radio.setAttribute('aria-label',mode)
    radio.checked=game.settings.get('mutts','reactionMode')===mode
    radio.disabled=!editable
    text.append(el('b',mode))
    if(mode==='Guided')text.append(el('small','Default'))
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

export function trackerSettings(header){
  if(!header || header.querySelector('.mutts-combat-settings'))return
  const gear=button('',combatSettings)
  gear.className='mutts-combat-settings'
  gear.title='Combat Settings'
  gear.setAttribute('aria-label',gear.title)
  gear.innerHTML='<svg class="sheet-icon" viewBox="0 0.5 24 24" aria-hidden="true"><path d="M10 2h4l.6 2.4 1.6.7 2.1-1.2 2.8 2.8-1.2 2.1.7 1.6L23 11v3l-2.4.6-.7 1.6 1.2 2.1-2.8 2.8-2.1-1.2-1.6.7L14 23h-4l-.6-2.4-1.6-.7-2.1 1.2-2.8-2.8 1.2-2.1-.7-1.6L1 14v-3l2.4-.6.7-1.6-1.2-2.1 2.8-2.8 2.1 1.2 1.6-.7Z M16 12.5a4 4 0 1 1-8 0 4 4 0 1 1 8 0"></path></svg>'
  // The phase label is added by a separate render hook.
  globalThis.queueMicrotask(()=>{
    const anchor=header.querySelector('[data-mutts-phase]')
    const menu=header.querySelector('.encounter-controls .right button')
    if(!anchor && menu)return menu.before(gear)
    const row=el('div')
    row.className='mutts-combat-actions'
    if(anchor){anchor.before(row);row.append(anchor)}
    else header.append(row)
    row.append(gear)
  })
}
