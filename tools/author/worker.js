import { DurableObject } from 'cloudflare:workers';
import { authRoute, sessionId, page, privateHeaders as headers } from './github.js';
import { installHead, mobileAsset } from './mobile.js';
import { openRelease, commitRelease, editorialBase, mergeEditorialBodies, catalog, validate, migrateCharges } from './publication.js';
import editor from './editor.html';
import desktopLayout from './generated/desktop-layout.css.txt';
import readerPage from './reader.html';
import readerScript from './generated/reader.js.txt';
import readerStyles from './generated/reader.css.txt';
import client from './generated/author.js.txt';

export class ChargesDraft extends DurableObject {
  getApp() { return this.ctx.storage.kv.get('github-app') || null; }
  registerApp(app) { if (!this.getApp()) this.ctx.storage.kv.put('github-app',app); }
  createSession(id,session) {
    const sessions=this.ctx.storage.kv.list({prefix:'session:'});
    for(const [key,old] of sessions) if(old.expires<=Date.now()) this.ctx.storage.kv.delete(key);
    this.ctx.storage.kv.put('session:'+id,session);
  }
  getSession(id) {
    const session=this.ctx.storage.kv.get('session:'+id);
    if(!session || session.expires<=Date.now()) return null;
    if(session.tokenExpires>Date.now()+30000) return session;
    if(!session.refresh) return null;
    return this.ctx.blockConcurrencyWhile(async()=>{
      const current=this.ctx.storage.kv.get('session:'+id);
      if(current.tokenExpires>Date.now()+30000) return current;
      const app=this.getApp();
      const response=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:app.id,client_secret:app.secret,grant_type:'refresh_token',refresh_token:current.refresh})});
      const token=await response.json();
      if(!response.ok || !token.access_token) return null;
      const next={...current,token:token.access_token,refresh:token.refresh_token,tokenExpires:Date.now()+token.expires_in*1000};
      this.ctx.storage.kv.put('session:'+id,next);
      return next;
    });
  }
  readBook() {
    const kv = this.ctx.storage.kv;
    const meta = kv.get('book:state');
    if (!meta) return null;
    let text = '';
    for (let i = 0; i < meta.count; i++) text += kv.get('book:part:' + i);
    return { revision: meta.revision, sha: meta.sha, draft: JSON.parse(text) };
  }
  writeBook(expected, sha, draft) {
    const kv = this.ctx.storage.kv;
    const old = kv.get('book:state') ?? { revision: 0, count: 0 };
    if (old.revision !== expected) return null;
    const text = JSON.stringify(draft);
    const count = Math.ceil(text.length / 12000);
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i < count; i++) kv.put('book:part:' + i, text.slice(i * 12000, (i + 1) * 12000));
      for (let i = count; i < old.count; i++) kv.delete('book:part:' + i);
      kv.put('book:state', { revision: expected + 1, sha, count });
    });
    return expected + 1;
  }
  openBook(sha, source) {
    let state = this.readBook();
    if (!state) {
      const old = this.ctx.storage.kv.get('charges')?.draft;
      const published = this.ctx.storage.kv.get('published')?.draft;
      const draft = migrateCharges(source, old, published);
      this.writeBook(0, sha, draft);
      state = this.readBook();
    }
    return state;
  }
  applyEditorialUpdate(baseSha, nextSha, previous, updated) {
    // An autosave may have landed while the Worker fetched the base blob.
    const state = this.readBook();
    if (!state || state.sha !== baseSha) return state;
    const { draft, kept } = mergeEditorialBodies(state.draft, previous, updated);
    const revision = this.writeBook(state.revision, nextSha, draft);
    return { revision, sha: nextSha, draft, kept };
  }
  saveBook(revision, sha, draft) {
    if (this.ctx.storage.kv.get('book:state')?.sha !== sha) return null;
    return this.writeBook(revision, sha, draft);
  }
  publishedBook(previousSha, nextSha, publishedRevision) {
    const state = this.readBook();
    if (state?.sha === previousSha) {
      if (state.revision === publishedRevision) delete state.draft.changeNotes;
      this.writeBook(state.revision, nextSha, state.draft);
    }
    return this.readBook();
  }
}
function json(value, status = 200) { return Response.json(value, { status, headers }); }
async function readInput(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw Error('Expected a JSON draft.');
  const reader = request.body?.getReader();
  if (!reader) throw Error('A saved draft is required.');
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 800000) { await reader.cancel(); throw Error('Draft exceeds 800 KB.'); }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const asset = mobileAsset(url.pathname, request.method);
    if (asset) return asset;
    if (url.pathname === '/srd') return Response.redirect('https://chad-bearsmith.github.io/MUTTS-Companion/#/srd', 302);
    const store = env.DRAFTS.getByName('charges');
    const id = sessionId(request);
    const session = id ? await store.getSession(id) : null;
    if (url.pathname.startsWith('/auth/') || (url.pathname === '/' && !session)) {
      try { return await authRoute(request, url, store); }
      catch { return page('GitHub Unavailable', '<a href="/">Try Again</a>', 502); }
    }
    if (!session) return json({ error: 'Sign in with GitHub to open the editor.' }, 401);
    if (request.method === 'GET' && url.pathname === '/desktop-layout.css') return new Response(desktopLayout, { headers: { ...headers, 'Content-Type': 'text/css' } });
    if (request.method === 'GET' && url.pathname === '/preview') {
      return new Response(readerPage, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'SAMEORIGIN' } });
    }
    if (request.method === 'GET' && url.pathname === '/preview.js') return new Response(readerScript, { headers: { ...headers, 'Content-Type': 'text/javascript' } });
    if (request.method === 'GET' && url.pathname === '/preview.css') return new Response(readerStyles, { headers: { ...headers, 'Content-Type': 'text/css' } });
    if (url.pathname === '/' && request.method === 'GET') return new Response(editor.replace('</head>', installHead + '</head>'), { headers: { ...headers, 'Content-Type':'text/html; charset=utf-8' } });
    if (url.pathname === '/author.js' && request.method === 'GET') return new Response(client, { headers: { ...headers, 'Content-Type': 'text/javascript' } });
    if (request.method === 'GET') {
      if (url.pathname === '/api/catalog') return json(catalog);
      if (url.pathname !== '/api/book') return json({ error: 'Page not found.' }, 404);
      try {
        const published = await openRelease(session.token);
        let state = await store.openBook(published.sha, published.draft);
        if (state.sha !== published.sha) {
          // An unavailable or unrecognized base leaves the private draft accessible for export.
          const base = await editorialBase(session.token, state.sha, published).catch(() => null);
          if (base) state = await store.applyEditorialUpdate(base.sha, published.sha, base.draft, published.draft);
        }
        return json({ ...state, published });
      } catch (e) { return json({ error: e.message }, 502); }
    }
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'Open the editor to change a draft.' }, 403);
    try {
      const body = await readInput(request);
      if (!Number.isSafeInteger(body.revision)) throw Error('Open the latest saved draft.');
      let revision;
      if (url.pathname === '/api/book' && request.method === 'PUT') {
        validate(body.draft);
        revision = await store.saveBook(body.revision, body.sha, body.draft);
      } else if (url.pathname === '/api/restore' && request.method === 'POST') {
        const published = await openRelease(session.token);
        revision = await store.writeBook(body.revision, published.sha, published.draft);
      } else if (url.pathname === '/api/publish' && request.method === 'POST') {
        const state = await store.readBook();
        if (!state || state.revision !== body.revision) return json({ error: 'The saved draft changed. Reload and review it.' }, 409);
        if (body.automationReviewed !== true) return json({ error: 'Review gameplay automation before publishing this revision.' }, 409);
        const published = await commitRelease(session.token, state);
        const next = await store.publishedBook(state.sha, published.sha, state.revision);
        return json({ ...next, published });
      } else return json({ error: 'Page not found.' }, 404);
      return revision === null ? json({ error: 'A newer draft exists. Export your edits before reloading.' }, 409) : json({ revision });
    } catch (e) { return json({ error: e.message }, 400); }
  },
};
