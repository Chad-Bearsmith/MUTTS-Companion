// Run with node --test apps/foundry/tests/browser/build-focus.mjs.
import { test } from 'node:test'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

test('typing BP retains digit order and focus across sheet replacements',async () => {
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  try {
    const page=await browser.newPage()
    await page.route('http://sheet.test/',route=>route.fulfill({
      contentType:'text/html',body:'<main></main><template><div class="mutts-desk"><section class="mutts-pane"><label>BP<input type="number" data-build-path="sheet.health.buildPoints"></label></section></div></template>'
    }))
    for (const module of ['sheet-state.js','wealth-input.js']) {
      await page.route('http://sheet.test/'+module,route=>route.fulfill({
        contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+module,import.meta.url))
      }))
    }
    await page.goto('http://sheet.test/')
    await page.evaluate(async()=>{
      const {replaceSheet}=await import('/sheet-state.js')
      const content=globalThis.document.querySelector('main')
      const render=value=>{
        const root=globalThis.document.querySelector('template').content.cloneNode(true).firstElementChild
        root.querySelector('input').value=value
        replaceSheet(content,root,0)
      }
      render('')
      content.addEventListener('input',e=>render(e.target.value))
    })
    const bp=page.getByRole('spinbutton',{name:'BP'})
    await bp.pressSequentially('123')
    assert.equal(await bp.inputValue(),'123')
    assert.equal(await bp.evaluate(el=>el===globalThis.document.activeElement),true)
  } finally {await browser.close()}
})
