import http from 'node:http';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const store = process.env.VELTRIX_DATA_DIR || path.join(root, '.data');
const key = process.env.DRX_API_KEY;
const codes = (process.env.VELTRIX_INVITES || '').split(',').map(s => s.trim()).filter(Boolean);
const configured = !!key && codes.length > 0 && codes.length <= 10 && codes.every(c => c.length >= 24 && c.length <= 128) && new Set(codes).size === codes.length;
const port = Number(process.env.PORT || 3000);
const secureCookie = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
const base = 'https://draxon.one/api/mail/v1';
const sessions = new Map();
const limits = new Map();
const digest = s => createHash('sha256').update(s).digest();
const txt = x => typeof x === 'string' ? x : '';
const object = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
const sender = x => Array.isArray(x) ? x.map(sender).join(', ') : typeof x === 'string' ? x : txt(x?.address || x?.email || x?.name);
const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"
};
function json(res, status, value, extra = {}) {
  res.writeHead(status, { ...headers, ...extra, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
function limited(id, count, duration) {
  const now = Date.now();
  for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
  const previous = limits.get(id);
  if (previous && previous.count >= count) return true;
  limits.set(id, { count: (previous?.count || 0) + 1, until: previous?.until || now + duration });
  return false;
}
function cookie(token, age) {
  return 'veltrix_session=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (secureCookie ? '; Secure' : '');
}
function sessionId(req) {
  const match = /(?:^|;\s*)veltrix_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
  return match?.[1] || '';
}
function session(req) {
  const now = Date.now();
  for (const [id, value] of sessions) if (value.until <= now) sessions.delete(id);
  return sessions.get(sessionId(req));
}
function matchInvite(input) {
  if (typeof input !== 'string' || input.length > 128) return null;
  const candidate = digest(input);
  return codes.find(code => timingSafeEqual(candidate, digest(code))) || null;
}
function statePath(id) { return path.join(store, id + '.json'); }
async function saved(id) {
  try { return JSON.parse(await readFile(statePath(id), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}
async function provider(endpoint, data) {
  const response = await fetch(base + endpoint, {
    method: data ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {})
  });
  if (!response.ok) throw new Error('Provider request failed');
  return response.json();
}
async function inbox(address) {
  const p = await provider('/mailboxes/' + encodeURIComponent(address) + '/messages?limit=20');
  const rows = [p, p?.data, p?.messages, p?.items, p?.data?.messages, p?.data?.items].find(Array.isArray);
  if (!rows) throw new Error('Unexpected provider response');
  return rows.slice(0,20).map(m => ({ id: txt(m.id), subject: txt(m.subject) || '(No subject)', sender: sender(m.from || m.sender), date: txt(m.received_at || m.created_at || m.date) })).filter(m => m.id);
}
async function readBody(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 8192) throw new Error('Body too large'); }
  return object(JSON.parse(raw));
}
const files = { '/': ['index.html','text/html'], '/app.js': ['app.js','application/javascript'], '/style.css': ['style.css','text/css'] };
const routes = new Set(['/api/unlock','/api/session','/api/logout','/api/create','/api/inbox','/api/message']);
const server = http.createServer(async (req,res) => {
  try {
    const route = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && Object.hasOwn(files,route)) {
      const [file,type] = files[route];
      const contents = await readFile(path.join(root,'public',file));
      res.writeHead(200,{...headers,'Content-Type':type+'; charset=utf-8'});
      return res.end(contents);
    }
    if (req.method === 'GET' && route === '/health') return json(res,200,{ok:true});
    if (req.method !== 'POST' || !routes.has(route)) return json(res,404,{error:'Not found'});
    if (req.headers['sec-fetch-site'] === 'cross-site' || !String(req.headers['content-type']).startsWith('application/json')) return json(res,403,{error:'Request blocked'});
    if (!configured) return json(res,503,{error:'Mailbox access is not configured. Contact the site administrator.'});
    let b;
    try { b = await readBody(req); } catch { return json(res,400,{error:'Invalid request'}); }
    if (route === '/api/unlock') {
      if (limited('login-global',30,900000)) return json(res,429,{error:'Too many access attempts. Try again in 15 minutes.'});
      const invite = matchInvite(b.invite);
      if (!invite) return json(res,401,{error:'Invalid access code.'});
      const id = digest(invite).toString('hex');
      const current = await saved(id);
      // One active session per approved user; no client-controlled mailbox identifiers.
      for (const [token,s] of sessions) if (s.id === id || s.until <= Date.now()) sessions.delete(token);
      const token = randomBytes(32).toString('hex');
      sessions.set(token,{id,until:Date.now()+12*3600000});
      return json(res,200,{address:current?.address || ''},{'Set-Cookie':cookie(token,43200)});
    }
    const s = session(req);
    if (route === '/api/logout') {
      sessions.delete(sessionId(req));
      return json(res,200,{ok:true},{'Set-Cookie':cookie('',0)});
    }
    if (!s) return json(res,401,{error:'Your session has expired. Enter your access code.'});
    if (limited('user:'+s.id,30,60000) || limited('provider-global',120,60000)) return json(res,429,{error:'Request limit reached. Try again in a minute.'});
    const current = await saved(s.id);
    if (route === '/api/session') return json(res,200,{address:current?.address || ''});
    if (route === '/api/create') {
      if (current?.address) return json(res,200,{address:current.address});
      if (current?.pending) return json(res,409,{error:'Creation is unresolved. Ask the administrator to check the provider dashboard.'});
      // A persistent exclusive reservation prevents duplicate mailbox creation across concurrent requests.
      await mkdir(store,{recursive:true,mode:0o700});
      const file = statePath(s.id);
      try { await writeFile(file,JSON.stringify({pending:true}),{flag:'wx',mode:0o600}); }
      catch(e) { if(e.code==='EEXIST') return json(res,409,{error:'A mailbox already exists or is being created.'}); throw e; }
      const p = await provider('/mailboxes',{count:1,password:'generate',label:'VeltrixMail personal'});
      const m = p?.data?.[0];
      if (!txt(m?.address).includes('@')) throw new Error('Unexpected mailbox response');
      await writeFile(file+'.tmp',JSON.stringify({address:m.address}),{mode:0o600});
      await rename(file+'.tmp',file);
      return json(res,200,{address:m.address});
    }
    if (!current?.address) return json(res,409,{error:'Create your mailbox first.'});
    const items = await inbox(current.address);
    if (route === '/api/inbox') return json(res,200,{messages:items});
    const id = txt(b.id);
    if (!id || !items.some(m=>m.id===id)) return json(res,404,{error:'Message not available in your inbox.'});
    const p = await provider('/messages/'+encodeURIComponent(id));
    const m = object(p?.message || p?.data || p);
    const body = object(m.body);
    return json(res,200,{subject:txt(m.subject)||'(No subject)',sender:sender(m.from||m.sender),text:txt(m.text)||txt(m.text_plain)||txt(m.body_text)||txt(m.textBody)||txt(body.text)||txt(m.body),attachments:Array.isArray(m.attachments)?m.attachments.map(a=>txt(a.filename||a.name)).filter(Boolean):[]});
  } catch { if (!res.headersSent) json(res,502,{error:'Request could not be completed. Contact the administrator.'}); else res.end(); }
});
server.requestTimeout = 20000;
server.headersTimeout = 10000;
server.listen(port,'0.0.0.0',()=>console.log('VeltrixMail running on port '+port));
