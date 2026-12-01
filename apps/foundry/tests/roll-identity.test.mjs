import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshotIdentity,visibleIdentity} from '../src/roll-identity.js'

test('An Independent speaks under its own name and never borrows the parent portrait',()=>{
  const item={documentName:'Item',name:'Field Partner',constructor:{DEFAULT_ICON:'item.svg'},img:'item.svg',
    system:{portable:'{"entry":{}}'},actor:{name:'Mara',img:'mara.webp'}}
  assert.deepEqual(snapshotIdentity(item,'Mara'),{name:'Field Partner',portrait:null})
  item.img='partner.webp'
  const roll={identity:snapshotIdentity(item,'Mara')}
  item.name='Renamed'
  assert.deepEqual(visibleIdentity(roll,{}),{name:'Field Partner',portrait:'partner.webp'})
})

test('A token alias and native portrait are preserved, while embedded art is referenced once',()=>{
  const doc={documentName:'Actor',name:'Mara',img:'portrait.webp',getFlag:()=>true}
  assert.deepEqual(snapshotIdentity(doc,'Surveyor'),{name:'Surveyor',portrait:'portrait.webp'})
  const item={documentName:'Item',name:'Scout',system:{portable:'{"entry":{"entity":{"art":"data:image/png;base64,AA=="}}}'}}
  assert.deepEqual(snapshotIdentity(item),{name:'Scout',sheetPortrait:true})
  assert.equal(visibleIdentity({}, {alias:'Original speaker'}).name,'Original speaker')
})
