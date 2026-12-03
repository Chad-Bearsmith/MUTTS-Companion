import { installHead } from './mobile.js';
const api = 'https://api.github.com';
const login = 'https://github.com/login/oauth';
const ownerId = 46057286;
const origin = 'https://mutts-author.neckbearmc.workers.dev';
export const repository = 'Chad-Bearsmith/MUTTS-Companion';
export const privateHeaders = {
  'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY', 'X-Content-Type-Options':'nosniff',
};
const random = () => crypto.randomUUID().replaceAll('-','') + crypto.randomUUID().replaceAll('-','');
const cookie = (name,value,age) => '__Host-' + name + '=' + value + '; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=' + age;
function readCookie(req, name) {
  return req.headers.get('Cookie')?.split(/;\s*/).find(v=>v.startsWith('__Host-'+name+'='))?.split('=')[1];
}
export function page(title, content, status=200, extra={}, head='') {
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+head+'<title>MUTTS Rulebook Editor</title><style>:root{color-scheme:light dark}body{max-width:45rem;margin:12vh auto;padding:0 20px;font:1rem/1.6 system-ui}h1{font:2.5rem Georgia}button,a{font:inherit}button{min-height:44px;padding:.5em 1em;cursor:pointer}small{letter-spacing:.1em}</style><main><small>MUTTS</small><h1>'+title+'</h1>'+content+'</main></html>',{status,headers:{...privateHeaders,'Content-Type':'text/html; charset=utf-8',...extra}});
}
const redirect = (url,extra={}) => new Response(null,{status:303,headers:{...privateHeaders,Location:url,...extra}});
export async function github(path,token,options={}) {
  const response=await fetch(api+path,{...options,headers:{Accept:'application/vnd.github+json','User-Agent':'MUTTS-rulebook-editor','Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
  if(!response.ok) {
    const messages={401:'Sign in with GitHub again.',403:'Check that the editor app is installed on MUTTS-Companion with Contents write access and that main allows commits.',404:'Install the editor app on MUTTS-Companion and check that the rules release file exists.',409:'The release file changed. Reopen the latest draft and review it before publishing.',422:'GitHub did not accept the rules commit. Check branch protection and the latest published revision.'};
    throw new Error(messages[response.status] || 'GitHub is unavailable. Try again.');
  }
  return response.json();
}
function scalar(url,key){return url.searchParams.get(key)||''}
async function challenge(req,u){
  const state=scalar(u,'state');
  return /^[a-f0-9]{64}$/.test(state) && state===readCookie(req,'mutts-state') && /^[\w-]{1,512}$/.test(scalar(u,'code'));
}
export async function authRoute(req,url,store){
  const app=await store.getApp();
  if(url.pathname==='/') {
    return app ? page('Rulebook Editor','<a href="/auth/login">Sign In with GitHub</a>',200,{},installHead) :
      page('Set Up the Rulebook Editor','<p>Register a private GitHub App under Chad-Bearsmith. Then install it on the MUTTS-Companion repository.</p><a href="/auth/setup">Set Up with GitHub</a>',200,{},installHead);
  }
  if(url.pathname==='/auth/setup' && app) return redirect('/');
  if(req.method!=='GET') return page('Method Unavailable','',405);
  const state=random(), stateHeader={'Set-Cookie':cookie('mutts-state',state,600)};
  if(url.pathname==='/auth/setup' && !app) {
    const manifest={name:'MUTTS Rulebook Editor '+crypto.randomUUID().slice(0,8),url:origin,redirect_url:origin+'/auth/registered',callback_urls:[origin+'/auth/callback'],setup_url:origin+'/auth/login',public:false,hook_attributes:{url:origin+'/github/events',active:false},default_permissions:{contents:'write'},default_events:[]};
    const value=JSON.stringify(manifest).replaceAll('&','&amp;').replaceAll('"','&quot;');
    return page('Register the GitHub App','<p>GitHub will ask you to create the app. On the installation screen, select only <strong>MUTTS-Companion</strong>.</p><form method="post" action="https://github.com/settings/apps/new?state='+state+'"><input type="hidden" name="manifest" value="'+value+'"><button>Register on GitHub</button></form>',200,stateHeader,installHead);
  }
  if(url.pathname==='/auth/registered' && !app && await challenge(req,url)){
    const result=await github('/app-manifests/'+scalar(url,'code')+'/conversions',null,{method:'POST'});
    if(result.owner?.id!==ownerId || result.external_url?.replace(/\/$/,'')!==origin || !/^[a-z0-9-]+$/.test(result.slug) || !result.client_id || !result.client_secret) return page('Author Account Required','<p>Register the app under Chad-Bearsmith.</p>',403);
    await store.registerApp({id:result.client_id,secret:result.client_secret,slug:result.slug});
    return redirect('https://github.com/apps/'+result.slug+'/installations/new',{'Set-Cookie':cookie('mutts-state','',0)});
  }
  if(url.pathname==='/auth/login' && app){
    const params=new URLSearchParams({client_id:app.id,redirect_uri:origin+'/auth/callback',state});
    return redirect(login+'/authorize?'+params,stateHeader);
  }
  if(url.pathname==='/auth/callback' && app && await challenge(req,url)){
    const res=await fetch(login+'/access_token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({client_id:app.id,client_secret:app.secret,code:scalar(url,'code'),redirect_uri:origin+'/auth/callback'})});
    const token=await res.json();
    if(!res.ok || !token.access_token) return page('Sign-In Expired','<a href="/auth/login">Sign In Again</a>',403);
    const user=await github('/user',token.access_token);
    if(user.id!==ownerId) return page('Author Account Required','<p>Only Chad-Bearsmith can open this editor.</p>',403);
    const session=random();
    const age=Math.min(token.refresh_token ? (token.refresh_token_expires_in || 2592000) : (token.expires_in || 2592000),2592000);
    await store.createSession(session,{token:token.access_token,expires:Date.now()+age*1000,
      tokenExpires:Date.now()+(token.expires_in || age)*1000,refresh:token.refresh_token || null});
    const response=redirect('/');
    response.headers.append('Set-Cookie',cookie('mutts-session',session,age));
    response.headers.append('Set-Cookie',cookie('mutts-state','',0));
    return response;
  }
  return page('Sign-In Unavailable','<a href="/">Return to the Editor</a>',403);
}
export function sessionId(req){const id=readCookie(req,'mutts-session');return /^[a-f0-9]{64}$/.test(id||'')?id:null;}
