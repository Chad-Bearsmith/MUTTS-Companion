import { expect, test, type Page } from '@playwright/test'

const install = (page: Page) => page.getByRole('button', { name: 'Install App' })

test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/140 Mobile Safari/537.36' })

test('desktop leaves native installation alone at every width, including touch laptops', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperties(navigator, {
    userAgent: { value: new URLSearchParams(location.search).get('desktop') },
    maxTouchPoints: { value: 5 },
    install: { value: async () => {} },
    getInstalledRelatedApps: { value: async () => {
      document.documentElement.dataset.installLookup = 'true'
      return []
    } },
  }))
  for (const agent of ['Windows NT 10.0 Chrome/140', 'Windows NT 10.0 Edg/140', 'Windows NT 10.0 Firefox/150', 'Macintosh Version/17.4 Safari/605.1.15']) {
    await page.goto('/?desktop=' + encodeURIComponent(agent))
    await expect(page.locator('.header-inner')).toBeVisible()
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 })
      expect(await offer(page)).toBe(false)
      await expect(install(page)).toHaveCount(0)
      await expect(page.locator('.install-control')).toHaveCount(0)
      expect(await page.locator('html').getAttribute('data-install-lookup')).toBeNull()
    }
  }
})

// Exercise the manual fallback consistently even when Chrome supports Web Install.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!location.search.startsWith('?desktop=') && location.search !== '?direct') Object.defineProperty(navigator, 'install', { value: undefined })
  })
})

test('Android Chrome can request installation without an offer or the browser menu', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'install', {
      async value() {
        document.documentElement.dataset.directInstall = String(navigator.userActivation.isActive)
      },
    })
  })
  await page.goto('/?direct')
  await expect(install(page)).toBeVisible()
  expect(await page.locator('html').getAttribute('data-direct-install')).toBeNull()
  await install(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-direct-install', 'true')
  await expect(install(page)).toHaveCount(0)
})

test('canceling Web Install keeps the guide available without a second prompt', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'install', {
      async value() { throw new DOMException('Canceled', 'AbortError') },
    })
  })
  await page.goto('/?direct')
  await install(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('Add to Home screen')
})

// Browser prompts are one-shot and are normally unavailable in private test contexts.
function offer(page: Page, outcome: 'accepted' | 'dismissed' | 'error' = 'dismissed') {
  return page.evaluate(outcome => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      async prompt() {
        const root = document.documentElement
        root.dataset.promptCalls = String(Number(root.dataset.promptCalls ?? 0) + 1)
        if (outcome === 'error') throw new Error('Install unavailable')
        return { outcome }
      },
    })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }, outcome)
}

test('only a user action invokes an available install prompt, once per offer', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('combobox', { name: 'Color theme' })).toBeVisible()
  await install(page).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Add to Home screen')
  await page.keyboard.press('Escape')
  expect(await offer(page)).toBe(true)
  await expect(install(page)).toBeVisible()
  expect(await page.locator('html').getAttribute('data-prompt-calls')).toBeNull()
  await install(page).press('Enter')
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await expect(dialog).toHaveCount(0)
  await install(page).click()
  await expect(dialog).toContainText('Add to Home screen')
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await page.keyboard.press('Escape')

  await offer(page, 'error')
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('installation prompt couldn’t open')
  await expect(dialog).toContainText('Add to Home screen')
  await page.getByRole('button', { name: 'Continue in Browser' }).click()
  await offer(page, 'accepted')
  await install(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '3')
  await expect(install(page)).toHaveCount(0)
})

test('installation closes an open guide and hides the button', async ({ page }) => {
  await page.goto('/')
  await install(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(install(page)).toHaveCount(0)
})

test('manual instructions follow the browser, including Android variants', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: new URLSearchParams(location.search).get('ua') })
  })
  for (const [agent, step] of [
    ['Android Chrome/140 Mobile Safari/537.36', 'Chrome menu'],
    ['Android Chrome/140 Mobile EdgA/140', 'Add to phone'],
    ['Android SamsungBrowser/28 Chrome/140', 'Add page to'],
    ['Android Firefox/140', 'Firefox menu'],
  ]) {
    await page.goto('/?ua=' + encodeURIComponent(agent))
    await install(page).click()
    await expect(page.getByRole('dialog')).toContainText(step)
  }
})

test('an unrecognized browser needs a genuine offer to display the control', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Android; wv) Chrome/140' }))
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  await expect(install(page)).toHaveCount(0)
  expect(await offer(page)).toBe(true)
  await install(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await expect(install(page)).toHaveCount(0)
})

test('phones and tablets keep a single row with a 44px icon button', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  const button = install(page)
  const theme = page.getByRole('combobox', { name: 'Color theme' })
  for (const width of [1280, 1142, 545, 544, 390, 368, 360, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(button).toBeVisible()
    await expect(button.locator('svg')).toBeVisible()
    await expect(button).toHaveText('')
    const bounds = (await button.boundingBox())!
    expect(bounds.height).toBeGreaterThanOrEqual(44)
    expect(bounds.width).toBe(44)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
    expect((await page.locator('.header-inner').boundingBox())!.height).toBeLessThan(51)
    expect((await theme.boundingBox())!.x + (await theme.boundingBox())!.width).toBeLessThan(bounds.x)
  }
  await theme.selectOption('dark')
  await expect(theme).toHaveValue('dark')
})

test('iPhone offers Home Screen instructions and a library reminder, even offline', async ({ page, context }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone) Mobile Safari' }))
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await context.setOffline(true)
  await page.reload()
  await install(page).click()
  const dialog = page.getByRole('dialog', { name: 'Install MUTTS Companion' })
  await expect(dialog).toContainText('Add to Home Screen')
  await expect(dialog).toContainText('Export your library first')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(install(page)).toBeFocused()
})

test('iPad desktop mode offers instructions only outside the installed app', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperties(navigator, {
      userAgent: { value: 'Macintosh Version/17.4 Safari/605.1.15' },
      platform: { value: 'MacIntel' }, maxTouchPoints: { value: 5 },
      standalone: { value: location.search === '?installed' },
    })
  })
  await page.goto('/')
  await expect(install(page)).toBeVisible()
  await page.goto('/?installed')
  await expect(page.locator('.header-inner')).toBeVisible()
  await expect(install(page)).toHaveCount(0)
})

test('standalone display mode suppresses the install button on launch', async ({ page }) => {
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window)
    window.matchMedia = query => media(query === '(display-mode: standalone)' ? 'all' : query)
  })
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  expect(await offer(page)).toBe(false)
  await expect(install(page)).toHaveCount(0)
})

test('the published manifest relates Companion to its existing installed ID and Pages scope', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  const url = new URL('https://chad-bearsmith.github.io/MUTTS-Companion/manifest.webmanifest')
  const start = new URL(manifest.start_url, url)
  expect(start.href).toBe(new URL('./', url).href)
  expect(new URL(manifest.scope, url).href).toBe(start.href)
  expect(manifest.id).toBe('./')
  const [related] = manifest.related_applications
  expect(related.platform).toBe('webapp')
  expect(new URL(related.url, url).href).toBe(url.href)
  expect(related.id).toBe(new URL(manifest.id, start.origin).href)
})

test('a regular tab detects Companion and checks again after installation or removal elsewhere', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'getInstalledRelatedApps', {
      async value() {
        const mode = sessionStorage.getItem('testInstallation')
        const manifest = new URL('./manifest.webmanifest', location.href).href
        if (mode === 'unrelated') return [
          { platform: 'webapp', url: manifest + '.other' },
          { platform: 'webapp', url: manifest, id: location.origin + '/another-app/' },
          { platform: 'play', url: manifest },
        ]
        if (mode === 'by-id') return [{ platform: 'webapp', id: location.origin + '/' }]
        return [{ platform: 'webapp', url: manifest }]
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  await expect(install(page)).toHaveCount(0)
  const recheck = (mode: string) => page.evaluate(mode => {
    sessionStorage.setItem('testInstallation', mode)
    document.dispatchEvent(new Event('visibilitychange'))
  }, mode)
  await recheck('unrelated')
  await install(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await recheck('by-id')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(install(page)).toHaveCount(0)
  await recheck('unrelated')
  await expect(install(page)).toBeVisible()
})

test('a blocked installation lookup keeps the manual guide available', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'getInstalledRelatedApps', {
    async value() { throw new Error('Blocked') },
  }))
  await page.goto('/')
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('Add to Home screen')
})

function delayInstallationCheck(page: Page) {
  return page.addInitScript(() => Object.defineProperty(navigator, 'getInstalledRelatedApps', {
    value: () => new Promise(resolve => {
      window.addEventListener('testInstalled', () => resolve([{ platform: 'webapp', id: location.origin + '/' }]))
    }),
  }))
}

test('a stalled lookup allows the mobile guide until installation is confirmed', async ({ page }) => {
  await page.setViewportSize({ width: 1142, height: 573 })
  await delayInstallationCheck(page)
  await page.goto('/')
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('Add to Home screen')
  await page.evaluate(() => window.dispatchEvent(new Event('testInstalled')))
  await expect(install(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('a stalled installation lookup does not block a mobile install offer', async ({ page }) => {
  await delayInstallationCheck(page)
  await page.goto('/')
  await expect(page.locator('.header-inner')).toBeVisible()
  expect(await offer(page)).toBe(true)
  await install(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await page.evaluate(() => window.dispatchEvent(new Event('testInstalled')))
  await expect(install(page)).toHaveCount(0)
})

test('Chrome offers before and after local confirmation cannot override an installed copy', async ({ page }) => {
  await delayInstallationCheck(page)
  await page.goto('/')
  await expect(install(page)).toBeVisible()
  expect(await offer(page)).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('testInstalled')))
  await expect(install(page)).toHaveCount(0)
  expect(await offer(page)).toBe(true)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await expect(install(page)).toHaveCount(0)
})

test('an interrupted Web Install leaves the native offer for an explicit second click', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'install', {
    async value() { throw new DOMException('No prompt', 'AbortError') },
  }))
  await page.goto('/?direct')
  await expect(install(page)).toBeVisible()
  expect(await offer(page, 'accepted')).toBe(true)
  await install(page).click()
  await expect(page.locator('.install-status')).toContainText('try another method')
  expect(await page.locator('html').getAttribute('data-prompt-calls')).toBeNull()
  await install(page).click()
  await expect(page.locator('html')).toHaveAttribute('data-prompt-calls', '1')
  await expect(install(page)).toHaveCount(0)
})

test('a pending install gives feedback and help without launching a second request', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'install', {
    value: () => new Promise<void>(resolve => {
      window.addEventListener('testComplete', () => resolve())
    }),
  }))
  await page.goto('/?direct')
  await expect(install(page)).toBeVisible()
  await offer(page)
  await install(page).click()
  await expect(page.locator('.install-status')).toContainText('Waiting for your browser')
  await install(page).click()
  await expect(page.getByRole('dialog')).toContainText('hasn’t answered')
  expect(await page.locator('html').getAttribute('data-prompt-calls')).toBeNull()
  await page.evaluate(() => window.dispatchEvent(new Event('testComplete')))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(install(page)).toHaveCount(0)
})

test('an unresponsive app database gets one lookup, safe browser access and a usable library backup', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'getInstalledRelatedApps', {
    value() {
      const root = document.documentElement
      root.dataset.checks = String(Number(root.dataset.checks ?? 0) + 1)
      return new Promise(() => {})
    },
  }))
  await page.goto('/')
  await page.getByLabel('Character Name').fill('Sky')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.locator('.identity-rename')).toHaveText('Sky')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await offer(page, 'accepted')
  await page.waitForTimeout(3300)
  await expect(page.locator('html')).toHaveAttribute('data-checks', '1')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await install(page).click()
  const help = page.getByRole('dialog', { name: 'Installation Help' })
  await expect(help).toContainText('hasn’t answered the installation check')
  await expect(help).toContainText('Bookmark this page')
  const download = page.waitForEvent('download')
  await help.getByRole('button', { name: 'Export Library' }).click()
  await page.getByRole('dialog',{name:'Export Library'}).getByRole('button',{name:'Export Library'}).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('Sky.json')
  const { readFile } = await import('node:fs/promises')
  expect(JSON.parse(await readFile(await file.path(), 'utf8')).characters[0].name).toBe('Sky')
  await help.getByRole('button', { name: 'Continue in Browser' }).click()
  await expect(page.locator('.identity-rename')).toHaveText('Sky')
  expect(await page.locator('html').getAttribute('data-prompt-calls')).toBeNull()
  await install(page).click()
  await help.getByRole('button', { name: 'Try Installing' }).click()
  await expect(install(page)).toHaveCount(0)
})

test('an early aborted install plus a stalled lookup opens help without repeated clicks', async ({ page }) => {
  await delayInstallationCheck(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'install', {
    async value() { throw new DOMException('Aborted', 'AbortError') },
  }))
  await page.goto('/?direct')
  await install(page).click()
  const help = page.getByRole('dialog', { name: 'Installation Help' })
  await expect(help).toBeVisible()
  await expect(help.getByRole('button', { name: 'Export Library' })).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('testInstalled')))
  await expect(help).toHaveCount(0)
  await expect(install(page)).toHaveCount(0)
})

test('continuing in the browser keeps help closed when a pending attempt fails later', async ({ page }) => {
  await delayInstallationCheck(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'install', {
    value: () => new Promise((_, reject) => {
      window.addEventListener('testFail', () => reject(new Error('Install unavailable')))
    }),
  }))
  await page.goto('/?direct')
  await install(page).click()
  await expect(page.locator('.install-status')).toContainText('Waiting for your browser')
  await install(page).click()
  await page.getByRole('button', { name: 'Continue in Browser' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('testFail')))
  await expect(page.locator('.install-status')).toContainText('Installation didn’t finish')
  await page.waitForTimeout(3500)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
