// Saudi e-invoicing (ZATCA phase 2) for simplified invoices and credit notes. No dependencies.
// Signing layout follows zatca-xml-js (MIT, github.com/wes4m/zatca-xml-js).
// Amounts are kept in halalas (integers); prices are VAT inclusive at 15%.
'use strict';
const crypto = require('crypto');
const FIRST_PIH = 'NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const h2 = h => (h / 100).toFixed(2);
const sha = (d, enc) => crypto.createHash('sha256').update(d).digest(enc);
const vatOf = gross => Math.round(gross * 15 / 115);

/** Riyadh local time, the same text in the XML and in the QR. */
function stamp(at) {
  const iso = new Date(at + 3 * 3600e3).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

/** Net and VAT per line so that lines add up exactly to the invoice totals. */
function amounts(lines) {
  const gross = lines.map(l => Math.round(l.p * 100) * l.q), total = gross.reduce((a, b) => a + b, 0);
  const vat = vatOf(total), net = total - vat, nets = gross.map(g => g - vatOf(g));
  let diff = net - nets.reduce((a, b) => a + b, 0);
  const order = gross.map((g, i) => i).sort((a, b) => gross[b] - gross[a]);
  for (let k = 0; diff; k = (k + 1) % order.length) { const s = Math.sign(diff); nets[order[k]] += s; diff -= s; }
  return { total, vat, net, nets, gross };
}

function party(b) {
  return `<cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="${/^7/.test(b.cr) ? '700' : 'CRN'}">${esc(b.cr)}</cbc:ID></cac:PartyIdentification><cac:PostalAddress><cbc:StreetName>${esc(b.street)}</cbc:StreetName><cbc:BuildingNumber>${esc(b.building)}</cbc:BuildingNumber><cbc:CitySubdivisionName>${esc(b.district)}</cbc:CitySubdivisionName><cbc:CityName>${esc(b.city)}</cbc:CityName><cbc:PostalZone>${esc(b.postal)}</cbc:PostalZone><cac:Country><cbc:IdentificationCode>SA</cbc:IdentificationCode></cac:Country></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${esc(b.vat)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${esc(b.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty><cac:AccountingCustomerParty></cac:AccountingCustomerParty>`;
}

const PAY = { cash: '10', card: '48' };
const sar = (tag, h) => `<cbc:${tag} currencyID="SAR">${h2(h)}</cbc:${tag}>`;
const CAT = (tag, extra = '') => `<cac:${tag}><cbc:ID>S</cbc:ID><cbc:Percent>15.00</cbc:Percent>${extra}<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:${tag}>`;

/** Canonical (C14N) XML split in parts, so the hash and the final file come from the same text. */
function build(doc, seller) {
  const { date, time } = stamp(doc.at), a = amounts(doc.lines), ref = doc.refund || doc.debit;
  const root = '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">';
  const head = `<cbc:ProfileID>reporting:1.0</cbc:ProfileID><cbc:ID>${esc(doc.no)}</cbc:ID><cbc:UUID>${doc.uuid}</cbc:UUID><cbc:IssueDate>${date}</cbc:IssueDate><cbc:IssueTime>${time}</cbc:IssueTime><cbc:InvoiceTypeCode name="0200000">${doc.refund ? 381 : doc.debit ? 383 : 388}</cbc:InvoiceTypeCode><cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode><cbc:TaxCurrencyCode>SAR</cbc:TaxCurrencyCode>${ref ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(ref.no)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : ''}<cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${doc.icv}</cbc:UUID></cac:AdditionalDocumentReference><cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${doc.pih || FIRST_PIH}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  const means = (doc.pay && doc.pay.length ? doc.pay : ['cash']).map(p => `<cac:PaymentMeans><cbc:PaymentMeansCode>${PAY[p]}</cbc:PaymentMeansCode>${ref ? `<cbc:InstructionNote>${esc(ref.reason)}</cbc:InstructionNote>` : ''}</cac:PaymentMeans>`).join('');
  const totals = `<cac:TaxTotal>${sar('TaxAmount', a.vat)}</cac:TaxTotal><cac:TaxTotal>${sar('TaxAmount', a.vat)}<cac:TaxSubtotal>${sar('TaxableAmount', a.net)}${sar('TaxAmount', a.vat)}${CAT('TaxCategory')}</cac:TaxSubtotal></cac:TaxTotal><cac:LegalMonetaryTotal>${sar('LineExtensionAmount', a.net)}${sar('TaxExclusiveAmount', a.net)}${sar('TaxInclusiveAmount', a.total)}${sar('AllowanceTotalAmount', 0)}${sar('PrepaidAmount', 0)}${sar('PayableAmount', a.total)}</cac:LegalMonetaryTotal>`;
  const lines = doc.lines.map((l, i) => { const n = a.nets[i], v = a.gross[i] - n;
    return `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="PCE">${l.q}</cbc:InvoicedQuantity>${sar('LineExtensionAmount', n)}<cac:TaxTotal>${sar('TaxAmount', v)}${sar('RoundingAmount', n + v)}</cac:TaxTotal><cac:Item><cbc:Name>${esc(l.n)}</cbc:Name>${CAT('ClassifiedTaxCategory')}</cac:Item><cac:Price><cbc:PriceAmount currencyID="SAR">${+(n / 100 / l.q).toFixed(8)}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`; }).join('');
  return { root, head, rest: party(seller) + means + totals + lines + '</Invoice>', a, date, time };
}

/** Reads the certificate body (base64 text) that the authority issues. */
function certInfo(cert) {
  const der = Buffer.from(cert, 'base64'), x = new crypto.X509Certificate(der);
  // Certificate ::= SEQUENCE { tbs, algorithm, BIT STRING signature }
  const read = o => { let n = der[o + 1], h = 2; if (n & 128) { const k = n & 127; n = 0; for (let i = 0; i < k; i++) n = n * 256 + der[o + 2 + i]; h += k; } return { start: o + h, end: o + h + n }; };
  const tbs = read(read(0).start), alg = read(tbs.end), sig = read(alg.end);
  return { hash: Buffer.from(sha(cert, 'hex')).toString('base64'), issuer: x.issuer.split('\n').reverse().join(', '), serial: BigInt('0x' + x.serialNumber).toString(), publicKey: x.publicKey.export({ type: 'spki', format: 'der' }), signature: der.subarray(sig.start + 1, sig.end), validTo: x.validTo };
}

function tlv(values) {
  return Buffer.concat(values.map((v, i) => { const b = Buffer.from(v); if (b.length > 255) throw new Error('QR field too long'); return Buffer.concat([Buffer.from([i + 1, b.length]), b]); })).toString('base64');
}

function signedProps(time, c, forHash) {
  const ns = forHash ? ' xmlns:ds="http://www.w3.org/2000/09/xmldsig#"' : '', p = n => '\n' + ' '.repeat(n);
  return `<xades:SignedProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Id="xadesSignedProperties">${p(36)}<xades:SignedSignatureProperties>${p(40)}<xades:SigningTime>${time}</xades:SigningTime>${p(40)}<xades:SigningCertificate>${p(44)}<xades:Cert>${p(48)}<xades:CertDigest>${p(52)}<ds:DigestMethod${ns} Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>${p(52)}<ds:DigestValue${ns}>${c.hash}</ds:DigestValue>${p(48)}</xades:CertDigest>${p(48)}<xades:IssuerSerial>${p(52)}<ds:X509IssuerName${ns}>${esc(c.issuer)}</ds:X509IssuerName>${p(52)}<ds:X509SerialNumber${ns}>${c.serial}</ds:X509SerialNumber>${p(48)}</xades:IssuerSerial>${p(44)}</xades:Cert>${p(40)}</xades:SigningCertificate>${p(36)}</xades:SignedSignatureProperties>${p(32)}</xades:SignedProperties>`;
}

/** Signs one invoice or credit note. key: PEM private key, cert: base64 certificate body. */
function sign(doc, seller, key, cert) {
  const x = build(doc, seller), c = certInfo(cert), hashBytes = sha(x.root + x.head + x.rest), hash = hashBytes.toString('base64');
  const signature = crypto.createSign('sha256').update(hashBytes).sign(key).toString('base64');
  const qr = tlv([seller.name, seller.vat, `${x.date}T${x.time}`, h2(x.a.total), h2(x.a.vat), hash, signature, c.publicKey, c.signature]);
  const now = stamp(Date.now()), time = `${now.date}T${now.time}`;
  const propsHash = Buffer.from(sha(signedProps(time, c, true), 'hex')).toString('base64');
  const T = f => `<ds:Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"><ds:XPath>${f}</ds:XPath></ds:Transform>`, D = '<ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>';
  const ext = `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionURI>urn:oasis:names:specification:ubl:dsig:enveloped:xades</ext:ExtensionURI><ext:ExtensionContent><sig:UBLDocumentSignatures xmlns:sig="urn:oasis:names:specification:ubl:schema:xsd:CommonSignatureComponents-2" xmlns:sac="urn:oasis:names:specification:ubl:schema:xsd:SignatureAggregateComponents-2" xmlns:sbc="urn:oasis:names:specification:ubl:schema:xsd:SignatureBasicComponents-2"><sac:SignatureInformation><cbc:ID>urn:oasis:names:specification:ubl:signature:1</cbc:ID><sbc:ReferencedSignatureID>urn:oasis:names:specification:ubl:signature:Invoice</sbc:ReferencedSignatureID><ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#" Id="signature"><ds:SignedInfo><ds:CanonicalizationMethod Algorithm="http://www.w3.org/2006/12/xml-c14n11"/><ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#ecdsa-sha256"/><ds:Reference Id="invoiceSignedData" URI=""><ds:Transforms>${T('not(//ancestor-or-self::ext:UBLExtensions)')}${T('not(//ancestor-or-self::cac:Signature)')}${T("not(//ancestor-or-self::cac:AdditionalDocumentReference[cbc:ID='QR'])")}<ds:Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"/></ds:Transforms>${D}<ds:DigestValue>${hash}</ds:DigestValue></ds:Reference><ds:Reference Type="http://www.w3.org/2000/09/xmldsig#SignatureProperties" URI="#xadesSignedProperties">${D}<ds:DigestValue>${propsHash}</ds:DigestValue></ds:Reference></ds:SignedInfo><ds:SignatureValue>${signature}</ds:SignatureValue><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${cert}</ds:X509Certificate></ds:X509Data></ds:KeyInfo><ds:Object><xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#" Target="signature">${signedProps(time, c, false)}</xades:QualifyingProperties></ds:Object></ds:Signature></sac:SignatureInformation></sig:UBLDocumentSignatures></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>`;
  const qrRef = `<cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${qr}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference><cac:Signature><cbc:ID>urn:oasis:names:specification:ubl:signature:Invoice</cbc:ID><cbc:SignatureMethod>urn:oasis:names:specification:ubl:dsig:enveloped:xades</cbc:SignatureMethod></cac:Signature>`;
  return { xml: '<?xml version="1.0" encoding="UTF-8"?>\n' + x.root + ext + x.head + qrRef + x.rest, hash, qr, uuid: doc.uuid, total: x.a.total, vat: x.a.vat };
}

/** env: developer-portal (sandbox), simulation, core (real). */
function api(env) {
  const base = 'https://gw-fatoora.zatca.gov.sa/e-invoicing/' + env;
  const call = async (path, body, headers) => { const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Accept-Version': 'V2', 'Accept-Language': 'ar', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) }); const t = await r.text(); let data; try { data = JSON.parse(t); } catch { data = t; } return { status: r.status, data, date: Date.parse(r.headers.get('date')) || 0 }; };
  const auth = c => ({ Authorization: 'Basic ' + Buffer.from(c.token + ':' + c.secret).toString('base64') });
  const inv = s => ({ invoiceHash: s.hash, uuid: s.uuid, invoice: Buffer.from(s.xml).toString('base64') });
  const id = r => { if (r.status !== 200 || !r.data.binarySecurityToken) throw new Error('CSID ' + r.status + ' ' + JSON.stringify(r.data)); return { token: r.data.binarySecurityToken, secret: r.data.secret, requestId: r.data.requestID, cert: Buffer.from(r.data.binarySecurityToken, 'base64').toString() }; };
  return {
    register: async (csrPem, otp) => id(await call('/compliance', { csr: Buffer.from(csrPem).toString('base64') }, { OTP: otp })),
    check: (s, c) => call('/compliance/invoices', inv(s), auth(c)),
    activate: async c => id(await call('/production/csids', { compliance_request_id: String(c.requestId) }, auth(c))),
    report: (s, c) => call('/invoices/reporting/single', inv(s), { ...auth(c), 'Clearance-Status': '0' }),
  };
}
module.exports = { sign, api, amounts, certInfo, FIRST_PIH };
