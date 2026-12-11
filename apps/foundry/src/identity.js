// Each sheet keeps its typing buffer across Foundry renders. Serialize writes so a
// later keystroke or a change to the other field cannot be overwritten by an older save.
export class IdentityEditor {
  pending=new Map()
  queue=Promise.resolve()
  message=''

  constructor(sheet){this.sheet=sheet}

  // Keep the uncommitted name separate from the Description debounce. Escape
  // must still cancel after a background document refresh or Description save.
  bindName(root,input){
    const rename=root.querySelector('[data-rename]')
    rename.onclick=()=>{
      this.editing={base:this.sheet.document.name,text:this.sheet.document.name,...this.pending.get('name')}
      rename.hidden=true
      input.hidden=false
      input.value=this.editing.text
      input.focus()
      input.select()
    }
    if(this.editing){
      rename.hidden=true
      input.hidden=false
      input.value=this.editing.text
    }
    input.oninput=()=>{this.editing.text=input.value}
    input.onkeydown=event=>{
      if(event.isComposing || !['Enter','Escape'].includes(event.key))return
      event.preventDefault()
      event.stopPropagation()
      if(event.key==='Escape'){
        this.editing=null
        this.pending.delete('name')
        if(!this.pending.size)this.show('')
      }
      input.blur()
    }
    input.onblur=()=>{
      if(!input.isConnected || this.root!==root)return
      const draft=this.editing
      this.editing=null
      input.hidden=true
      rename.hidden=false
      if(!draft)return
      const text=input.value.trim()
      if(!text || text===this.sheet.document.name){
        this.pending.delete('name')
        if(!this.pending.size)this.show('')
        return
      }
      this.pending.set('name',{base:draft.remote??draft.base,text})
      this.show('Saving…')
      this.flush()
    }
  }

  bind(root){
    this.descriptionObserver?.disconnect()
    this.root=root
    const doc=this.sheet.document
    const stored=doc.type==='environment'?{}:JSON.parse(doc.system.portable)
    this.status=root.querySelector('[data-identity-status]')
    this.show(this.message)
    for(const input of root.querySelectorAll('[data-identity-field]')){
      const key=input.dataset.identityField
      const current=key==='name'?doc.name:(stored.sheet??stored.entry).description
      input.defaultValue=current
      input.value=this.pending.get(key)?.text??current
      input.disabled=!this.sheet.isEditable
      if(key==='name'){
        this.bindName(root,input)
        continue
      }
      // Also fit descriptions in clients without native field-sizing.
      if(globalThis.CSS && !globalThis.CSS.supports('field-sizing: content')){
        const fit=()=>{
          if(!input.clientWidth)return
          input.style.height='auto'
          const borders=input.offsetHeight-input.clientHeight
          input.style.height=input.scrollHeight+borders+'px'
        }
        let width=0
        this.descriptionObserver=new globalThis.ResizeObserver(()=>{
          if(width===input.clientWidth)return
          width=input.clientWidth
          fit()
        })
        this.descriptionObserver.observe(input)
        input.addEventListener('input',fit)
      }
      input.oninput=()=>{
        const draft=this.pending.get(key)
        this.pending.set(key,{base:draft?.remote??draft?.base??input.defaultValue,text:input.value})
        this.show('Saving…')
        globalThis.clearTimeout(this.timer)
        this.timer=setTimeout(()=>this.flush(),500)
      }
      input.onchange=()=>this.flush()
    }
  }

  show(message){
    this.message=message
    if(this.status)this.status.textContent=message==='Saved'?'':message
  }

  flush(){
    globalThis.clearTimeout(this.timer)
    if(!this.pending.size)return this.queue
    this.queue=this.queue.then(()=>this.save()).catch(error=>this.show(error.message))
    return this.queue
  }

  async save(){
    if(!this.pending.size)return
    const doc=this.sheet.document
    if(!this.sheet.isEditable || !doc.isOwner)throw new Error('Read-only · changes were not saved.')
    const stored=doc.type==='environment'?{}:JSON.parse(doc.system.portable),identity=stored.sheet??stored.entry
    const changes={},accepted=[]
    let warning=''
    for(const [key,draft] of this.pending){
      const current=key==='name'?doc.name:identity.description
      const value=key==='name'?draft.text.trim():draft.text
      if(key==='name' && !value){warning='Enter a name.';continue}
      if(current!==value && current!==draft.base){
        // Require a new edit to retry against the remote value.
        draft.conflict=true
        draft.remote=current
      }
      if(draft.conflict && current!==value){
        warning=(key==='name'?'Name':'Description')+' changed elsewhere. Edit to retry.'
        continue
      }
      if(current!==value){
        if(key==='name')changes.name=value
        else {identity.description=value;changes['system.portable']=JSON.stringify(stored)}
      }
      accepted.push({key,draft,value})
    }
    if(Object.keys(changes).length){
      if(stored.character){
        stored.character.updatedAt=new Date().toISOString()
        changes['system.portable']=JSON.stringify(stored)
      }
      await doc.update(changes)
    }
    for(const {key,draft,value} of accepted){
      const latest=this.pending.get(key)
      const input=this.root?.querySelector('[data-identity-field="'+key+'"]')
      if(input?.defaultValue===draft.base)input.defaultValue=value
      if(latest===draft)this.pending.delete(key)
      else if(latest)latest.base=value
    }
    this.show(warning || (this.pending.size?'Saving…':'Saved'))
  }

  async finish(){
    await this.flush()
    this.descriptionObserver?.disconnect()
    if(this.pending.size)globalThis.ui.notifications.warn(this.message)
    else this.show('')
  }
}
