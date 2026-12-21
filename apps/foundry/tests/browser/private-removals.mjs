import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright'

// SRD · Selections, Multiremoval, Automatic, Delay. Exercise the GM dialog and
// query boundary without requiring a licensed Foundry world for CI.
test('Private Remove declarations lock each effect and recipient before rolling', async (t) => {
  const entry = fileURLToPath(new URL('../../src/removal-request.js', import.meta.url))
  const [asset] = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, name: 'surface', formats: ['iife'] } },
  })
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('https://review.test/', (route) =>
    route.fulfill({ body: '<main></main>', contentType: 'text/html' }),
  )
  await page.goto('https://review.test/')
  await page.addScriptTag({ content: asset.output[0].code })
  await page.evaluate(() => {
    const user = { id: 'player', name: 'A Player', active: true, viewedScene: 's' }
    const gm = {
      id: 'gm',
      isGM: true,
      isActiveGM: true,
      query: (q, data) => globalThis.CONFIG.queries[q](data, { user }),
    }
    const roller = { uuid: 'Actor.hero', name: 'Hero', documentName: 'Actor', testUserPermission: () => true }
    const tokens = new Set(
      ['East', 'West'].map((name) => ({
        uuid: 'Scene.s.Token.' + name,
        name,
        getFlag: () => null,
        actor: { isOwner: true, uuid: 'Actor.' + name, testUserPermission: () => false },
      })),
    )
    globalThis.fromUuidSync = () => roller
    globalThis.game = {
      user: gm,
      users: { activeGM: gm },
      settings: { get: () => ({ colorScheme: { applications: 'dark' } }) },
      scenes: new Map([['s', { tokens }]]),
      messages: new Map(),
    }
    globalThis.CONFIG = { queries: {} }
    globalThis.ui = { notifications: { error: (text) => (globalThis.notice = text) } }
    const effects = ['Blind', 'Fatigue', 'Hidden'].map((name, i) => ({
      id: name,
      name,
      active: true,
      current: i + 5,
      kind: i === 2 ? 'Boon' : 'Bane',
      source: 'Private',
    }))
    globalThis.surface.registerRemovalRequests(() => ({ state: { effects } }))
    globalThis.change = () => {
      effects[0].current++
    }
    globalThis.start = (options) => {
      const dialog = globalThis.document.createElement('dialog')
      dialog.open = true
      const roll = {
        name: 'Cleanse',
        roller: roller.uuid,
        effects: [{ action: 'heal' }, { action: 'remove', removeKind: 'Bane' }],
        ...options,
      }
      globalThis.result = globalThis.surface.requestRemovals(
        '1234567890ABCDEF',
        roll,
        [...tokens].map((t) => t.uuid),
        dialog,
      )
    }
  })
  const confirm = page.getByRole('button', { name: 'Confirm Selections' })
  const check = (name) => page.getByRole('checkbox', { name, exact: true })
  const finish = async (counts) => {
    await confirm.click()
    const result = await page.evaluate(() => globalThis.result)
    assert.deepEqual(
      Object.values(result)
        .map((row) => row[1].length)
        .sort(),
      counts,
    )
    assert.doesNotMatch(JSON.stringify(result), /Blind|Fatigue|Hidden|Private|Actor|Token/)
    await confirm.waitFor({ state: 'detached' })
  }
  await page.evaluate(() => globalThis.start({}))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  assert.equal(await check('East · Blind').isChecked(), false)
  assert.equal(await check('West · Hidden').count(), 0)
  await finish([0, 1])
  await page.evaluate(() => globalThis.start({ multiremoval: true }))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  await check('West · Fatigue').check()
  await page.evaluate(() => globalThis.change())
  await confirm.click()
  await page.waitForFunction(() => globalThis.notice?.includes('Conditions changed'))
  await finish([1, 2])
  await page.evaluate(() => globalThis.start({ automatic: true }))
  await confirm.waitFor()
  assert.equal(await page.locator('input:checked:disabled').count(), 4)
  await finish([2, 2])
})
