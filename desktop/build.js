// Builds AlrewaqCashier.exe on Windows: bundle + web files inside a copy of node.exe.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist'), exe = path.join(out, 'AlrewaqCashier.exe');
(async () => {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
  require('esbuild').buildSync({ entryPoints: [path.join(__dirname, 'app.js')], bundle: true, platform: 'node', target: 'node22', outfile: path.join(out, 'app.js') });
  const assets = Object.fromEntries(require('./files.json').map(f => [f, path.join(root, f)]));
  fs.writeFileSync(path.join(out, 'sea.json'), JSON.stringify({ main: path.join(out, 'app.js'), output: path.join(out, 'app.blob'), disableExperimentalSEAWarning: true, assets }));
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(out, 'sea.json')], { stdio: 'inherit' });
  fs.copyFileSync(process.execPath, exe);
  if (process.env.SIGNTOOL) execFileSync(process.env.SIGNTOOL, ['remove', '/s', exe], { stdio: 'inherit' });
  const { rcedit } = await import('rcedit');
  await rcedit(exe, { icon: path.join(__dirname, 'app.ico'), 'version-string': { ProductName: 'Alrewaq Cashier', FileDescription: 'Alrewaq Cashier', CompanyName: 'Alrewaq Alennaby', OriginalFilename: 'AlrewaqCashier.exe', InternalName: 'AlrewaqCashier' }, 'product-version': '1.1.0', 'file-version': '1.1.0' });
  await require('postject').inject(exe, 'NODE_SEA_BLOB', fs.readFileSync(path.join(out, 'app.blob')), { sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2' });
  // Windows subsystem 2 = no black console window.
  const f = fs.openSync(exe, 'r+'), b = Buffer.alloc(4); fs.readSync(f, b, 0, 4, 0x3c); const at = b.readUInt32LE(0) + 0x5c; fs.readSync(f, b, 0, 2, at); if (b.readUInt16LE(0) !== 3) throw new Error('unexpected subsystem'); fs.writeSync(f, Buffer.from([2, 0]), 0, 2, at); fs.closeSync(f);
  console.log('built', fs.statSync(exe).size);
})().catch(e => { console.error(e); process.exit(1); });
