import test from 'node:test'
import assert from 'node:assert/strict'
import {IdentityEditor} from '../src/identity.js'

function setup(){
  const doc={name:'Mara',isOwner:true,system:{portable:JSON.stringify({sheet:{description:'First'},character:{},play:{wealth:5}})},
    async update(change){
      if(change.name)this.name=change.name
      if(change['system.portable'])this.system.portable=change['system.portable']
    }}
  const editor=new IdentityEditor({document:doc,isEditable:true})
  const status={},rename={}
  const inputs=['name','description'].map(key=>({dataset:{identityField:key}}))
  inputs[0].isConnected=true
  inputs[0].focus=inputs[0].select=()=>{}
  inputs[0].blur=()=>inputs[0].onblur()
  editor.bind({querySelector:key=>key==='[data-rename]'?rename:status,querySelectorAll:()=>inputs})
  function edit(index,text){
    const input=inputs[index]
    if(!index)rename.onclick()
    input.value=text
    input.oninput()
    if(!index)input.blur()
  }
  return {doc,editor,edit,rename,name:inputs[0]}
}

test('Identity autosave rebases typing during a pending document write and keeps unrelated play data',async()=>{
  const {editor,doc,edit}=setup()
  const write=doc.update.bind(doc)
  let release,started
  const writing=new Promise(resolve=>{started=resolve})
  doc.update=async changes=>{started();await new Promise(resolve=>{release=resolve});await write(changes)}
  edit(0,'Mara V')
  const first=editor.flush()
  await writing
  edit(0,'Mara Vale')
  edit(1,'Crossing guide')
  doc.update=write
  release()
  await first
  await editor.finish()
  assert.equal(doc.name,'Mara Vale')
  const stored=JSON.parse(doc.system.portable)
  assert.equal(stored.sheet.description,'Crossing guide')
  assert.equal(stored.play.wealth,5)
})

test('Identity autosave preserves a concurrent change until the user revises their draft',async()=>{
  const {editor,doc,edit}=setup()
  edit(0,'First edit')
  doc.name='Remote edit'
  await editor.flush()
  assert.equal(doc.name,'Remote edit')
  assert.match(editor.message,/changed elsewhere/)
  edit(0,'Reviewed name')
  await editor.flush()
  assert.equal(doc.name,'Reviewed name')
})

test('a pending header rename can be cancelled while Description autosaves',async()=>{
  const {editor,doc,edit,rename,name}=setup()
  rename.onclick()
  name.value='Draft'
  name.oninput()
  edit(1,'Saved description')
  await editor.flush()
  name.onkeydown({key:'Escape',preventDefault(){},stopPropagation(){}})
  await editor.finish()
  assert.equal(doc.name,'Mara')
  assert.equal(JSON.parse(doc.system.portable).sheet.description,'Saved description')
  assert.equal(name.hidden,true)
})
