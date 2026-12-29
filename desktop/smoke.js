// Runs the real exe on Windows: window opens, page is served, key protection works, sandbox linking and reporting.
'use strict';
const { spawn, execSync } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const D = path.join(os.tmpdir(), 'alrewaq-test'), B = 'http://127.0.0.1:8377', W = ms => new Promise(r => setTimeout(r, ms));
// The published release is older than the build under test, so it must not be fetched here.
const run = x => spawn(path.join(__dirname, '..', 'dist', 'AlrewaqCashier.exe'), [], { env: { ...process.env, ALREWAQ_DATA: D, ALREWAQ_SANDBOX: '1', ALREWAQ_RELEASE: 'http://127.0.0.1:9/none', ...x }, stdio: 'ignore' });
const up = async () => { for (let i = 0; i < 60; i++) { try { return await (await fetch(B + '/api/status')).json(); } catch { await W(250); } } throw new Error('did not start'); };
const post = async (p, b) => { const r = await fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return [r.status, await r.json()]; };
(async () => {
  fs.rmSync(D, { recursive: true, force: true }); let p = run(); console.log('started', await up());
  for (const f of ['/', '/menu.js', '/img/logo-print.png']) { const r = await fetch(B + f); if (r.status !== 200) throw new Error(f + r.status); }
  // Paused test printer: our job must be cancelled, another program's job must stay.
  fs.writeFileSync(path.join(D, 'p.ps1'), '\ufeff' + `$ErrorActionPreference='Stop'
Get-PrinterDriver | % Name
$d=(Get-PrinterDriver | ? Name -match 'PDF|Generic|XPS|OpenXPS' | Select -First 1).Name
if(!$d){Add-PrinterDriver -Name 'Generic / Text Only';$d='Generic / Text Only'}
Add-PrinterPort -Name 'C:\\alrewaq-test.prn'
Add-Printer -Name 'TestPOS' -DriverName $d -PortName 'C:\\alrewaq-test.prn'
$c=Get-CimInstance Win32_Printer -Filter "Name='TestPOS'"
Invoke-CimMethod $c -MethodName SetDefaultPrinter | Out-Null
Invoke-CimMethod $c -MethodName Pause | Out-Null
Add-Type -AssemblyName System.Drawing
foreach($t in 'كاشير الرواق العنابي','other program'){$x=New-Object Drawing.Printing.PrintDocument;$x.PrinterSettings.PrinterName='TestPOS';$x.DocumentName=$t;$x.PrintController=New-Object Drawing.Printing.StandardPrintController;$x.Print()}`);
  console.log(execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${path.join(D, 'p.ps1')}"`).toString());
  const g = async () => { const r = await fetch(B + '/api/printer'); return r.json(); }, g1 = await g(); console.log('printer', JSON.stringify(g1));
  const st = await post('/api/printer-stop', {}); await W(1500); const g2 = await g(); console.log('stop', st, JSON.stringify(g2.jobs));
  if (g1.name !== 'TestPOS' || g1.jobs.length !== 2 || st[1].stopped !== 1 || g2.jobs.length !== 1 || g2.jobs[0].mine) throw new Error('printer check failed');
  await W(9000); console.log('window:', execSync('powershell -NoProfile -Command "Get-CimInstance Win32_Process | ? { $_.CommandLine -match \'--app=http://127.0.0.1:8377\' } | Select -First 1 -Expand Name"').toString().trim());
  execSync(`powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$s=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$b=New-Object Drawing.Bitmap $s.Width,$s.Height;[Drawing.Graphics]::FromImage($b).CopyFromScreen(0,0,0,0,$b.Size);$b.Save('dist\\screen.png');$c=New-Object Drawing.Bitmap $b,800,([int](800*$s.Height/$s.Width));$c.Save('dist\\small.jpg',[Drawing.Imaging.ImageFormat]::Jpeg)"`, { cwd: path.join(__dirname, '..') });
  for (const l of fs.readFileSync(path.join(__dirname, '..', 'dist', 'small.jpg')).toString('base64').match(/.{1,3000}/g)) console.log('SHOT ' + l);
  const seller = { name: 'مطعم تجريبي', vat: '399999999900003', cr: '1010010000', street: 'شارع التجربة', building: '1234', district: 'حي', city: 'الرياض', postal: '12345' };
  const l = await post('/api/link', { seller, otp: '123345', env: 'developer-portal' }); console.log('link', l);
  if (l[0] !== 200) { console.log(fs.readFileSync(path.join(D, 'log.txt'), 'utf8')); process.exitCode = 1; p.kill(); return; }
  const k = JSON.parse(fs.readFileSync(path.join(D, 'link.json'), 'utf8')); if (!k.secret.dpapi) throw new Error('key not protected');
  p.kill(); await W(800); p = run({ ALREWAQ_NO_WINDOW: '1' }); console.log('restarted linked:', (await up()).linked);
  const i = await post('/api/invoice', { uid: 'smoke-0001', lines: [{ n: 'منتو', p: 7, q: 1 }], pay: ['cash'] }); await W(5000); const s = await up(); console.log('invoice', i[0], i[1].no, 'waiting', s.waiting, 'refused', s.refused, s.error); if (i[0] !== 200 || s.waiting || s.refused) process.exitCode = 1; p.kill();
  // Self-install, then two updates from a local stand-in for the release page: a tampered one is refused, a good one is used at the next opening.
  await W(1500);
  const cr = require('crypto'), H = b => cr.createHash('sha256').update(b).digest('hex'), home = path.join(D, 'AlrewaqCashier.exe'), orig = fs.readFileSync(path.join(__dirname, '..', 'dist', 'AlrewaqCashier.exe')), next = Buffer.concat([orig, Buffer.from('next')]);
  if (H(fs.readFileSync(home)) !== H(orig)) throw new Error('not installed\n' + fs.readFileSync(path.join(D, 'log.txt'), 'utf8'));
  console.log('shortcut:', execSync(`powershell -NoProfile -Command "(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Alrewaq Cashier.lnk')).TargetPath"`).toString().trim());
  let digest = H(Buffer.from('other')); const rel = require('http').createServer((q, a) => q.url === '/f' ? a.end(next) : a.end(JSON.stringify({ assets: [{ name: 'AlrewaqCashier.exe', digest: 'sha256:' + digest, browser_download_url: 'http://127.0.0.1:8500/f' }] }))).listen(8500, '127.0.0.1');
  const go = () => spawn(home, [], { env: { ...process.env, ALREWAQ_DATA: D, ALREWAQ_SANDBOX: '1', ALREWAQ_NO_WINDOW: '1', ALREWAQ_RELEASE: 'http://127.0.0.1:8500/r' }, stdio: 'ignore' });
  p = go(); await up(); await W(9000); if (H(fs.readFileSync(home)) !== H(orig)) throw new Error('tampered update accepted'); p.kill(); await W(800);
  digest = H(next); p = go(); await up(); await W(9000); if (H(fs.readFileSync(home)) !== H(next)) throw new Error('update not installed'); if ((await up()).build !== H(orig)) throw new Error('restarted during work');
  const p2 = go(); await W(4000); const z = await up(); console.log('after update: new copy in use', z.build === H(next), 'still linked', z.linked); if (z.build !== H(next) || !z.linked) process.exitCode = 1; p2.kill(); p.kill(); rel.close();
  console.log(fs.readFileSync(path.join(D, 'log.txt'), 'utf8').split('\n').filter(l => /install|updat|replac|shortcut/.test(l)).join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
