import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const local = rel => new URL(rel, import.meta.url);
const json = rel => JSON.parse(readFileSync(local(rel), 'utf8'));
const release = json('../../packages/data/releases/srd.json');
const { chapters, tags, conditions } = release;
const published = { chapters, tags, conditions };

async function appearance(article) {
  return article.evaluate(node => {
    const style = el => {
      const css = getComputedStyle(el);
      return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight, css.color,
        css.backgroundColor, css.padding, css.margin, el.getBoundingClientRect().width];
    };
    return {
      text: node.innerText,
      links: [...node.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href')]),
      styles: [node, ...node.querySelectorAll('h1,h2,h3,p,li')].map(style),
    };
  });
}

test('private preview renders the Companion chapter and resolves unpublished text and references', async () => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH });
  try {
    for (const [width, theme] of [[360, 'light'], [1868, 'dark']]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: theme, serviceWorkers: 'block' });
      ctx.setDefaultTimeout(15000);
      const draft = structuredClone(published);
      const definition = json('../../packages/data/tags/effect.json').find(tag => tag.id === 'effect.recover');
      draft.tags[definition.id] = { file: 'tags/effect.json', definition: { ...definition, ruleText: 'Private recovery definition.' } };
      const id = 'condition.boon.regenerate';
      const condition = json('../../packages/data/conditions/reference.json').conditions.find(c => c.id === id);
      draft.conditions[id] = { ...condition, ruleText: 'Private condition definition.' };
      await ctx.route('https://editor.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const files = { '/': ['editor.html','text/html'], '/author.js': ['author.js.txt','text/javascript'],
          '/icons/author-192.png': ['icons/author-192.png','image/png'],
          '/preview': ['reader.html','text/html'], '/preview.js': ['generated/reader.js.txt','text/javascript'], '/preview.css': ['generated/reader.css.txt','text/css'] };
        if (files[path]) {
          const [file, contentType] = files[path];
          return route.fulfill({ body: readFileSync(local(file)), contentType });
        }
        if (path === '/api/catalog') return route.fulfill({ json: { tags: {}, conditions: {} } });
        assert.equal(path, '/api/book');
        if (route.request().method() === 'PUT') return route.fulfill({ json: { revision: 2 } });
        return route.fulfill({ json: { draft, revision: 1, sha: 'fixture', published: { ...release, sha: 'fixture', draft: published } } });
      });
      await ctx.route('https://companion.test/**', route => {
        const path = new URL(route.request().url()).pathname.slice(1) || 'index.html';
        return route.fulfill({ path: local('../../apps/companion/dist/' + path).pathname });
      });
      const editor = await ctx.newPage(), companion = await ctx.newPage();
      await editor.goto('https://editor.test/');
      await editor.locator('#bodyText').waitFor();
      if (width === 360) await editor.locator('#outlineToggle').click();
      await editor.locator('#find').fill('Damage & Defeat');
      await editor.locator('#entries .entry').click();
      await editor.locator('[data-mode="preview"]').click();
      const frame = editor.frameLocator('#readerFrame');
      await companion.goto('https://companion.test/#/srd/damage-defeat');
      const actual = frame.locator('.srd-prose'), expected = companion.locator('.srd-prose');
      await actual.waitFor(); await expected.waitFor();
      assert.deepEqual(await appearance(actual), await appearance(expected));
      const reader = await frame.locator('.srd-preview').boundingBox();
      const bounds = selector => editor.locator(selector).boundingBox();
      const [brand, appearanceControl, edit, status] = await Promise.all([
        bounds('.editor-brand'), bounds('.appearance'), bounds('[data-mode="edit"]'), bounds('#state'),
      ]);
      assert.equal(await editor.locator('.editor-brand img').evaluate(icon => icon.naturalWidth), 192);
      assert.equal(brand.x, edit.x);
      assert.equal(await editor.evaluate(() => document.documentElement.scrollWidth), width);
      if (width > reader.width) {
        assert.equal(brand.x, reader.x);
        assert.equal(appearanceControl.x + appearanceControl.width, reader.x + reader.width);
        assert.equal(status.x + status.width, reader.x + reader.width);
      } else {
        assert.ok(status.y >= edit.y && status.y + status.height <= edit.y + edit.height);
      }
      assert.equal(await editor.locator('h1:visible').count(), 0);
      assert.equal(await companion.title(), 'MUTTS Companion');
      await actual.getByRole('link', { name: '[Recover]', exact: true }).first().click();
      await frame.getByText('Private recovery definition.', { exact: true }).waitFor();
      await frame.getByRole('link', { name: 'Return to SRD' }).click();
      await editor.locator('[data-mode="edit"]').click();
      const field = editor.locator('#bodyText');
      await field.fill((await field.inputValue()) + '\n\nUnpublished proof text.');
      await editor.locator('[data-mode="preview"]').click();
      await actual.getByText('Unpublished proof text.', { exact: true }).waitFor();
      await frame.getByRole('button', { name: 'Search Rules' }).click();
      await frame.getByRole('searchbox').fill('Banes & Boons');
      await frame.locator('a.srd-hit[href^="#/srd/banes-boons/"]').first().click();
      await actual.getByRole('link', { name: 'Boons', exact: true }).click();
      await frame.getByRole('searchbox').fill('Regenerate');
      await frame.locator('[id="reference-condition.boon.regenerate"] summary').click();
      await frame.getByText('Private condition definition.', { exact: true }).waitFor();
      await ctx.close();
    }
  } finally { await browser.close(); }
});
