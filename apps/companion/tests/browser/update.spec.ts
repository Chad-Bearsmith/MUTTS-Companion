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
  test.slow()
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
  const currentLabel = `Ready offline · ${versionMatch[0]}`
  const updatedLabel = `Ready offline · [v.${Number(versionMatch[1]) + 1}]`
  const oldBuild = [...files.keys()].find(file => file.startsWith('assets/BuildSheet-'))
  if (!oldBuild) throw new Error('Expected a lazy Build editor chunk.')
  const newBuild = 'assets/BuildSheet-updated.js'
  let updated = false

  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
    const file = pathname === base ? 'index.html' : pathname.slice(base.length)
    const body = pathname.startsWith(base) && !(updated && file === oldBuild) ? files.get(updated && file === newBuild ? oldBuild : file) : undefined
    if (!body) {
      response.writeHead(404).end()
      return
    }
    response.setHeader('Content-Type', contentTypes[extname(file)] ?? 'application/octet-stream')
    response.setHeader('Cache-Control', 'no-store')
    if (updated && file === 'index.html') {
      response.end(originalHtml.replace('<html ', '<html data-test-shell="updated" '))
    } else if (updated && file === 'sw.js') {
      response.end(originalWorker.replace(/[a-f0-9]{64}/, updatedRevision).replaceAll(oldBuild, newBuild))
    } else if (updated && file.endsWith('.js')) {
      response.end(body.toString().replace(currentLabel, updatedLabel).replaceAll(oldBuild.slice(7), newBuild.slice(7)))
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
    await page.getByRole('link', { name: 'Combat', exact: true }).click()
    await page.getByRole('button', { name: 'Increase Damage Value' }).click()
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    const savedUrl = page.url()
    const oldPlayTab = await context.newPage()
    await oldPlayTab.goto(savedUrl)
    await expect(oldPlayTab.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    const editor = await context.newPage()
    await editor.goto(savedUrl)
    await editor.getByRole('link', { name: 'Build', exact: true }).click()
    const healthPoints = editor.getByRole('group', { name: 'Health', exact: true }).getByRole('spinbutton', { name: 'Build Points', exact: true })
    await healthPoints.fill('18')

    const oldWorker = context.serviceWorkers()[0]
    updated = true
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update().then(() => {}))
    await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeVisible()
    await expect(status).toHaveText('Update available')
    await expect(page.locator('html')).not.toHaveAttribute('data-test-shell', 'updated')
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')

    const waitingWorker = context.serviceWorkers().find((worker) => worker !== oldWorker)
    if (!waitingWorker) throw new Error('The updated worker was not installed.')
    const editorUpdate = editor.getByRole('button', { name: 'Update', exact: true })
    await editorUpdate.click()
    await expect(editor.getByRole('status').filter({ hasText: 'Save or discard your draft before updating.' })).toBeVisible()
    await expect(editor.locator('html')).not.toHaveAttribute('data-test-shell', 'updated')

    await context.setOffline(true)
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-test-shell', 'updated')
    await expect(status).toHaveText(updatedLabel)
    await expect(page).toHaveURL(savedUrl)
    await expect(page.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    await expect(editor.locator('html')).not.toHaveAttribute('data-test-shell', 'updated')
    await expect(healthPoints).toHaveValue('18')
    const oldChunk = oldPlayTab.waitForResponse(response => response.url().endsWith(oldBuild))
    await oldPlayTab.getByRole('link', { name: 'Build', exact: true }).click()
    expect((await oldChunk).fromServiceWorker()).toBe(true)
    await expect(oldPlayTab.getByRole('button', { name: 'Save Sheet', exact: true })).toBeDisabled()
    await oldPlayTab.close()

    await editor.getByRole('button', { name: 'Save Sheet' }).click()
    await expect(editor.getByRole('heading', { name: 'Ilex', exact: true })).toBeVisible()
    await editorUpdate.click()
    await expect(editor.locator('html')).toHaveAttribute('data-test-shell', 'updated')
    await expect(healthPoints).toHaveValue('18')
    await editor.getByRole('link', { name: 'Combat', exact: true }).click()
    await expect(editor.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    const reopened = await context.newPage()
    expect((await reopened.goto(savedUrl))?.fromServiceWorker()).toBe(true)
    await expect(reopened.locator('html')).toHaveAttribute('data-test-shell', 'updated')
    await expect(reopened.getByLabel('Damage Value', { exact: true })).toHaveValue('1')
    await expect.poll(() => waitingWorker.evaluate(async (revision) => {
      const cachesForApp = (await caches.keys()).filter((name) => name.startsWith('mutts-shell:'))
      return cachesForApp.length === 1 && cachesForApp[0].endsWith(revision)
    }, updatedRevision)).toBe(true)

  } finally {
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose())
      server.closeAllConnections()
    })
  }
})
