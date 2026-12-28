import assert from 'node:assert/strict';
import { comparePublications, noteKey } from '../../packages/data/changelog.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

// Build once with wrangler deploy --dry-run --outdir dist before running this test.
const dir = new URL('./dist/', import.meta.url);
const source = new URL('../../packages/data/releases/srd.json', import.meta.url);
const origin = 'https://mutts-author.neckbearmc.workers.dev';
test('private drafts use optimistic concurrency and publish the reviewed SRD and catalog together', async () => {
  let book = JSON.parse(readFileSync(source, 'utf8')), edition = 0;
  book.chapters.push({id:'fixture-threshold',title:'Threshold Fixture',parent:null,body:'Defeat Threshold = Health Skill Total ×3'});
  const blobs = new Map();
  let beforeBlob;
  function remember() {
    const bytes = Buffer.from(JSON.stringify(book));
    const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    blobs.set(sha, structuredClone(book));
    return sha;
  }
  function externalRelease(edit) {
    const previous = book.rulesRevision;
    book = structuredClone(book);
    edit(book);
    const { chapters, tags, conditions } = book;
    book.edition++;
    book.previousRulesRevisions = [...new Set([...book.previousRulesRevisions, previous])];
    book.rulesRevision = 'sha256:' + createHash('sha256').update(JSON.stringify({ chapters, tags, conditions })).digest('hex');
    book.automationReviewed = book.rulesRevision;
    remember();
  }
  const modules = readdirSync(dir).filter(name => /^(worker\.js)$|\.(html|txt|png)$/.test(name))
    .sort((a,b) => Number(b === 'worker.js') - Number(a === 'worker.js'))
    .map(name => ({ path: name, type: name === 'worker.js' ? 'ESModule' : name.endsWith('.png') ? 'Data' : 'Text',
      contents: readFileSync(new URL(name, dir), name.endsWith('.png') ? undefined : 'utf8') }));
  async function github(request) {
    const path = new URL(request.url).pathname;
    if (path.endsWith('/conversions')) return Response.json({ owner:{ id:46057286 }, external_url:origin, slug:'mutts-test', client_id:'test', client_secret:'fixture' });
    if (path.endsWith('/access_token')) return Response.json({ access_token:'fixture', expires_in:3600 });
    if (path === '/user') return Response.json({ id:46057286 });
    if (path.includes('/git/blobs/')) {
      if (beforeBlob) {
        const callback = beforeBlob;
        beforeBlob = null;
        await callback();
      }
      const sha = path.split('/').at(-1);
      if (!blobs.has(sha)) return Response.json({}, {status:404});
      return Response.json({ sha, content:Buffer.from(JSON.stringify(blobs.get(sha))).toString('base64') });
    }
    assert.ok(path.endsWith('/releases/srd.json'));
    assert.equal(request.headers.get('Authorization'), 'Bearer fixture');
    if (request.method === 'PUT') {
      const commit = await request.json();
      assert.equal(commit.sha, remember());
      book = JSON.parse(Buffer.from(commit.content, 'base64'));
      edition++;
      return Response.json({ content:{ sha:remember() } });
    }
    return Response.json({ sha:remember(), content:Buffer.from(JSON.stringify(book)).toString('base64') });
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
      state.draft.chapters.find(c => c.id === 'fixture-threshold').body = 'Defeat Threshold = Health Skill Total ×2';
      state.draft.conditions['condition.boon.fixture'] = { id:'condition.boon.fixture',kind:'Boon',label:'Fixture',ruleText:'“Don’t” and ‘can’t’.' };
      assert.equal((await post('/api/book', 'PUT', state, 'https://example.org')).status, 403);
      state.draft.tags['effect.recover'] = null;
      state.draft.conditions['condition.boon.regenerate'] = null;
      const snapshots = chapters => ({ chapters, tags:{}, conditions:{} });
      const change = comparePublications(snapshots(state.published.draft.chapters), snapshots(state.draft.chapters))[0];
      const key = noteKey(change);
      state.draft.changeNotes = { [key]:'Author-reviewed paragraph.', 'chapter/stale/abc':'Outdated private note.' };
      const saved = await (await post('/api/book','PUT',state)).json();
      assert.deepEqual((await (await get('/api/book',session)).json()).draft.changeNotes, state.draft.changeNotes);
      assert.equal(saved.revision, state.revision + 1);
      assert.equal((await post('/api/book','PUT',state)).status, 409);
      assert.equal(edition, 0);
      assert.equal((await post('/api/publish','POST',{ revision:state.revision, automationReviewed:true })).status, 409);
      assert.equal((await post('/api/publish','POST',saved)).status, 409);
      assert.equal((await post('/api/publish','POST',{...saved,automationReviewed:true})).status, 200);
      assert.equal(book.automationReviewed, book.rulesRevision);
      assert.equal(edition, 1);
      assert.ok(book.changelog.changes.some(c => c.summary === 'Author-reviewed paragraph.'));
      assert.ok(book.changelog.changes.some(c => c.summary === 'Defeat Threshold now uses 2 times the Health Skill Total (previously 3 times).'));
      assert.equal(book.changelog.to,book.rulesRevision);
      assert.equal(book.changelog.from,state.published.rulesRevision);
      assert.ok(!JSON.stringify(book).includes('Outdated private note.'));
      assert.equal((await (await get('/api/book',session)).json()).draft.changeNotes, undefined);
      assert.equal(book.tags['effect.recover'],null);
      assert.equal(book.conditions['condition.boon.regenerate'],null);
      assert.equal(book.chapters[0].body, state.draft.chapters[0].body);
      assert.equal(book.conditions['condition.boon.fixture'].ruleText, `"Don't" and 'can't'.`);
      const before = await (await get('/api/book', session)).json();
      const [touched, untouched, removed] = before.draft.chapters.filter(c => c.parent !== null).slice(0, 3);
      const ownText = touched.body += '\n\nAn unpublished owner sentence.';
      const ownTitle = untouched.title += ' (draft)';
      before.draft.chapters = before.draft.chapters.filter(c => c.id !== removed.id).reverse();
      before.draft.chapters.push({id:'private-page', title:'Private',parent:null,body:'Private chapter'});
      before.draft.conditions['condition.boon.fixture'].ruleText = 'Private condition wording';
      const tag = Object.values(before.draft.tags).find(tag => tag && tag.definition.id !== 'restriction.charges');
      if (tag) tag.definition.ruleText = 'Private Tag wording.';
      before.draft.tags['bane.delayed-n-x'].definition.ruleText = 'Private wording of a delayed Bane.';
      const privateSave = await (await post('/api/book', 'PUT', before)).json();
      const format = text => text.replace(/^# ([^\n]+)/, '## **$1**') + '\n\n---';
      externalRelease(b => { for (const c of b.chapters) c.body = format(c.body); b.tags['restriction.charges'] = null; b.tags['bane.delayed-n-x'].definition.functions = ['Action']; });
      beforeBlob = async () => {
        before.draft.chapters.at(-1).body = 'Another tab saved this while the release was loading.';
        const late = await post('/api/book','PUT',{...before,...privateSave});
        assert.equal(late.status,200);
      };
      const aligned = await (await get('/api/book', session)).json();
      assert.equal(aligned.sha, remember());
      assert.equal(aligned.revision, privateSave.revision + 2);
      assert.deepEqual(aligned.kept, [touched.title]);
      assert.equal(aligned.draft.chapters.find(c => c.id === touched.id).body, ownText);
      const pulled = aligned.draft.chapters.find(c => c.id === untouched.id);
      assert.equal(pulled.body, format(untouched.body));
      assert.equal(pulled.title, ownTitle);
      assert.deepEqual(aligned.draft.chapters.map(c => c.id), before.draft.chapters.map(c => c.id));
      assert.equal(aligned.draft.chapters.at(-1).body, before.draft.chapters.at(-1).body);
      assert.equal(aligned.draft.conditions['condition.boon.fixture'].ruleText, 'Private condition wording');
      before.draft.tags['bane.delayed-n-x'].definition.functions = ['Action'];
      assert.equal(aligned.draft.tags['bane.delayed-n-x'].definition.ruleText, 'Private wording of a delayed Bane.');
      assert.deepEqual(aligned.draft.tags, {...before.draft.tags, 'restriction.charges': null});
      assert.equal((await post('/api/book','PUT',{...before,...privateSave})).status,409);
      assert.equal((await (await get('/api/book',session)).json()).revision,aligned.revision);
      assert.equal(edition,1);
      const fixed = structuredClone(book);
      for (const change of [
        b => { b.chapters[0].body += '3'; },
        b => { b.chapters[0].body += '+'; },
        b => b.chapters.reverse(),
        b => { b.tags['bane.delayed-n-x'].definition.ruleText += ' mechanical change'; },
        b => { b.conditions['condition.boon.fixture'].ruleText += ' mechanical change'; },
        b => { b.chapters[0].title += '!'; },
        b => { b.edition++; },
      ]) {
        book = fixed;
        externalRelease(change);
        const protectedState = await (await get('/api/book', session)).json();
        assert.equal(protectedState.sha, aligned.sha);
        assert.equal(protectedState.revision, aligned.revision);
        assert.deepEqual(protectedState.draft, aligned.draft);
      }
      assert.equal((await get('/srd')).headers.get('location'), 'https://chad-bearsmith.github.io/MUTTS-Companion/#/srd');
    }
  } finally { await mf.dispose(); }
});
