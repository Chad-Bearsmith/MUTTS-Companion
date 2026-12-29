import {button,el} from './controls.js'

// A single participant can qualify in both roles. This never adds a second target.
export function roleControl(label,role,select,interpose=false,disabled=false,multiple=false,heading=false){
  const panel=el('div'),group=el('div')
  panel.className='mutts-role-choice'
  group.className='mutts-damage-choices'
  group.setAttribute('role','group')
  group.setAttribute('aria-label','Target '+label+' as')
  for(const value of ['Initiator','Recipient']){
    const option=button(value,()=>select(value))
    option.setAttribute('aria-pressed',String(role===value))
    option.disabled=disabled
    group.append(option)
  }
  if(heading)panel.append(el('strong',label))
  panel.append(group,el('small',(interpose?'Replace ':'Affects ')+
    (role==='Recipient'?label+(multiple?'':' only'):'all pending recipients')+'.'))
  return panel
}
