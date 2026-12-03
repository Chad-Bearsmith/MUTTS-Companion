import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import {test} from 'node:test'
import {URL} from 'node:url'
import {chromium} from 'playwright'

test('Only resolved rows collapse and reopened receipts survive a chat rerender',async t=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('http://cards.test/**',async route=>{
    const path=new URL(route.request().url()).pathname
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'})
    const body=await readFile(new URL('../../src'+path,import.meta.url),'utf8')
    return route.fulfill({contentType:'text/javascript',body})
  })
  await page.goto('http://cards.test/')
  const states=await page.evaluate(async()=>{
    const {cardRow}=await import('/card-row.js')
    const first=cardRow('receipt','Damage'),second=cardRow('pending','Recovery',false)
    globalThis.document.body.append(first.node,second.node)
    first.update(false)
    const opened=[first.node.open,second.node.open]
    first.update(true)
    const settled=[first.node.open,second.node.open]
    first.node.querySelector('summary').click()
    const replaced=cardRow('receipt','Damage')
    first.node.replaceWith(replaced.node)
    replaced.update(true)
    const manual=cardRow('manual','Resolve Another Effect',undefined,'',false)
    manual.update(false)
    const manualClosed=!manual.node.open
    manual.node.querySelector('summary').click()
    const remounted=cardRow('manual','Resolve Another Effect',undefined,'',false)
    remounted.update(false)
    return {opened,settled,reopened:replaced.node.open,manualClosed,manualReopened:remounted.node.open}
  })
  assert.deepEqual(states,{opened:[true,true],settled:[false,true],reopened:true,manualClosed:true,manualReopened:true})
})
