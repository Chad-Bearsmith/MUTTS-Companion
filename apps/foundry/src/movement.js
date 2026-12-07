// Combat Zones, Move To and Reachable. Positions are declared by the table.
import {choose,el} from './controls.js'
import {rollRecipients,targetsSelf} from './scene-recipients.js'

export const zones=Array.from({length:5},(_,i)=>[String(i+1),'Zone '+(i+1)])
export function zone(value){
  const n=Number(value)
  return Number.isInteger(n) && n>=1 && n<=5?n:null
}

export function moveTo(start,end,immobile){
  if(!zone(start)||!zone(end))return null
  const attempted=Math.abs(end-start),prevented=Math.min(attempted,immobile),moved=attempted-prevented
  return {attempted,prevented,moved,end:Number(start)+Math.sign(end-start)*moved}
}

export function reachableDeclaration(form,roller){
  const area=el('section')
  area.hidden=true;form.append(area)
  let signature
  function render(profile){
    const enabled=profile?.reachable && profile.effects?.some(e=>e.action==='moveTo')
    area.hidden=!enabled
    if(!enabled)return []
    const rows=rollRecipients({...profile,roller:roller.uuid})
    const next=JSON.stringify(rows.map(r=>[r.token??r.doc.uuid,r.label]))
    if(next!==signature){
      const saved=new Map([...area.querySelectorAll('select')].map(s=>[s.dataset.target,s.value]))
      signature=next
      area.replaceChildren(el('h3','Declare Destination Zones'),el('small','Choose a zone for each intended target.'))
      for(const row of rows){
        const key=targetsSelf(profile)?roller.uuid:row.token??row.doc.uuid
        const select=choose(area,row.label,[['','Choose if Targeted'],...zones])
        select.dataset.target=key;select.value=saved.get(key)??''
      }
    }
    return [...area.querySelectorAll('select')].filter(s=>zone(s.value)).map(s=>({target:s.dataset.target,zone:zone(s.value)}))
  }
  return {render,read(profile){
    const declared=render(profile)
    if(area.hidden)return
    if(!declared.length)throw new Error('Declare a destination zone for at least one target before rolling.')
    return declared
  }}
}
