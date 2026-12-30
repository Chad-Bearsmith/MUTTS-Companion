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
      // Exercise catalog navigation in a draft regardless of the latest published heading layout.
      draft.chapters.find(chapter => chapter.id === 'banes-boons').body = '# Banes & Boons\n\n## Boons';
      const definition = json('../../packages/data/tags/effect.json').find(tag => tag.id === 'effect.recover');
      draft.tags[definition.id] = { file: 'tags/effect.json', definition: { ...definition, ruleText: 'Private recovery definition.' } };
      const id = 'condition.boon.regenerate';
      const condition = json('../../packages/data/conditions/reference.json').conditions.find(c => c.id === id);
      draft.conditions[id] = { ...condition, ruleText: 'Private condition definition.' };
      await ctx.route('https://editor.test/**', async route => {
        const path = new URL(route.request().url()).pathname;
        const files = { '/': ['editor.html','text/html'], '/author.js': ['generated/author.js.txt','text/javascript'],
          '/desktop-layout.css': ['generated/desktop-layout.css.txt','text/css'],
          '/icons/author-192.png': ['icons/author-192.png','image/png'],
          '/preview': ['reader.html','text/html'], '/preview.js': ['generated/reader.js.txt','text/javascript'], '/preview.css': ['generated/reader.css.txt','text/css'] };
        if (files[path]) {
          const [file, contentType] = files[path];
          return route.fulfill({ body: readFileSync(local(file)), contentType });
        }
        if (path === '/api/catalog') return route.fulfill({ json: {
          tagCategories: ['Effect', 'Bane'], conditionKinds: ['Bane', 'Boon'],
          tags: Object.fromEntries(['effect', 'bane', 'flaw-bane'].flatMap(file =>
            json('../../packages/data/tags/' + file + '.json').map(definition =>
              [definition.id, { file: 'tags/' + file + '.json', definition }]))),
          conditions: Object.fromEntries(json('../../packages/data/conditions/reference.json').conditions.map(c => [c.id, c])),
        } });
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
      // Reverting before autosave must restore the saved status without a write.
      const body = editor.locator('#bodyText');
      const original = await body.inputValue();
      await body.fill(original + 'edit');
      assert.equal(await editor.locator('#state').innerText(), 'Unsaved edits');
      await body.fill(original);
      assert.equal(await editor.locator('#state').innerText(), 'Saved');
      const modes = editor.getByRole('navigation', { name: 'Editor Modes' });
      const buttons = modes.getByRole('button');
      const positions = () => buttons.evaluateAll(nodes => nodes.map(node => {
        const { x, y } = node.getBoundingClientRect();
        return [x, y];
      }));
      assert.equal(await editor.locator('header').getByRole('button', { name: 'Contents' }).count(), 0);
      const contents = editor.locator('main #outlineToggle');
      const editPositions = await positions();
      const editPage = await editor.locator('#layout').boundingBox();
      assert.ok(editPositions.every(([, y]) => y === editPositions[0][1]));
      const draftTools = editor.locator('#draftTools');
      assert.equal(await draftTools.isVisible(), false);
      for (const name of ['Review & Publish', 'Preview', 'Edit']) {
        await modes.getByRole('button', { name, exact: true }).click();
        assert.equal(await contents.isVisible(), width <= 860 && name === 'Edit');
        for (const action of ['Export Draft', 'Import Draft', 'Reload Saved Draft', 'Restore Published Version']) {
          assert.equal(await editor.getByRole('button', { name: action, exact: true }).count(), Number(name === 'Review & Publish'));
        }
        assert.deepEqual(await positions(), editPositions);
        assert.equal(await modes.getByRole('button', { pressed: true }).innerText(), name);
      }
      if (width === 360) {
        await contents.click();
        await editor.getByRole('button', { name: 'Close', exact: true }).click();
        assert.equal(await contents.evaluate(node => document.activeElement === node), true);
        await contents.click();
      }
      await editor.locator('#find').fill('Damage & Defeat');
      await editor.locator('#entries .entry').click();
      await editor.locator('[data-mode="preview"]').click();
      const frame = editor.frameLocator('#readerFrame');
      await companion.goto('https://companion.test/#/srd/damage-defeat');
      assert.ok(await editor.locator('.appearance .control-caption').isVisible());
      const themeControl = node => [node, ...node.children, node.querySelector('option')].map(element => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const offset = width ? x - node.getBoundingClientRect().x : 0;
        return [offset, height ? y - node.getBoundingClientRect().y : 0, width, height, style.font, style.color, style.backgroundColor,
          style.stroke, style.borderRadius, style.clipPath];
      });
      assert.deepEqual(await editor.locator('.appearance').evaluate(themeControl),
        await companion.locator('.appearance-control').evaluate(themeControl));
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
      assert.ok(await editor.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      if (width > 860) {
        const tabStyle = element => {
          const css = getComputedStyle(element);
          return [css.font, css.color, css.borderBottomColor, css.borderBottomWidth, css.minHeight];
        };
        assert.deepEqual(await modes.getByRole('button', { pressed: true }).evaluate(tabStyle),
          await companion.locator('.app-nav [aria-current]').evaluate(tabStyle));
        const rail = await companion.locator('.header-inner').boundingBox();
        const publicReader = await companion.locator('.srd-preview').boundingBox();
        for (const box of [editPage, reader, publicReader, await bounds('header'), await bounds('#modes')]) {
          assert.equal(box.x, rail.x);
          assert.equal(box.width, rail.width);
        }
        const publicBrand = await companion.locator('.brand').boundingBox();
        assert.equal(brand.x, publicBrand.x);
        const searchRight = await frame.getByRole('button', { name: 'Search Rules' }).evaluate(button =>
          button.getBoundingClientRect().right - parseFloat(getComputedStyle(button).paddingRight));
        assert.ok(Math.abs(appearanceControl.x + appearanceControl.width - searchRight) < 1);
        assert.ok(Math.abs(status.x + status.width - searchRight) < 1);
      } else {
        assert.ok(status.y >= edit.y && status.y + status.height <= edit.y + edit.height);
      }
      assert.equal(await editor.locator('h1:visible').count(), 0);
      assert.equal(await companion.title(), 'MUTTS Companion');
      if (width > 860) {
        for (const label of ['Sheets', 'Reference']) {
          await companion.getByRole('link', { name: label, exact: true }).click();
          await companion.getByRole('navigation', { name: label === 'Sheets' ? 'Sheet libraries' : 'Reference', exact: true }).waitFor();
          const page = await companion.locator('main.app-desk:visible').boundingBox();
          assert.equal(page.x, editPage.x);
          assert.equal(page.width, editPage.width);
        }
      }
      await actual.getByRole('link', { name: '[Recover]', exact: true }).first().click();
      await frame.getByText('Private recovery definition.', { exact: true }).waitFor();
      await frame.getByRole('link', { name: 'Return to SRD' }).click();
      await editor.locator('[data-mode="edit"]').click();
      const field = editor.locator('#bodyText');
      assert.equal(await editor.getByRole('button', { name: 'Insert Formula' }).count(), 0);
      const sample = ['• Cure Wounds [Recover]\n---\n• Fire Bolt [Attack]', '::example Unpublished proof text.',
        '::formula A = B + C', '2. First step\n4. Second step', 'Ordinary proof text.'];
      await field.fill([await field.inputValue(), ...sample].join('\n\n'));
      await editor.locator('[data-mode="preview"]').click();
      await actual.locator('p.srd-example').filter({ hasText: /^Unpublished proof text\.$/ }).waitFor();
      await actual.locator('p.srd-formula').filter({ hasText: /^A = B \+ C$/ }).waitFor();
      assert.deepEqual(await actual.locator('ol:has-text("First step") li').evaluateAll(rows => rows.map(li => li.value)), [2, 4]);
      await actual.locator('p:not([class])').filter({ hasText: /^Ordinary proof text\.$/ }).waitFor();
      const divider = actual.locator('ul:has-text("Cure Wounds") + hr');
      assert.equal(await divider.evaluate(node => getComputedStyle(node).borderTopWidth), '1px');
      await divider.locator('xpath=following-sibling::*[1]').getByRole('link', { name: '[Attack]' }).waitFor();
      await frame.getByRole('button', { name: 'Search Rules' }).click();
      await frame.getByRole('searchbox').fill('Banes & Boons');
      await frame.locator('a.srd-hit[href^="#/srd/banes-boons/"]').first().click();
      await actual.getByRole('link', { name: 'Boons', exact: true }).click();
      await frame.getByRole('searchbox').fill('Regenerate');
      await frame.locator('[id="reference-condition.boon.regenerate"] summary').click();
      await frame.getByText('Private condition definition.', { exact: true }).waitFor();
      await modes.getByRole('button', { name: 'Edit', exact: true }).click();
      if (width === 360) await contents.click();
      await editor.locator('#group').selectOption('tags');
      const sections = editor.locator('#entries details');
      assert.deepEqual(await sections.locator('summary').allTextContents(), ['Effect Tags', 'Bane Tags']);
      assert.equal(await editor.locator('#entries details[open]').count(), 0);
      const baneTags = [...json('../../packages/data/tags/bane.json'), ...json('../../packages/data/tags/flaw-bane.json')];
      const labels = await sections.last().locator('.entry').allTextContents();
      for (const tag of baneTags) assert.ok(labels.includes(draft.tags[tag.id]?.definition.label ?? tag.label));
      await editor.locator('#group').selectOption('conditions');
      assert.deepEqual(await sections.locator('summary').allTextContents(), ['Banes', 'Boons']);
      assert.equal(await editor.locator('#entries details[open]').count(), 0);
      for (const section of await sections.all()) {
        const labels = await section.locator('.entry').allTextContents();
        assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)));
      }
      await sections.first().locator('summary').click();
      await editor.locator('#find').fill('regenerate');
      assert.deepEqual(await editor.locator('#entries details[open] summary').allTextContents(), ['Boons']);
      await editor.locator('#find').fill('');
      assert.deepEqual(await editor.locator('#entries details[open] summary').allTextContents(), ['Banes']);
      await editor.locator('#find').fill('regenerate');
      assert.deepEqual(await sections.locator('summary').allTextContents(), ['Boons']);
      await sections.getByRole('button', { name: 'Regenerate', exact: true }).click();
      assert.equal(await editor.getByLabel('Rule Text', { exact: true }).inputValue(), 'Private condition definition.');
      await ctx.close();
    }
  } finally { await browser.close(); }
});

test('chapter draft preserves unfinished bold and offers context-specific catalog links', async () => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    const draft = structuredClone(release);
    draft.chapters.find(c => c.id === 'skill-tags').body = '# Skill Tags\n\n## Bane Tags\n\n**Damage Threshold\n\n[Hinder X]\n\n[Permanent](tag:flaw.permanent) and [Attack](tag:missing.definition)';
    await page.addInitScript(book => {window.draftRelease = book;}, draft);
    await page.route('https://editor.test/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      const file = pathname === '/preview.js' ? 'generated/reader.js.txt' : pathname === '/preview.css' ? 'generated/reader.css.txt' : 'reader.html';
      return route.fulfill({body: readFileSync(local(file)), contentType: pathname.endsWith('.js') ? 'text/javascript' : pathname.endsWith('.css') ? 'text/css' : 'text/html'});
    });
    await page.goto('https://editor.test/preview#/srd/skill-tags');
    await page.addScriptTag({url:'https://editor.test/preview.js'});
    const article = page.locator('article.srd-prose');
    await article.getByText('**Damage Threshold', {exact:true}).waitFor();
    assert.match(await article.getByRole('link', {name:'[Permanent]'}).getAttribute('href'), /entry=flaw\.permanent/);
    assert.match(await article.getByRole('link', {name:'[Attack]'}).getAttribute('href'), /entry=effect\.attack/);
    assert.ok(!(await article.innerText()).includes('(tag:'));
    await article.getByRole('link', {name:'[Hinder X]', exact:true}).click();
    assert.equal(await page.getByRole('searchbox').inputValue(), 'Hinder X');
    assert.equal(await page.locator('.reference-results > details').count(), 3);
    await page.getByRole('link', {name:'Return to SRD'}).click();
    await article.getByRole('link', {name:'Bane Tags',exact:true}).click();
    await page.getByText('Filters · Bane, Skill', {exact:true}).click();
    assert.equal(await page.getByRole('combobox', {name:'Category', exact:true}).inputValue(), 'Bane');
    assert.equal(await page.getByRole('combobox', {name:'Context', exact:true}).inputValue(), 'Skill');
  } finally { await browser.close(); }
});

async function openEditor(page, beforeReply) {
  const tags = json('../../packages/data/tags/unique.json');
  const conditions = json('../../packages/data/conditions/reference.json').conditions;
  const catalog = { tagCategories:['Unique'], conditionKinds:['Bane','Boon'],
    tags:Object.fromEntries(tags.map(definition => [definition.id,{definition,file:'tags/unique.json'}])),
    conditions:Object.fromEntries(conditions.map(c => [c.id,c])) };
  const original = { chapters, tags:{}, conditions:{} };
  let draft = structuredClone(original), revision = 1;
  await page.route('https://editor.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/catalog') return route.fulfill({json:catalog});
    if (path === '/api/book') {
      if (route.request().method() === 'PUT') {
        const update=route.request().postDataJSON();
        assert.equal(update.revision,revision);
        if(!update.draft.chapters[0].body.trim()){
          await beforeReply?.(revision);
          return route.fulfill({status:400,json:{error:'Check each chapter title, text, and parent.'}});
        }
        draft = update.draft;
        const response=await beforeReply?.(revision);
        if (response==='conflict') {
          draft.chapters[0].body='Saved by a second tab';
          revision+=2;
          return route.abort('failed');
        }
        if (response==='drop') { revision++; return route.abort('failed'); }
        return route.fulfill({json:{revision:++revision}});
      }
      return route.fulfill({json:{draft,revision,sha:'test',published:{draft:original,sha:'test',edition:13,rulesRevision:release.rulesRevision}}});
    }
    const file = { '/':'editor.html', '/author.js':'generated/author.js.txt', '/desktop-layout.css':'generated/desktop-layout.css.txt',
      '/preview':'reader.html', '/preview.js':'generated/reader.js.txt', '/preview.css':'generated/reader.css.txt' }[path];
    return file ? route.fulfill({body:readFileSync(local(file)),contentType:path==='/'||path==='/preview'?'text/html':path.endsWith('.js')?'text/javascript':'text/css'}) : route.fulfill({status:404});
  });
  await page.goto('https://editor.test/');
  await page.locator('#bodyText').waitFor();
  return {tags, conditions, saved:()=>draft, revision:()=>revision};
}

test('Undo a chapter rename and guard the tab while an earlier edit is saving', async () => {
  const browser = await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH});
  const held = Promise.withResolvers();
  try {
    const page = await browser.newPage({viewport:{width:360,height:800}});
    const book = await openEditor(page, revision=>revision===1 ? held.promise : undefined);
    const body = page.locator('#bodyText');
    const original = await body.inputValue();
    await page.evaluate(()=>{
      const by=id=>document.getElementById(id);
      by('chapterSettings').click();
      const old=by('chapterName').value;
      by('chapterName').value=old+' edited';
      by('settingsForm').requestSubmit();
      by('chapterSettings').click();
      by('chapterName').value=old;
      by('settingsForm').requestSubmit();
    });
    assert.equal(await page.locator('#state').innerText(),'Saved');
    assert.equal(book.revision(),1);
    await body.click();
    await Promise.all([page.waitForRequest(r=>r.method()==='PUT'),body.fill(original+' first')]);
    await body.fill(original);
    assert.equal(await page.locator('#state').innerText(),'Unsaved edits');
    const blocked=()=>page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
    assert.equal(await blocked(),true);
    const restored=page.waitForResponse(r=>r.request().method()==='PUT' &&
      r.request().postDataJSON().revision===2);
    held.resolve();
    await restored;
    await page.locator('#state:text-is("Saved")').waitFor();
    assert.equal(book.revision(),3);
    assert.equal(book.saved().chapters[0].body,original);
    assert.equal(await blocked(),false);
  } finally {held.resolve();await browser.close();}
});

test('catalog removals can be canceled, saved, reopened and reviewed', async () => {
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH });
  try {
    const page = await browser.newPage({viewport:{width:1024,height:768}});
    const {tags,conditions,saved}=await openEditor(page);
    for (const [key, item, kind] of [
      ['tags',tags.find(t => t.id === 'unique.stunt'),'Tag'],
      ...['Bane','Boon'].map(kind => ['conditions',conditions.find(c => c.kind === kind),kind]),
    ]) {
      await page.locator('#bodyText').waitFor();
      await page.locator('#group').selectOption(key);
      await page.locator('#find').fill(item.label);
      const entry = page.locator('#entries').getByRole('button',{name:item.label,exact:true});
      await entry.click();
      const remove = page.getByRole('button',{name:'Remove '+kind,exact:true});
      page.once('dialog',d => d.dismiss());
      await remove.click();
      assert.equal(await entry.count(),1);
      page.once('dialog',d => d.accept());
      await Promise.all([page.waitForResponse(r=>r.request().method()==='PUT'),remove.click()]);
      assert.equal(saved()[key][item.id],null);
      assert.equal(await entry.count(),0);
      await page.reload();
      await page.locator('#bodyText').waitFor();
      await page.locator('#group').selectOption(key);
      assert.equal(await entry.count(),0);
      await page.getByRole('button',{name:'Review & Publish',exact:true}).click();
      await page.getByText(kind+' Removed · '+item.label,{exact:true}).waitFor();
      const caption = kind === 'Tag' ? '['+item.label+']' : item.label+' · '+kind;
      const preview = page.frameLocator('#readerFrame');
      await preview.getByText('Edition 14', {exact:true}).click();
      const topic = preview.locator('.changelog-entry').filter({has:preview.getByText(caption,{exact:true})});
      await topic.locator('summary').click();
      await topic.getByText('Removed from Library',{exact:true}).waitFor();
      const search = preview.getByRole('searchbox',{name:'Search Changelog'});
      await search.fill(item.label);
      await preview.locator('.changelog-entry[open]:visible').getByText(caption,{exact:true}).first().waitFor();
      assert.equal(await search.evaluate(node => node === document.activeElement),true);
      await search.fill('');
      assert.equal(await topic.getAttribute('open'),'');
      await page.getByText('Edit Summaries',{exact:true}).click();
      const row = page.getByRole('region',{name:caption,exact:true});
      const summary = row.getByRole('textbox',{name:caption,exact:true});
      assert.equal(await page.locator('.change-note textarea').count(),0);
      assert.equal(await row.locator('p').innerText(),'Removed from the library.');
      await row.getByRole('button',{name:'Edit Summary'}).click();
      assert.equal(await summary.inputValue(), 'Removed from the library.');
      await Promise.all([page.waitForResponse(r=>r.request().method()==='PUT'), summary.fill('Retired '+item.label+'.')]);
      await page.reload();
      await page.locator('#bodyText').waitFor();
      await page.getByRole('button',{name:'Review & Publish',exact:true}).click();
      // The preview resizes when the edition renders, moving Edit Summaries.
      await preview.getByText('Edition 14', {exact:true}).waitFor();
      await page.getByText('Edit Summaries',{exact:true}).click();
      assert.equal(await row.locator('p').innerText(),'Retired '+item.label+'.');
      await row.getByRole('button',{name:'Edit Summary'}).click();
      assert.equal(await summary.inputValue(),'Retired '+item.label+'.');
      const other = page.locator('.change-note').filter({hasNot:page.getByRole('textbox')}).first();
      if (await other.count()) {
        await other.getByRole('button',{name:'Edit Summary'}).click();
        assert.equal(await summary.count(),0);
        await page.getByRole('button',{name:'Done',exact:true}).click();
      } else await row.getByRole('button',{name:'Done'}).click();
      assert.equal(await page.locator('.change-note textarea').count(),0);
      await page.reload();
    }
  } finally { await browser.close(); }
});

test('A lost save reply protects undo through refocus and restores it at the accepted revision', async()=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH});
  const held=Promise.withResolvers();
  try {
    const page=await browser.newPage();
    const book=await openEditor(page, n=>n===1 ? held.promise : undefined);
    const body=page.locator('#bodyText');
    const original=await body.inputValue();
    await Promise.all([page.waitForRequest(r=>r.method()==='PUT'),body.fill(original+' intermediate')]);
    await body.fill(original);
    const lost=page.waitForEvent('requestfailed',r=>r.method()==='PUT');
    held.resolve('drop');
    await lost;
    await page.locator('#notice:not(:empty)').waitFor();
    assert.equal(await page.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))),true);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#state:text-is("Saved")').waitFor();
    assert.equal(book.revision(),3);
    assert.equal(book.saved().chapters[0].body,original);
    assert.equal(await body.inputValue(),original);
  } finally {held.resolve();await browser.close();}
});

test('Structured Definition and ordinary Tag fields share one draft while open',async()=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH});
  try {
    const page=await browser.newPage();
    const {tags,saved}=await openEditor(page);
    const item=tags.find(t=>t.id==='unique.stunt');
    await page.locator('#group').selectOption('tags');
    await page.locator('#find').fill(item.label);
    await page.locator('#entries').getByRole('button',{name:item.label,exact:true}).click();
    const toggle=page.getByText('Definition Settings',{exact:true});
    await toggle.click();
    const raw=page.getByLabel('Structured Definition'), text=page.getByLabel('Rule Text');
    const initial=JSON.parse(await raw.inputValue());
    await raw.fill('{');
    assert.equal(await page.locator('#state').innerText(),'Check definition');
    await raw.fill(JSON.stringify({...initial,label:'Changed title'}));
    await text.fill('New rule text');
    assert.equal(JSON.parse(await raw.inputValue()).ruleText,'New rule text');
    await toggle.click();
    await page.locator('#state:text-is("Saved")').waitFor();
    assert.equal(await text.inputValue(),'New rule text');
    assert.equal(saved().tags[item.id].definition.label,'Changed title');
    assert.equal(saved().tags[item.id].definition.ruleText,'New rule text');
  } finally {await browser.close();}
});

test('An unknown revision after a lost reply keeps both the local edit and the other tab’s changes',async()=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH});
  try {
    const page=await browser.newPage();
    const book=await openEditor(page,()=> 'conflict');
    const field=page.locator('#bodyText');
    await field.fill('Local changes');
    await page.locator('#notice:not(:empty)').waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.locator('#state:text-is("Review needed")').waitFor();
    assert.equal(await field.inputValue(),'Local changes');
    assert.equal(book.saved().chapters[0].body,'Saved by a second tab');
    assert.equal(book.revision(),3);
  } finally {await browser.close();}
});

test('A corrected chapter saves even when an earlier blank draft is rejected late',async()=>{
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH});
  const held=Promise.withResolvers();
  try {
    const page=await browser.newPage();
    const book=await openEditor(page,()=>held.promise);
    const body=page.locator('#bodyText');
    const correction=(await body.inputValue())+' corrected';
    await Promise.all([page.waitForRequest(r=>r.method()==='PUT'),body.fill('')]);
    await body.fill(correction);
    held.resolve();
    await page.locator('#state:text-is("Saved")').waitFor();
    assert.equal(book.revision(),2);
    assert.equal(book.saved().chapters[0].body,correction);
    assert.equal(await page.locator('#notice').textContent(),'');
  } finally {held.resolve();await browser.close();}
});
