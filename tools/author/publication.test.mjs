import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

// Build once with wrangler deploy --dry-run --outdir dist before running this test.
const dir = new URL('./dist/', import.meta.url);
const source = new URL('../../packages/data/releases/srd.json', import.meta.url);
const origin = 'https://mutts-author.neckbearmc.workers.dev';
test('private drafts use optimistic concurrency and publish the reviewed SRD and catalog together', async () => {
  let book = JSON.parse(readFileSync(source, 'utf8')), edition = 0;
  const modules = readdirSync(dir).filter(name => /^(worker\.js)$|\.(html|txt|png)$/.test(name))
    .sort((a,b) => Number(b === 'worker.js') - Number(a === 'worker.js'))
    .map(name => ({ path: name, type: name === 'worker.js' ? 'ESModule' : name.endsWith('.png') ? 'Data' : 'Text',
      contents: readFileSync(new URL(name, dir), name.endsWith('.png') ? undefined : 'utf8') }));
  async function github(request) {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/conversions')) return Response.json({ owner:{ id:46057286 }, external_url:origin, slug:'mutts-test', client_id:'test', client_secret:'fixture' });
    if (path.endsWith('/access_token')) return Response.json({ access_token:'fixture', expires_in:3600 });
    if (path === '/user') return Response.json({ id:46057286 });
    assert.ok(path.endsWith('/releases/srd.json'));
    assert.equal(request.headers.get('Authorization'), 'Bearer fixture');
    if (request.method === 'PUT') {
      const commit = await request.json();
      assert.equal(commit.sha, String(edition));
      book = JSON.parse(Buffer.from(commit.content, 'base64'));
      return Response.json({ content:{ sha:String(++edition) } });
    }
    return Response.json({ sha:String(edition), content:Buffer.from(JSON.stringify(book)).toString('base64') });
  }
  const mf = new Miniflare(convertV4MiniflareOptions({ workers:[{ name:'author', modules, compatibilityDate:'2026-01-01',
    durableObjects:{ DRAFTS:{ className:'ChargesDraft',useSQLite:true } }, outboundService:github }] }));
  const get = (path, cookie = '') => mf.dispatchFetch(origin + path, { headers:{ cookie }, redirect:'manual' });
  const cookie = res => res.headers.get('set-cookie').split(';')[0];
  try {
    const install = await get('/mutts-editor.webmanifest');
    assert.equal(install.headers.get('Cache-Control'), 'no-cache');
    const manifest = await install.json();
    assert.equal(manifest.name, 'MUTTS Editor');
    assert.equal(manifest.short_name, 'MUTTS Editor');
    assert.equal(manifest.id, '/');
    assert.equal(manifest.start_url, '/');
    assert.deepEqual(await (await get('/manifest.webmanifest')).json(), manifest);
    function checkEditorNames(html) {
      assert.ok(html.includes('<link rel="manifest" href="/mutts-editor.webmanifest">'));
      assert.match(html, /<title>MUTTS Editor<\/title>/);
      assert.match(html, /name="apple-mobile-web-app-title" content="MUTTS Editor"/);
    }
    const setup = await (await get('/')).text();
    assert.match(setup, /<h1>Set Up the Editor<\/h1>/);
    checkEditorNames(setup);
    assert.equal((await get('/api/book')).status, 401);
    for (const path of ['/preview', '/preview.js', '/preview.css', '/desktop-layout.css']) assert.equal((await get(path)).status, 401);
    for (const [start, finish] of [['setup','registered'],['login','callback']]) {
      const nonce = cookie(await get('/auth/' + start));
      const res = await get('/auth/' + finish + '?code=test&state=' + nonce.split('=')[1], nonce);
      assert.equal(res.status, 303);
      if (finish !== 'callback') continue;
      const session = res.headers.get('set-cookie').match(/__Host-mutts-session=[^;]+/)[0];
      const signIn = await (await get('/')).text();
      assert.match(signIn, /<h1>Editor<\/h1>/);
      checkEditorNames(signIn);
      const editor = await (await get('/', session)).text();
      checkEditorNames(editor);
      assert.ok(editor.includes('href="/desktop-layout.css"'));
      const layout = await get('/desktop-layout.css', session);
      assert.equal(layout.status, 200);
      assert.match(layout.headers.get('Content-Type'), /text\/css/);
      assert.equal(await layout.text(), readFileSync(new URL('../../apps/companion/src/app/desktop-layout.css', import.meta.url), 'utf8'));
      const post = (path, method, body, site = origin) => mf.dispatchFetch(origin + path, {
        method, headers:{ cookie:session, Origin:site, 'Content-Type':'application/json' }, body:JSON.stringify(body),
      });
      const state = await (await get('/api/book', session)).json();
      state.draft.chapters[0].body += '\n\nPrivate test paragraph.';
      state.draft.conditions['condition.boon.fixture'] = { id:'condition.boon.fixture',kind:'Boon',label:'Fixture',ruleText:'Private test condition.' };
      assert.equal((await post('/api/book', 'PUT', state, 'https://example.org')).status, 403);
      const saved = await (await post('/api/book','PUT',state)).json();
      assert.equal(saved.revision, state.revision + 1);
      assert.equal((await post('/api/book','PUT',state)).status, 409);
      assert.equal(edition, 0);
      assert.equal((await post('/api/publish','POST',{ revision:state.revision, automationReviewed:true })).status, 409);
      assert.equal((await post('/api/publish','POST',saved)).status, 409);
      assert.equal((await post('/api/publish','POST',{...saved,automationReviewed:true})).status, 200);
      assert.equal(book.automationReviewed, book.rulesRevision);
      assert.equal(edition, 1);
      assert.equal(book.chapters[0].body, state.draft.chapters[0].body);
      assert.ok(book.conditions['condition.boon.fixture']);
      assert.equal((await get('/srd')).headers.get('location'), 'https://chad-bearsmith.github.io/MUTTS-Companion/#/srd');
    }
  } finally { await mf.dispose(); }
});
