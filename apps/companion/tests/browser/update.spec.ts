import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
}

test('Update refreshes the requesting tab offline and protects Build drafts on the Pages subpath', async ({ page, context }) => {
  const output = resolve('dist')
  const files = new Map<string, Buffer>()
  for (const directory of ['', 'assets']) {
    for (const file of await readdir(join(output, directory), { withFileTypes: true })) {
      if (file.isFile()) files.set(join(directory, file.name), await readFile(join(output, directory, file.name)))
    }
  }
  const base = '/MUTTS-Companion/'
  const originalHtml = files.get('index.html')?.toString() ?? ''
  const originalWorker = files.get('sw.js')?.toString() ?? ''
  const updatedRevision = 'a'.repeat(64)
  const versionMatch = (await readFile('../../README.md', 'utf8')).match(/\[v\.(\d+)\]/)
  if (!versionMatch) throw new Error('Expected a release version in README.md.')
  const currentLabel = `Latest Version: ${versionMatch[0]}`
  const updatedLabel = `Latest Version: [v.${Number(versionMatch[1]) + 1}]`
  let updated = false

  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    const file = pathname === base ? 'index.html' : pathname.slice(base.length)
    const body = pathname.startsWith(base) ? files.get(file) : undefined
    if (!body) {
      response.writeHead(404).end()
      return
    }
    response.setHeader('Content-Type', contentTypes[extname(file)] ?? 'application/octet-stream')
    response.setHeader('Cache-Control', 'no-store')
    if (updated && file === 'index.html') {
      response.end(originalHtml.replace('<title>MUTTS Companion</title>', '<title>MUTTS test update</title>'))
    } else if (updated && file === 'sw.js') {
      response.end(originalWorker.replace(/[a-f0-9]{64}/, updatedRevision))
    } else if (updated && file.endsWith('.js')) {
      response.end(body.toString().replace(currentLabel, updatedLabel))
    } else {
      response.end(body)
    }
  })

  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Preview address is unavailable.')
    await page.goto(`http://127.0.0.1:${address.port}${base}`)
    const status = page.locator('.offline-status').getByRole('status')
    await expect(status).toHaveText(currentLabel)
    await page.getByRole('textbox', { name: 'Character Name' }).fill('Ilex')
    await page.getByRole('button', { name: 'Create Character' }).click()
    await page.getByRole('button', { name: 'Save Sheet' }).click()
    await page.getByRole('button', { name: 'Increase Damage Value' }).click()
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    const savedUrl = page.url()
    const editor = await context.newPage()
    await editor.goto(savedUrl)
    await editor.getByRole('link', { name: 'Build', exact: true }).click()
    await editor.getByRole('textbox', { name: 'Character Name', exact: true }).fill('Ilex draft')

    const oldWorker = context.serviceWorkers()[0]
    updated = true
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update().then(() => {}))
    await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeVisible()
    await expect(status).toBeEmpty()
    await expect(page).toHaveTitle('MUTTS Companion')
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')

    const waitingWorker = context.serviceWorkers().find((worker) => worker !== oldWorker)
    if (!waitingWorker) throw new Error('The updated worker was not installed.')
    const editorUpdate = editor.getByRole('button', { name: 'Update', exact: true })
    await editorUpdate.click()
    await expect(editor.getByRole('status').filter({ hasText: 'Save or discard your Build or Organize changes before updating.' })).toBeVisible()
    await expect(editor).toHaveTitle('MUTTS Companion')

    await context.setOffline(true)
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(page).toHaveTitle('MUTTS test update')
    await expect(status).toHaveText(updatedLabel)
    await expect(page).toHaveURL(savedUrl)
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    await expect(editor).toHaveTitle('MUTTS Companion')
    await expect(editor.getByRole('textbox', { name: 'Character Name', exact: true })).toHaveValue('Ilex draft')
    await expect.poll(() => waitingWorker.evaluate(async (revision) => {
      const cachesForApp = (await caches.keys()).filter((name) => name.startsWith('mutts-shell:'))
      return cachesForApp.length === 1 && cachesForApp[0].endsWith(revision)
    }, updatedRevision)).toBe(true)

    await editor.getByRole('button', { name: 'Save Sheet' }).click()
    await expect(editor.getByRole('heading', { name: 'Ilex draft', exact: true })).toBeVisible()
    await editorUpdate.click()
    await expect(editor).toHaveTitle('MUTTS test update')
    await expect(editor.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    const reopened = await context.newPage()
    expect((await reopened.goto(savedUrl))?.fromServiceWorker()).toBe(true)
    await expect(reopened).toHaveTitle('MUTTS test update')
    await expect(reopened.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
  } finally {
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose())
      server.closeAllConnections()
    })
  }
})
