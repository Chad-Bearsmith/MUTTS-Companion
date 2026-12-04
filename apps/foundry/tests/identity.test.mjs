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
  const status={closest:()=>null}
  const inputs=['name','description'].map(key=>({dataset:{identityField:key}}))
  editor.bind({querySelector:()=>status,querySelectorAll:()=>inputs})
  function edit(index,text){const input=inputs[index];input.value=text;input.oninput()}
  return {doc,editor,edit}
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
