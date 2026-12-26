// Runs the real exe on Windows: window opens, page is served, key protection works, sandbox linking and reporting.
'use strict';
const { spawn, execSync } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const D = path.join(os.tmpdir(), 'alrewaq-test'), B = 'http://127.0.0.1:8377', W = ms => new Promise(r => setTimeout(r, ms));
const run = x => spawn(path.join(__dirname, '..', 'dist', 'AlrewaqCashier.exe'), [], { env: { ...process.env, ALREWAQ_DATA: D, ALREWAQ_SANDBOX: '1', ...x }, stdio: 'ignore' });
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
})().catch(e => { console.error(e); process.exit(1); });
