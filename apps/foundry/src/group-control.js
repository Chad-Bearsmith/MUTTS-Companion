import { button } from './controls.js'

function groupButton(id,open){
  const control=button('',open)
  control.id=id
  control.className='mutts-group-control icon fa-solid fa-users'
  control.setAttribute('aria-label','Group Skill Roll')
  control.dataset.tooltip='Group Skill Roll'
  control.dataset.tooltipDirection='RIGHT'
  control.addEventListener('click',event=>event.stopPropagation())
  return control
}

export function installGroupControl(players,user,carolingian,open){
  document.getElementById('mutts-group-tab')?.remove()
  if(!players)return
  if(!user.isGM){players.querySelector('#mutts-group-roll')?.remove();return}
  const row=players.querySelector('#players-active .player[data-user-id="'+user.id+'"]')
  if(!row)return
  if(!row.querySelector('#mutts-group-roll'))row.append(groupButton('mutts-group-roll',open))
  // A sibling stays outside Carolingian's clipped avatar strip. Hovering the
  // shortcut itself must not expand the strip and move the button mid-click.
  if(carolingian)players.after(groupButton('mutts-group-tab',open))
}
