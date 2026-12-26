// Runs against the authority's public sandbox with dummy company data. Needs openssl.
// node zatca/sandbox-test.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const Z = require('./zatca.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zatca-'));
const seller = { name: 'مطعم تجريبي', vat: '399999999900003', cr: '1010010000', street: 'شارع التجربة', building: '1234', district: 'حي التجربة', city: 'الرياض', postal: '12345' };
fs.writeFileSync(dir + '/c.cnf', `oid_section=OIDS
[OIDS]
certificateTemplateName=1.3.6.1.4.1.311.20.2
[req]
prompt=no
utf8=yes
string_mask=utf8only
req_extensions=v3
distinguished_name=dn
[dn]
C=SA
OU=Test Branch
O=Test Company
CN=TST-POS-1
[v3]
certificateTemplateName=ASN1:PRINTABLESTRING:TSTZATCA-Code-Signing
subjectAltName=dirName:alt
[alt]
SN=1-TST|2-TST|3-${crypto.randomUUID()}
UID=${seller.vat}
title=0100
registeredAddress=RRRD2929
businessCategory=Food
`);
execFileSync('openssl', ['ecparam', '-name', 'secp256k1', '-genkey', '-noout', '-out', dir + '/k.pem']);
execFileSync('openssl', ['req', '-new', '-sha256', '-key', dir + '/k.pem', '-config', dir + '/c.cnf', '-out', dir + '/c.pem']);
const key = fs.readFileSync(dir + '/k.pem', 'utf8'), csr = fs.readFileSync(dir + '/c.pem', 'utf8'), show = r => { const v = r.data.validationResults || r.data; return { http: r.status, result: r.data.reportingStatus || v.status, errors: (v.errorMessages || []).map(m => m.code + ': ' + m.message), warnings: (v.warningMessages || []).map(m => m.code + ': ' + m.message), ...(v.status ? {} : { raw: r.data }) }; };
(async () => {
  const A = Z.api('developer-portal'), cc = await A.register(csr, '123345');
  const sale = { no: '000001', uuid: crypto.randomUUID(), at: Date.now() - 60000, icv: 1, pay: ['cash', 'card'], lines: [{ n: 'بوكس العائلة', p: 59, q: 1 }, { n: 'ورق عنب', p: 30, q: 2 }, { n: 'منتو', p: 7, q: 3 }] };
  const s1 = Z.sign(sale, seller, key, cc.cert), refund = { ...sale, no: '000002', uuid: crypto.randomUUID(), icv: 2, pih: s1.hash, refund: { no: '000001', reason: 'إلغاء الطلب' } }, s2 = Z.sign(refund, seller, key, cc.cert);
  const [r1, r2] = await Promise.all([A.check(s1, cc), A.check(s2, cc)]);
  console.log('sale', show(r1)); console.log('credit note', show(r2));
  // The check must also refuse a changed invoice, otherwise a pass means nothing.
  const bad = { ...s1, xml: s1.xml.replace('<cbc:PayableAmount currencyID="SAR">140.00', '<cbc:PayableAmount currencyID="SAR">10.00') };
  if (bad.xml === s1.xml) throw new Error('tamper did not apply');
  console.log('changed invoice', show(await A.check(bad, cc)));
  const crt = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).equals(Z.certInfo(cc.cert).publicKey);
  console.log('certificate belongs to our key:', crt);
  // 40 random orders: rounding must hold for every mix of prices.
  let icv = 3, pih = s2.hash, failed = 0; const docs = [];
  for (let k = 0; k < 40; k++) { const lines = Array.from({ length: 1 + crypto.randomInt(5) }, () => ({ n: 'صنف', p: crypto.randomInt(1, 100) + (k % 4 ? 0 : 0.5), q: crypto.randomInt(1, 8) })); const s = Z.sign({ no: String(icv).padStart(6, '0'), uuid: crypto.randomUUID(), at: Date.now() - 1000, icv: icv++, pih, pay: ['card'], lines }, seller, key, cc.cert); pih = s.hash; docs.push([s, lines]); }
  for (let k = 0; k < docs.length; k += 5) for (const [r, [, l]] of await Promise.all(docs.slice(k, k + 5).map(async d => [show(await A.check(d[0], cc)), d]))) if (r.http !== 200 || r.errors.length || r.warnings.length) { failed++; console.log(JSON.stringify(l), r); }
  console.log('random orders refused or warned:', failed, 'of', docs.length);
  const pc = await A.activate(cc); console.log('production certificate issued:', !!pc.cert);
  console.log('report', show(await A.report(Z.sign({ ...sale, uuid: crypto.randomUUID() }, seller, key, pc.cert), pc)));
  if (process.env.SAVE) fs.writeFileSync(process.env.SAVE, s1.xml);
  fs.rmSync(dir, { recursive: true });
})().catch(e => { console.error(e.message); process.exit(1); });
