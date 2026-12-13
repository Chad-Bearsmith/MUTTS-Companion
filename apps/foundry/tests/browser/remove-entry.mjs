import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import {fileURLToPath,URL} from 'node:url'
import {build} from 'vite'
import {chromium} from 'playwright'
import {emptyIndependentBuild} from '@mutts/core/domain/sheet'
import {newItem,itemSource,readItem} from '../../src/exchange.ts'

test('Skill and Flaw removal confirms the exact entry and preserves siblings and their drafts',async t=>{
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/item-sheet.js',import.meta.url)),name:'sheetUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.evaluate(()=>{
    globalThis.foundry={applications:{sheets:{ItemSheetV2:class {async render(){}}}}}
    globalThis.game={user:{},settings:{get:()=>({colorScheme:{applications:'light'}})}}
  })
  await page.addScriptTag({content:assets[0].output[0].code})
  const root=readItem(newItem('skill','Familiar','Independent')).entry
  const skill=readItem(newItem('skill','Leap')).entry,flaw=readItem(newItem('flaw','Brittle')).entry
  root.entity={...emptyIndependentBuild(),skills:[skill],flaws:[flaw]}
  await page.evaluate(({source,root})=>{
    const sheet=globalThis.sheet=new globalThis.sheetUI.MuttsItemSheet()
    sheet.isEditable=true
    sheet.document={...source,canUserModify:()=>true,actor:{name:'Scout',items:[]},update:async data=>{sheet.document.system.portable=data['system.portable']},delete:async()=>{globalThis.deleted=true}}
    sheet.original=JSON.stringify(root)
    sheet.draft=globalThis.structuredClone(root)
    sheet.draft.entity.skills[0].description='Pending change'
    sheet.dirty=true
    globalThis.remove=id=>{globalThis.job=sheet.removeEntry(id).catch(e=>{globalThis.problem=e.message})}
  },{source:itemSource(root,0),root})
  const values=()=>page.evaluate(()=>JSON.parse(globalThis.sheet.document.system.portable).entry.entity)
  await page.evaluate(id=>globalThis.remove(id),flaw.id)
  await page.getByRole('button',{name:'Cancel',exact:true}).click()
  assert.equal((await values()).flaws.length,1)
  await page.evaluate(id=>globalThis.remove(id),flaw.id)
  await page.getByRole('button',{name:'Remove Flaw',exact:true}).click()
  await page.evaluate(()=>globalThis.job)
  assert.equal((await values()).flaws.length,0)
  assert.equal((await values()).skills[0].description,'')
  assert.equal(await page.evaluate(()=>globalThis.sheet.draft.entity.skills[0].description),'Pending change')
  await page.evaluate(id=>globalThis.remove(id),skill.id)
  await page.evaluate(()=>{globalThis.sheet.document.canUserModify=()=>false})
  await page.getByRole('button',{name:'Remove Skill',exact:true}).click()
  await page.evaluate(()=>globalThis.job)
  assert.match(await page.evaluate(()=>globalThis.problem),/permission/)
  assert.equal((await values()).skills.length,1)
  await page.evaluate(()=>{globalThis.sheet.document.canUserModify=()=>true;globalThis.remove()})
  assert.equal(await page.getByText(/also removes all of its subordinate/).count(),1)
  await page.getByRole('button',{name:'Remove Skill',exact:true}).click()
  await page.evaluate(()=>globalThis.job)
  assert.equal(await page.evaluate(()=>globalThis.deleted),true)
})
