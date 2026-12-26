// Key pair and certificate request (PKCS#10) in the shape the tax authority asks for. No dependencies.
'use strict';
const crypto = require('crypto');
const tlv = (tag, ...c) => { const b = Buffer.concat(c.map(x => Buffer.isBuffer(x) ? x : Buffer.from(x))), n = b.length; const len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]; return Buffer.concat([Buffer.from([tag, ...len]), b]); };
const seq = (...c) => tlv(0x30, ...c), set = (...c) => tlv(0x31, ...c), utf8 = s => tlv(0x0c, s), printable = s => tlv(0x13, s);
const oid = s => { const p = s.split('.').map(Number), out = [p[0] * 40 + p[1]]; for (let v of p.slice(2)) { const b = [v & 127]; while ((v = Math.floor(v / 128))) b.unshift((v & 127) | 128); out.push(...b); } return tlv(6, Buffer.from(out)); };
const rdn = (o, v) => set(seq(oid(o), v));
const TEMPLATE = { core: 'ZATCA-Code-Signing', simulation: 'PREZATCA-Code-Signing', 'developer-portal': 'TSTZATCA-Code-Signing' };

/** b: name, vat, branch, address, serial (1-..|2-..|3-..). 0100 = simplified invoices only. */
function makeCsr(b, env) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
  const subject = seq(rdn('2.5.4.6', printable('SA')), rdn('2.5.4.11', utf8(b.branch)), rdn('2.5.4.10', utf8(b.name)), rdn('2.5.4.3', utf8(b.unit)));
  const dir = seq(rdn('2.5.4.4', utf8(b.serial)), rdn('0.9.2342.19200300.100.1.1', utf8(b.vat)), rdn('2.5.4.12', utf8('0100')), rdn('2.5.4.26', utf8(b.address)), rdn('2.5.4.15', utf8('Food')));
  const ext = seq(seq(oid('1.3.6.1.4.1.311.20.2'), tlv(4, printable(TEMPLATE[env]))), seq(oid('2.5.29.17'), tlv(4, seq(tlv(0xa4, dir)))));
  const info = seq(tlv(2, Buffer.from([0])), subject, publicKey.export({ type: 'spki', format: 'der' }), tlv(0xa0, seq(oid('1.2.840.113549.1.9.14'), set(ext))));
  const sig = crypto.sign('sha256', info, privateKey), der = seq(info, seq(oid('1.2.840.10045.4.3.2')), tlv(3, Buffer.from([0]), sig));
  return { csr: `-----BEGIN CERTIFICATE REQUEST-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE REQUEST-----\n`, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
}
module.exports = { makeCsr };
