// The shop computer program: serves the cashier page on this computer only, signs invoices and reports them.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), { spawn, execFile, execFileSync } = require('child_process');
const Z = require('../zatca/zatca.js'), { makeCsr } = require('./csr.js'), { Store } = require('./store.js');
let sea = null; try { sea = require('node:sea'); if (!sea.isSea()) sea = null; } catch { sea = null; }
const WIN = process.platform === 'win32', PORT = +process.env.ALREWAQ_PORT || 8377, HOST = `127.0.0.1:${PORT}`, VERSION = '1.4.1';
const DATA = process.env.ALREWAQ_DATA || path.join(process.env.LOCALAPPDATA || path.join(require('os').homedir(), '.local', 'share'), 'AlrewaqCashier');
const ENVS = process.env.ALREWAQ_SANDBOX ? ['core', 'simulation', 'developer-portal'] : ['core', 'simulation'];
fs.mkdirSync(DATA, { recursive: true });
const log = m => { try { const f = path.join(DATA, 'log.txt'); if (fs.existsSync(f) && fs.statSync(f).size > 2e6) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, new Date().toISOString() + ' ' + m + '\n'); } catch {} };
process.on('uncaughtException', e => { log('crash ' + (e.stack || e)); process.exit(1); });

// Secrets are tied to this Windows user (DPAPI), so a copied file is useless elsewhere.
const dpapi = (op, text) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Security;$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${op}($b,$null,'CurrentUser')))`], { input: text, encoding: 'utf8', windowsHide: true }).trim();
const seal = o => { const b = Buffer.from(JSON.stringify(o)).toString('base64'); return WIN ? { dpapi: dpapi('Protect', b) } : { plain: b }; };
const open = s => JSON.parse(Buffer.from(s.dpapi ? dpapi('Unprotect', s.dpapi) : s.plain, 'base64').toString());

// Installs itself once (with a desktop icon), then keeps itself up to date from our own release page.
// A download is used only if its SHA-256 matches the one GitHub publishes, and it starts at the next opening, never in the middle of a sale.
const HOME = path.join(DATA, 'AlrewaqCashier.exe'), RELEASE = process.env.ALREWAQ_RELEASE || 'https://api.github.com/repos/abdullahka7575-cell/Alrewaq-cashier/releases/tags/windows';
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), SELF = WIN && sea, BUILD = SELF ? sha(fs.readFileSync(process.execPath)) : 'dev';
const swap = f => { const old = HOME + '.' + Date.now() + '.old'; if (fs.existsSync(HOME)) fs.renameSync(HOME, old); try { fs.renameSync(f, HOME); } catch (e) { if (fs.existsSync(old)) fs.renameSync(old, HOME); throw e; } };
function install() {
  if (!SELF) return;
  for (const f of fs.readdirSync(DATA)) if (/^AlrewaqCashier\.exe\.(\d+\.old|new)$/.test(f)) try { fs.unlinkSync(path.join(DATA, f)); } catch {}
  if (process.execPath.toLowerCase() === HOME.toLowerCase()) return;
  try {
    if (!fs.existsSync(HOME) || sha(fs.readFileSync(HOME)) !== BUILD) { fs.copyFileSync(process.execPath, HOME + '.new'); swap(HOME + '.new'); }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Alrewaq Cashier.lnk'));$s.TargetPath=$env:ALREWAQ_HOME;$s.Save()"], { windowsHide: true, env: { ...process.env, ALREWAQ_HOME: HOME } }, e => log(e ? 'shortcut ' + e.message : 'installed'));
  } catch (e) { log('install ' + e.message); }
}
async function update() {
  if (!SELF) return;
  try {
    const get = async (u, ms) => { const r = await fetch(u, { headers: { 'User-Agent': 'cashier' }, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r; };
    const a = (await (await get(RELEASE, 20000)).json()).assets.find(x => x.name === 'AlrewaqCashier.exe'), want = /^sha256:([0-9a-f]{64})$/.exec(a.digest || '')[1];
    if (fs.existsSync(HOME) && sha(fs.readFileSync(HOME)) === want) return;
    const b = Buffer.from(await (await get(a.browser_download_url, 900000)).arrayBuffer()); if (sha(b) !== want) throw new Error('wrong file');
    fs.writeFileSync(HOME + '.new', b); swap(HOME + '.new'); log('updated, used at next opening');
  } catch (e) { log('update ' + e.message); }
}
const LINK = path.join(DATA, 'link.json');
const saveFile = (f, t) => { const h = fs.openSync(f + '.tmp', 'w'); try { fs.writeFileSync(h, t); fs.fsyncSync(h); } finally { fs.closeSync(h); } fs.renameSync(f + '.tmp', f); };
let link = null, store = null, sendErr = '', drift = 0;
function loadLink() { if (!fs.existsSync(LINK)) return; try { const l = JSON.parse(fs.readFileSync(LINK, 'utf8')); link = { env: l.env, seller: l.seller, at: l.at, ...open(l.secret) }; store = new Store(path.join(DATA, link.env)); } catch (e) { link = null; store = null; sendErr = 'ما قدر البرنامج يفتح بيانات الربط على هذا الجهاز'; log('link load ' + e.message); } }

const status = () => ({ app: 'alrewaq', version: VERSION, build: BUILD, linked: !!link, broken: !link && fs.existsSync(LINK), env: link && link.env, seller: link && { name: link.seller.name, vat: link.seller.vat }, waiting: store ? store.count('wait') : 0, refused: store ? store.count('refused') : 0, error: sendErr, oldest: store && store.count('wait') ? store.waiting()[0].at : 0, drift, validTo: link && Z.certInfo(link.active.cert).validTo });
class Bad extends Error {}
const need = (ok, m) => { if (!ok) throw new Bad(m); };

async function doLink({ seller: s, otp, env, from }) {
  need(ENVS.includes(env), 'اختر نوع الربط'); need(/^\d{6}$/.test(otp || ''), 'رمز الربط لازم يكون 6 أرقام');
  for (const [k, m] of [['name', 'اسم المنشأة'], ['cr', 'السجل التجاري'], ['street', 'الشارع'], ['district', 'الحي'], ['city', 'المدينة']]) need(String(s[k] || '').trim(), 'اكتب ' + m);
  need(/^3\d{13}3$/.test(s.vat || ''), 'الرقم الضريبي لازم يكون 15 رقم، يبدأ بـ3 وينتهي بـ3'); need(/^\d{10}$/.test(s.cr), 'السجل التجاري لازم يكون 10 أرقام'); need(/^\d{4}$/.test(s.building || ''), 'رقم المبنى لازم يكون 4 أرقام'); need(/^\d{5}$/.test(s.postal || ''), 'الرمز البريدي لازم يكون 5 أرقام');
  need(Buffer.byteLength(s.name) <= 255, 'اسم المنشأة طويل');
  if (link && store) need(!store.count('wait'), 'فيه فواتير تنتظر الإرسال. انتظر لين تنرسل وبعدها أعد الربط');
  const seller = Object.fromEntries(['name', 'vat', 'cr', 'street', 'building', 'district', 'city', 'postal'].map(k => [k, String(s[k]).trim()]));
  const { csr, key } = makeCsr({ name: seller.name, vat: seller.vat, branch: seller.name, unit: 'POS-1', serial: `1-Alrewaq|2-Cashier|3-${crypto.randomUUID()}`, address: `${seller.building} ${seller.street}` }, env);
  const A = Z.api(env); let cc;
  try { cc = await A.register(csr, otp); } catch (e) { log('register ' + e.message); throw new Bad(/fetch|timeout|network/i.test(e.message) ? 'ما قدرت أوصل لنظام الهيئة. تأكد من النت' : 'الهيئة ما قبلت الرمز أو البيانات. طلّع رمز جديد وتأكد من الرقم الضريبي'); }
  // The authority wants one sample of each document before it activates the device.
  const base = { at: Date.now() - 5000, pay: ['cash'], lines: [{ n: 'فاتورة فحص', p: 1, q: 1 }] }, ref = { no: '1', reason: 'فحص' }; let pih = Z.FIRST_PIH, icv = 1;
  for (const extra of [{}, { refund: ref }, { debit: ref }]) { const d = Z.sign({ ...base, ...extra, no: String(icv), uuid: crypto.randomUUID(), icv, pih }, seller, key, cc.cert), r = await A.check(d, cc); if (r.status !== 200 && r.status !== 202) { log('check ' + r.status + ' ' + JSON.stringify(r.data)); throw new Bad('فاتورة الفحص انرفضت من الهيئة. صوّر لي هذي الرسالة: ' + ((r.data.validationResults || {}).errorMessages || []).map(m => m.code).join(', ')); } pih = d.hash; icv++; }
  let active; try { active = await A.activate(cc); } catch (e) { log('activate ' + e.message); throw new Bad('الهيئة ما فعّلت الجهاز. طلّع رمز جديد وجرّب مرة ثانية'); }
  saveFile(LINK, JSON.stringify({ env, seller, at: Date.now(), secret: seal({ key, active }) })); loadLink(); need(link, sendErr);
  if (Number.isInteger(from) && from > store.next) store.append({ t: 'from', no: from });
  sendErr = ''; log('linked ' + env); return status();
}

const out = d => ({ env: link.env, no: d.no, qr: d.qr, at: d.at, seller: { name: link.seller.name, vat: link.seller.vat, cr: link.seller.cr } });
function issue(id, body) {
  need(link, 'الكاشير غير مربوط بالهيئة'); const old = store.docs.get(id); if (old) return out(old);
  const no = store.next, uuid = crypto.randomUUID(), at = Date.now(), doc = { ...body, no: String(no).padStart(6, '0'), uuid, at, icv: store.icv + 1, pih: store.pih || Z.FIRST_PIH };
  const s = Z.sign(doc, link.seller, link.key, link.active.cert);
  const d = store.add({ id, no, uuid, at, icv: doc.icv, hash: s.hash, qr: s.qr, total: s.total, vat: s.vat, lines: body.lines, pay: body.pay, ...(body.ref ? { ref: body.ref, why: body.refund.reason } : {}) }, s.xml); setTimeout(send, 50); return out(d);
}
function invoice(b) {
  need(ID.test(b.uid || '') && Array.isArray(b.lines) && b.lines.length && b.lines.length < 500, 'بيانات الفاتورة ناقصة');
  const lines = b.lines.map(l => { need(typeof l.n === 'string' && l.p > 0 && l.p < 1e6 && Number.isInteger(l.q) && l.q > 0 && l.q < 1e5, 'صنف سعره أو عدده غير صحيح'); return { n: l.n.slice(0, 900), p: l.p, q: l.q }; });
  return issue('s-' + b.uid, { lines, pay: payOf(b.pay) });
}
const ID = /^[\w-]{8,64}$/, payOf = p => (Array.isArray(p) ? p : []).filter(x => x === 'cash' || x === 'card');
/** Credit note for all or part of a sale. b.lines = [{ i, q }] picks lines by position; b.orig describes a sale made before linking. */
function refund(b) {
  need(link, 'الكاشير غير مربوط بالهيئة'); need(ID.test(b.rid || ''), 'بيانات المرتجع ناقصة');
  const old = store.docs.get('r-' + b.rid); if (old) return out(old);
  let doc, ref = b.uid; const p = b.orig;
  if (p) { need(Number.isInteger(p.no) && p.no > 0 && p.no < store.next && Array.isArray(p.lines) && p.lines.length && p.lines.every(l => typeof l.n === 'string' && l.p > 0 && l.p < 1e6 && Number.isInteger(l.q) && l.q > 0), 'بيانات الفاتورة الأصلية ناقصة'); doc = p; ref = 'before-link-' + p.no; }
  else need(ID.test(ref || ''), 'بيانات المرتجع ناقصة');
  const s = store.sale(ref); doc = doc || s.doc; need(doc, 'ما لقيت الفاتورة الأصلية');
  need(Array.isArray(b.lines) && b.lines.length && new Set(b.lines.map(l => l.i)).size === b.lines.length, 'اختر الأصناف المرتجعة');
  const done = i => s.refunds.reduce((a, r) => a + r.lines.reduce((c, l, k) => c + ((l.i ?? k) === i ? l.q : 0), 0), 0);
  const lines = b.lines.map(({ i, q }) => { const l = doc.lines[i]; need(l && Number.isInteger(q) && q > 0 && q <= l.q - done(i), 'العدد المرتجع أكثر من الباقي في الفاتورة'); return { n: l.n, p: l.p, q, i }; });
  const pay = payOf(b.pay), reason = String(b.reason || '').trim().slice(0, 200); need(reason, 'اكتب سبب المرتجع');
  return issue('r-' + b.rid, { lines, pay: pay.length ? pay : doc.pay, ref, refund: { no: String(doc.no).padStart(6, '0'), reason } });
}
/** Lets the page finish a sale or refund that was signed just before a crash. */
function find({ id }) { const d = store && store.docs.get(String(id)); return d ? out(d) : {}; }
const problems = () => store ? [...store.docs.values()].filter(d => d.status === 'refused').map(d => ({ no: d.no, at: d.at, total: d.total, note: d.note })) : [];

// Copies of the cashier page's own data (menu, orders, closed days), so a broken browser profile loses nothing.
const SAFE = path.join(DATA, 'backup'), copyName = n => { need(/^(state|day-\d{1,6})$/.test(n || ''), 'اسم غير صحيح'); return path.join(SAFE, n + '.json'); };
function backup({ name, data }) {
  const f = copyName(name), t = JSON.stringify(data); need(data && typeof data === 'object', 'بيانات ناقصة'); fs.mkdirSync(SAFE, { recursive: true });
  // First save of each day keeps the previous copy under its date, for the last 30 days of use.
  if (name === 'state' && fs.existsSync(f)) { const day = path.join(SAFE, 'old-' + new Date().toISOString().slice(0, 10) + '.json'); if (!fs.existsSync(day)) { fs.copyFileSync(f, day); for (const x of fs.readdirSync(SAFE).filter(x => x.startsWith('old-')).sort().slice(0, -30)) fs.unlinkSync(path.join(SAFE, x)); } }
  saveFile(f, t); return { ok: true };
}
const restore = ({ name }) => { const f = copyName(name); return { data: fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null }; };
const audit = ({ by, what }) => { fs.appendFileSync(path.join(DATA, 'audit.jsonl'), JSON.stringify({ at: new Date().toISOString(), by: String(by || '').slice(0, 60), what: String(what || '').slice(0, 300) }) + '\n'); return { ok: true }; };

// Reports waiting invoices in order. Without internet they stay in the log and go out later.
let busy = false;
async function send() {
  if (busy || !link) return; busy = true;
  try { const L = link, S = store, A = Z.api(L.env);
    for (const d of S.waiting()) {
      const xml = fs.readFileSync(S.xmlPath(d), 'utf8'); let r;
      try { r = await A.report({ xml, hash: d.hash, uuid: d.uuid }, L.active); } catch (e) { sendErr = 'ما فيه اتصال بالهيئة. الفواتير محفوظة وبتنرسل لحالها'; break; }
      if (r.date) { const m = Math.round((Date.now() - r.date) / 60000); drift = Math.abs(m) > 5 ? m : 0; }
      if (r.status === 202) log('warning ' + d.no + ' ' + JSON.stringify(r.data).slice(0, 2000));
      if (r.status === 200 || r.status === 202 || r.status === 409) { S.status(d.id, 'sent'); sendErr = ''; }
      else if (r.status === 400) { const c = ((r.data.validationResults || {}).errorMessages || []).map(m => m.code).join(', '); S.status(d.id, 'refused', c); log('refused ' + d.no + ' ' + JSON.stringify(r.data).slice(0, 2000)); }
      else { sendErr = r.status === 401 ? 'الهيئة ما قبلت شهادة الجهاز. لازم تعيد الربط' : 'نظام الهيئة ما رد. بنحاول مرة ثانية'; log('report ' + r.status); break; }
    }
  } catch (e) { log('send ' + e.message); } finally { busy = false; }
}

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', webmanifest: 'application/manifest+json' };
const FILES = require('./files.json');

// Printer check and stop button. Only print jobs sent by this program are ever cancelled.
const DOC = 'كاشير الرواق العنابي';
const ps = body => new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='Stop';$n=(Get-CimInstance Win32_Printer -Filter 'Default=TRUE').Name;` + body, 'utf16le').toString('base64')], { windowsHide: true, timeout: 20000, encoding: 'utf8' }, (e, o) => e ? no(e) : ok(o.trim())));
const MINE = `@(Get-PrintJob -PrinterName $n | ? { $_.DocumentName -like '*${DOC}*' })`;
async function printer() {
  if (!WIN) throw new Bad('فحص الطابعة يشتغل على الويندوز بس');
  const o = await ps(`if(!$n){'{}';exit};Add-Type -AssemblyName System.Drawing;$c=Get-CimInstance Win32_Printer -Filter 'Default=TRUE';$s=New-Object Drawing.Printing.PrinterSettings;$p=$s.DefaultPageSettings.PaperSize;$j=@(Get-PrintJob -PrinterName $n | Select -First 20 | %{@{id=$_.Id;mine=($_.DocumentName -like '*${DOC}*');pages=$_.TotalPages;printed=$_.PagesPrinted;state=[string]$_.JobStatus;size=$_.Size}});ConvertTo-Json -Depth 4 -Compress @{name=$n;driver=$c.DriverName;port=$c.PortName;offline=$c.WorkOffline;paper=$p.PaperName;w=[int]($p.Width*0.254);h=[int]($p.Height*0.254);jobs=$j}`);
  log('printer ' + o); return JSON.parse(o);
}
async function printerStop() {
  if (!WIN) throw new Bad('وقف الطباعة يشتغل على الويندوز بس');
  const o = await ps(`$k=0;if($n){${MINE} | %{ Remove-PrintJob -PrinterName $n -ID $_.Id; $k++ }};$k`);
  log('printer stop ' + o); return { stopped: +o };
}
const asset = f => sea ? Buffer.from(sea.getAsset(f)) : fs.readFileSync(path.join(__dirname, '..', f));
const API = { 'POST /api/link': doLink, 'POST /api/invoice': invoice, 'POST /api/refund': refund, 'POST /api/find': find, 'GET /api/problems': problems, 'POST /api/backup': backup, 'POST /api/restore': restore, 'POST /api/log': audit, 'GET /api/status': status, 'GET /api/printer': printer, 'POST /api/printer-stop': printerStop, 'POST /api/quit': () => { setTimeout(() => process.exit(0), 200); return { ok: true }; } };
const server = http.createServer(async (q, a) => {
  const json = (c, o) => { a.writeHead(c, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); a.end(JSON.stringify(o)); };
  // Only our own page may talk to us: blocks other sites and DNS tricks.
  if (q.headers.host !== HOST || (q.headers.origin && q.headers.origin !== 'http://' + HOST)) return json(403, { error: 'forbidden' });
  const p = decodeURIComponent(q.url.split('?')[0]), h = API[q.method + ' ' + p];
  try {
    if (h) { let b = {}; if (q.method === 'POST') { if (!/^application\/json/.test(q.headers['content-type'] || '')) return json(415, { error: 'json only' }); const t = [], max = p === '/api/backup' ? 5e7 : 1e6; let n = 0; for await (const c of q) { t.push(c); n += c.length; if (n > max) return json(413, { error: 'too big' }); } b = JSON.parse(Buffer.concat(t).toString('utf8') || '{}'); } return json(200, await h(b)); }
    const f = p === '/' ? 'index.html' : p.slice(1); if (q.method !== 'GET' || !FILES.includes(f)) return json(404, { error: 'not found' });
    a.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); a.end(asset(f));
  } catch (e) { if (!(e instanceof Bad)) log(p + ' ' + (e.stack || e)); json(e instanceof Bad ? 400 : 500, { error: e instanceof Bad ? e.message : 'صار خطأ في البرنامج، جرّب مرة ثانية' }); }
});
function show() {
  if (process.env.ALREWAQ_NO_WINDOW) return; const url = `http://${HOST}/`; if (!WIN) return console.log(url);
  const dirs = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean), exe = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe'].flatMap(x => dirs.map(d => path.join(d, x))).find(f => fs.existsSync(f));
  // kiosk-printing sends the receipt straight to the default printer, without a dialog.
  if (exe) spawn(exe, ['--app=' + url, '--start-maximized', '--start-fullscreen', '--kiosk-printing', '--no-first-run', '--disable-features=Translate,msEdgeTranslate', '--no-default-browser-check', '--user-data-dir=' + path.join(DATA, 'window')], { detached: true, stdio: 'ignore' }).unref(); else spawn('cmd.exe', ['/c', 'start', '', url], { windowsHide: true });
}
// A newer download takes over from an older copy that is still running.
let took = 0;
server.on('error', async e => {
  if (e.code !== 'EADDRINUSE') throw e;
  let v = null; try { v = (await (await fetch(`http://${HOST}/api/status`)).json()); } catch {}
  if (took < 20 && (took || (v && v.app === 'alrewaq' && (v.version !== VERSION || v.build !== BUILD)))) {
    if (!took++) { log('replacing ' + v.version); try { await fetch(`http://${HOST}/api/quit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); } catch {} }
    return setTimeout(() => server.listen(PORT, '127.0.0.1'), 300);
  }
  show(); setTimeout(() => process.exit(0), 1500);
});
server.listen(PORT, '127.0.0.1');
server.on('listening', () => { log('start ' + VERSION); loadLink(); show(); send(); setInterval(send, 60000); install(); setTimeout(update, 5000); setInterval(update, 6 * 3600e3); });
