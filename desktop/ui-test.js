// Drives the cashier page in a real browser against the real program and the authority's public sandbox.
// node desktop/ui-test.js   (SHOTS=folder saves screenshots)
'use strict';
const { chromium } = require('playwright'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'cashier-')), PORT = 8399, B = `http://127.0.0.1:${PORT}`, W = ms => new Promise(r => setTimeout(r, ms));
const run = () => spawn(process.execPath, [path.join(__dirname, 'app.js')], { env: { ...process.env, ALREWAQ_DATA: D, ALREWAQ_SANDBOX: '1', ALREWAQ_NO_WINDOW: '1', ALREWAQ_PORT: String(PORT) }, stdio: 'inherit' });
const get = async p => (await fetch(B + p)).json(), up = async () => { for (let i = 0; i < 60; i++) try { return await get('/api/status'); } catch { await W(200); } throw new Error('did not start'); };
const post = async (p, b) => { const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return [r.status, await r.json()]; };
let bad = 0; const ok = (c, m, x = '') => { console.log(c ? 'ok  ' : 'FAIL', m, c ? '' : x); if (!c) bad++; };
const KEY = 'rewaq-pos-1', seller = { name: 'مطعم تجريبي', vat: '399999999900003', cr: '1010010000', street: 'شارع التجربة', building: '1234', district: 'حي', city: 'الرياض', postal: '12345' };
let srv; process.on('exit', () => srv && srv.kill());
(async () => {
  srv = run(); await up(); const br = await chromium.launch(), cx = await br.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, serviceWorkers: 'block' });
  // The sandbox stands in for the real system, so official paths (numbers, VAT totals) are the ones tested.
  let drop = false;
  await cx.route('**/api/**', async r => { const x = await r.fetch(); if (drop && r.request().url().endsWith('/api/invoice')) { drop = false; return r.abort(); } const t = await x.text(); await r.fulfill({ response: x, body: t.replaceAll('"developer-portal"', '"core"') }); });
  await cx.route(/fonts\./, r => r.abort());
  await cx.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  cx.setDefaultTimeout(6000); const p = await cx.newPage(); p.on('pageerror', e => ok(false, 'page error', e.stack));
  const S = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY), tap = (a, i, j) => p.locator(`[data-a="${a}"]${i === undefined ? '' : `[data-i="${i}"]`}${j === undefined ? '' : `[data-j="${j}"]`}`).first().click(), shot = async n => { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); };
  const text = s => p.locator(s).innerText();
  // Data left by the previous version: a closed day with one cancelled invoice.
  await p.goto(B); const old = { menu: null };
  await p.evaluate(([k, seller]) => { const S = { menu: null }, L = [{ n: 'منتو', o: '', p: 7, q: 2 }], tx = { name: seller.name, vat: seller.vat, cr: seller.cr }; const now = Date.now() - 36e5;
    const m = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...(m || {}), menu: m ? m.menu : { cats: ['x'], items: [] }, mv: m ? m.mv : 1, cart: [], held: [], type: 1, seq: 1, day: 2, txNo: 3, days: [{ day: 1, at: now, t: 14, n: 1 }], serial: 3, users: [], refunds: undefined, biz: { ...seller, addr: '', tel: '', trial: false, from: '2020-01-01' }, orders: [
      { id: '1-1', no: 1, serial: 1, day: 1, at: now, type: 1, lines: L, t: 14, pay: 'كاش', card: 0, cash: 14, tx: { ...tx, no: 1 } }, { id: '1-2', no: 2, serial: 2, day: 1, at: now, type: 1, lines: L, t: 14, pay: 'كاش', card: 0, cash: 14, void: true, tx: { ...tx, no: 2 }, cn: { no: 3, at: now } }] })); }, [KEY, seller]);
  await p.reload(); await p.waitForSelector('#pin2'); ok(await p.locator('[data-a=later]').count() === 0, 'official selling needs a manager account'); await W(800);
  let s = await S(); ok(s.orders.length === 0 && s.refunds.length === 0 && s.days[0].rn === 1 && s.days[0].t === 14, 'old closed day moved to the big store', JSON.stringify(s.days)); ok(fs.existsSync(path.join(D, 'backup', 'day-1.json')), 'day copied to disk');
  await shot('setup'); await p.fill('#un', 'أبو فهد'); await p.fill('#pin', '1234'); await p.fill('#pin2', '1234'); await tap('setup'); ok(/سهل/.test(await text('#pinerr')), 'easy PIN refused');
  await p.fill('#pin', '4826'); await p.fill('#pin2', '4826'); await tap('setup'); await p.waitForSelector('.code'); const code = await text('.code'); await shot('code'); await tap('close');
  const l = await post('/api/link', { seller, otp: '123345', env: 'developer-portal', from: 4 }); ok(l[0] === 200, 'linked to the sandbox', JSON.stringify(l)); await p.reload(); await p.waitForSelector('#pin');
  ok(await p.locator('#menu').count() === 0, 'reload asks for the PIN'); await p.fill('#pin', '9999'); await tap('enter'); await W(500); ok(/غلط/.test(await text('#pinerr')), 'wrong PIN refused'); await shot('login');
  for (const k of '4826') await tap('pk', k); await tap('enter'); await p.waitForSelector('#menu'); await shot('sale');
  const sell = async (print) => { await tap('item', 'item-mantoo-unified'); if (await p.locator('dialog[open]').count()) { await tap('step', 0, 1); await tap('step', 0, 1); await tap('step', 0, 1); await tap('add'); } await tap('plus', 0); await tap('pay'); await tap('full'); await p.locator(`[data-a=done]${print ? '[data-i="1"]' : ':not([data-i])'}`).click(); };
  await sell(true); await p.waitForSelector('dialog .paper'); s = await S(); const o = s.orders[0]; ok(o.tx.no === 4 && o.by === 'أبو فهد' && !o.tx.test && /شارع التجربة/.test(o.tx.addr) && !s.pend, 'sale signed, numbered, with name and address', JSON.stringify(o)); ok(await p.evaluate(() => window.printed) === 1 && await p.locator('#print .paper').count() === 2, 'one print job with two copies'); await shot('receipt'); await tap('close');
  // The answer gets lost after signing (power cut): the same sale must come back, not a second one.
  drop = true; await sell(false); await W(500); ok((await S()).pend, 'interrupted sale remembered'); await p.reload(); await p.waitForSelector('#pin'); await W(1500); s = await S(); ok(!s.pend && s.orders.length === 2 && s.orders[1].tx.no === 5 && !s.cart.length, 'interrupted sale completed once', JSON.stringify([s.pend, s.orders.length, s.cart.length]));
  if (await p.locator('dialog[open]').count()) await tap('close');
  await p.fill('#pin', '4826'); await p.keyboard.press('Enter'); await p.waitForSelector('#menu');
  // Partial refund, then the rest.
  await tap('view', 'orders'); await tap('refund', o.id); await tap('rbq', 0, -1); await tap('rbw', 'صنف غلط'); await shot('refund'); await tap('dorefund'); await p.waitForSelector('dialog .paper'); s = await S(); const r = s.refunds[0]; ok(r.cn.no === 6 && r.t === o.t / 2 && r.why === 'صنف غلط' && s.orders[0].back[0] === 1, 'partial refund', JSON.stringify(s.refunds)); ok(/صنف غلط/.test(await text('dialog .paper')) && /000004/.test(await text('dialog .paper')), 'credit note shows reason and original number'); await shot('credit'); await tap('close');
  await tap('refund', o.id); await tap('dorefund'); await p.waitForSelector('dialog .paper'); s = await S(); ok(s.refunds.length === 2 && s.orders[0].void, 'rest refunded'); await tap('close');
  const over = await post('/api/refund', { rid: 'over-refund-1', uid: o.uid, lines: [{ i: 0, q: 1 }], reason: 'x' }); ok(over[0] === 400, 'program refuses refunding more than sold', JSON.stringify(over));
  // An invoice from before linking and from a closed day.
  await p.fill('#q', '1'); await tap('findold'); await p.waitForSelector('dialog [data-a=refund]'); await tap('refund', '1-1'); await tap('dorefund'); await p.waitForSelector('dialog .paper'); s = await S(); ok(s.refunds.length === 3 && s.refunds[2].cn.no === 8 && s.refunds[2].day === 2, 'refund of an old invoice counts today', JSON.stringify(s.refunds[2])); await tap('close');
  ok(JSON.parse(fs.readFileSync(path.join(D, 'backup', 'day-1.json'))).orders[0].back[0] === 2, 'old invoice marked refunded');
  await p.fill('#q', ''); await shot('orders');
  // Employees.
  await tap('view', 'edit'); await shot('admin'); await tap('users'); await p.fill('#un', 'سالم'); await p.fill('#up', '7391'); await tap('uadd', 'c'); await p.waitForFunction(() => /سالم/.test(document.querySelector('dialog').innerText)); await shot('users'); await tap('close');
  await tap('logout'); await p.locator('[data-a=who]', { hasText: 'سالم' }).click(); await p.fill('#pin', '7391'); await tap('enter'); await p.waitForSelector('#menu'); ok(!/الإدارة/.test(await text('nav')), 'cashier has no management page'); await tap('view', 'orders'); ok(await p.locator('[data-a=refund]').count() === 0, 'cashier cannot refund');
  // Day close with drawer count.
  await tap('view', 'report'); await tap('per', 1); await p.waitForSelector('dialog .paper'); const rep = await text('dialog .paper'); await shot('vat'); await tap('close');
  s = await S(); const g = 14 * 2 + s.orders.reduce((a, x) => a + x.t, 0), v = x => Math.round(x * 15 / 115 * 100) / 100, sv = v(14) * 2 + s.orders.reduce((a, x) => a + v(x.t), 0), rv = v(14) * 2 + v(r.t) * 2; ok(rep.includes((sv - rv).toFixed(2)) && rep.includes((g - sv).toFixed(2)), 'VAT report adds up', rep);
  await shot('report'); await tap('endday'); await p.fill('#zf', '100'); await p.fill('#zc', '90'); ok(/ناقص|زايد|مطابق/.test(await text('#zd')), 'drawer difference shown'); await shot('close'); await p.locator('[data-a=closeday][data-i="1"]').click(); await W(1000); s = await S(); ok(s.day === 3 && !s.orders.length && !s.refunds.length && s.days[1].by && s.days[1].counted === 90, 'day closed and stored', JSON.stringify(s.days[1]));
  await tap('view', 'report'); await tap('oldday', 2); await p.waitForSelector('dialog .rec'); ok(await p.locator('dialog .rec').count() === 5, 'closed day opens'); await tap('close');
  // Picking a date shows that date's orders from closed days too.
  await tap('view', 'orders'); ok(await p.locator('#recs .rec').count() === 0, 'open day is empty after closing'); const td = await p.inputValue('#od'); await tap('od', -1); await p.waitForFunction(d => document.querySelector('#od').value < d, td); ok(true, 'previous day'); await p.fill('#od', td); await p.waitForFunction(() => document.querySelectorAll('#recs .rec').length >= 5); ok(true, 'orders by date'); await shot('dates'); await p.fill('#od', '2020-01-05'); await p.waitForFunction(() => /ما فيه طلبات/.test(document.querySelector('#recs').innerText)); ok(true, 'empty date says so'); await tap('od', 0);
  await tap('logout'); await tap('forgot'); await p.fill('#rc', code); await p.fill('#rp', '5937'); await tap('recover'); await p.waitForSelector('#menu'); ok(true, 'recovery code works');
  await tap('view', 'report'); await tap('per', 1); let [d] = await Promise.all([p.waitForEvent('download'), tap('csv')]); const csv = fs.readFileSync(await d.path(), 'utf8'); ok(csv.trim().split('\r\n').length === 9, 'accountant file has every invoice and note', csv); await tap('close');
  await tap('view', 'edit'); await tap('copies'); [d] = await Promise.all([p.waitForEvent('download'), tap('export')]); const copy = JSON.parse(fs.readFileSync(await d.path(), 'utf8')); ok(copy.days.length === 2, 'full copy'); await tap('close'); await tap('logs'); await p.waitForSelector('dialog .rec'); ok(await p.locator('dialog .rec').count() > 5, 'actions log'); await shot('log'); await tap('close');
  let st; for (let i = 0; i < 20; i++) { await W(1000); st = await get('/api/status'); if (!st.waiting) break; } ok(!st.waiting && !st.refused, 'the authority accepted everything', JSON.stringify([st, await get('/api/problems')]));
  // Browser profile lost: menu, users and days come back from disk.
  await W(1500); const c2 = await br.newContext(), p2 = await c2.newPage(); await p2.goto(B); await p2.waitForSelector('.login'); await W(1500); const s2 = await p2.evaluate(k => JSON.parse(localStorage.getItem(k)), KEY); ok(s2 && s2.day === 3 && s2.users.length === 2, 'recovered from the copy on disk'); await c2.close();
  // Old sale that has left memory is still refundable, and a full page of Arabic survives chunked upload.
  const { Store } = require('./store.js'), x = new Store(path.join(D, 'developer-portal')); x.docs.clear(); const f = x.sale(o.uid); ok(f.doc && f.doc.no === 4 && f.refunds.length === 2, 'old sale found on disk'); const big = 'ورق'.repeat(200000); await post('/api/backup', { name: 'day-999', data: { big } }); ok((await post('/api/restore', { name: 'day-999' }))[1].data.big === big, 'long Arabic text kept'); ok((await post('/api/restore', { name: '../link' }))[0] === 400, 'cannot read other files');
  // Broken link data must not fall back to unsigned invoices.
  srv.kill(); await W(500); const lf = path.join(D, 'link.json'), keep = fs.readFileSync(lf); fs.writeFileSync(lf, '{"env":"developer-portal","seller":{},"secret":{"plain":"xx"}}'); srv = run(); await up(); await p.reload(); await p.waitForSelector('#pin'); await W(500); ok((await S()).linked && /موقوف/.test(await text('#alert')), 'broken link stops official selling'); fs.writeFileSync(lf, keep);
  await br.close(); srv.kill(); fs.rmSync(D, { recursive: true, force: true }); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
