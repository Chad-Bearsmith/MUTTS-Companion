import {Buffer} from 'node:buffer'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {newArtwork,updatedArtwork,zonePortraitUpdate} from '../src/import-art.js'

const image=bytes=>'data:image/png;base64,'+Buffer.from(bytes).toString('base64')
const old=image('old'),replacement=image('new'),local=image('local')
const source=art=>({system:{portable:JSON.stringify({sheet:{art}})}})
const defaults={img:'actor.svg',texture:{src:'token.svg'}}

async function existing(art){
  const created=await newArtwork(art)
  return {...source(art),img:created.img??defaults.img,prototypeToken:created.prototypeToken??defaults,
    getFlag:()=>created.flags?.mutts.importedPortrait,constructor:{getDefaultArtwork:()=>defaults}}
}

test('Imported native portrait and token use the original image; artless imports keep system defaults',async()=>{
  const result=await newArtwork(old)
  assert.equal(result.img,old)
  assert.equal(result.prototypeToken.texture.src,old)
  assert.deepEqual(await newArtwork(undefined),{})
})

test('Each native image follows its prior import independently and explicit wildcards are preserved',async()=>{
  const actor=await existing(old)
  actor.img=local
  let update=await updatedArtwork(actor,source(replacement),replacement)
  assert.equal(update.img,undefined)
  assert.equal(update['prototypeToken.texture.src'],replacement)
  actor.img=old
  actor.prototypeToken.randomImg=true
  update=await updatedArtwork(actor,source(replacement),replacement)
  assert.equal(update.img,replacement)
  assert.equal(update['prototypeToken.texture.src'],old)
})

test('Updates backfill legacy placeholders, remove managed images and retain locally uploaded portable art',async()=>{
  const legacy=await existing()
  assert.equal((await updatedArtwork(legacy,source(old),old)).img,old)
  const actor=await existing(old)
  let update=await updatedArtwork(actor,source(undefined),undefined)
  assert.equal(update.img,defaults.img)
  assert.equal(update['prototypeToken.texture.src'],defaults.texture.src)
  actor.system=source(local).system
  actor.img=local
  update=await updatedArtwork(actor,source(replacement),replacement)
  assert.equal(JSON.parse(update['system.portable']).sheet.art,local)
  assert.equal(update.img,undefined)
})

test('Environmental Zone art follows managed tokens and protects independent portrait and token edits',async t=>{
  globalThis.game={world:{id:'zone-test'}}
  t.after(()=>{delete globalThis.game})
  const actor=await existing(old)
  actor.type='environment'
  actor.system={art:old}
  const update=await updatedArtwork(actor,{},replacement)
  assert.equal(update.img,replacement)
  assert.equal(update['system.art'],replacement)
  assert.equal(update['prototypeToken.texture.src'],replacement)
  assert.deepEqual(await zonePortraitUpdate(actor,null,null),{
    'system.art':null,img:defaults.img,'prototypeToken.texture.src':defaults.texture.src
  })
  actor.img=local
  actor.system.art=local
  actor.prototypeToken.texture.src='custom/zone.png'
  const keep=await updatedArtwork(actor,{},replacement)
  assert.equal(keep.img,undefined)
  assert.equal(keep['system.art'],undefined)
  assert.equal(keep['prototypeToken.texture.src'],undefined)
  assert.equal((await zonePortraitUpdate(actor,replacement,replacement))['prototypeToken.texture.src'],'custom/zone.png')
})
