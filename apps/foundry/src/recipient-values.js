import {el,field} from './controls.js'

const fields=[['opposing','Opposing Final DoS'],['support','Support FDoS']]

export function recipientValue(shared,offset){
  return Math.max(0,shared+offset)
}

// The original card holds shared values and sparse, token-keyed offsets. Receipts
// store the actual numbers at confirmation, so later changes affect pending rows only.
export function recipientValues(message,state,notify){
  const host=el('div')
  const drafts=state.reactionDrafts??=new Map()
  let drawn,controls=[]
  function stored(key,kind){
    return drafts.get(key+'.'+kind)??message.getFlag('mutts','reactionValues')?.[key]?.[kind]??0
  }
  function get(key,kind){
    return recipientValue(stored('shared',kind),key==='shared'?0:stored(key,kind))
  }
  function draw(rows){
    const signature=JSON.stringify(rows.map(r=>[r.key,r.label,r.pending,r.editable]))
    if(drawn!==signature){
      drawn=signature;controls=[];host.replaceChildren()
      function pair(key,label,editable){
        const line=el('section');line.className='mc-reactions'
        line.append(el('strong',label))
        const pair=el('div');pair.className='mc-pair';line.append(pair);host.append(line)
        for(const [kind,title] of fields){
          const input=field(pair,title,get(key,kind),'number')
          input.setAttribute('aria-label',title)
          input.disabled=!editable
          const hint=el('small');hint.className='mc-offset'
          input.parentElement.append(hint)
          const path=key+'.'+kind
          input.oninput=()=>{
            if(!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber))return
            drafts.set(path,input.valueAsNumber-(key==='shared'?0:stored('shared',kind)))
            notify()
          }
          input.onchange=async()=>{
            if(!drafts.has(path) || !(message.isAuthor || globalThis.game.user.isGM))return
            const value=drafts.get(path)
            try{
              await message.update({['flags.mutts.reactionValues.'+path]:value})
              if(drafts.get(path)===value)drafts.delete(path)
            }catch(error){drafts.delete(path);globalThis.ui.notifications.error(error.message)}
            notify()
          }
          controls.push({key,kind,input,hint})
        }
      }
      const shared=rows.length>1
      if(shared && rows.some(r=>r.pending))pair('shared','All Recipients',rows.some(r=>r.editable&&r.pending))
      for(const r of rows){
        if(r.pending)pair(r.key,r.label,r.editable)
        else{
          const line=el('small',r.label+' · Resolved');line.className='mc-resolved-recipient';host.append(line)
        }
      }
    }
    for(const {key,kind,input,hint} of controls){
      if(input!==document.activeElement)input.value=get(key,kind)
      const delta=get(key,kind)-stored('shared',kind)
      const show=key!=='shared' && rows.length>1 && delta!==0
      hint.hidden=!show;hint.textContent=show?(delta>0?'+':'')+delta:''
      input.title=show?'Shared '+stored('shared',kind)+' · Individual Offset '+hint.textContent:''
      if(show)input.setAttribute('aria-description',input.title)
      else input.removeAttribute('aria-description')
    }
  }
  return {host,get,draw}
}
