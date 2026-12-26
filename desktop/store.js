// Invoices on disk. One append-only log per environment is the only source of truth:
// an invoice exists once its line is flushed, and the chain (counter, previous hash, next number) is read back from it.
'use strict';
const fs = require('fs'), path = require('path');
const KEEP = 5000;
class Store {
  constructor(dir) {
    this.dir = dir; this.file = path.join(dir, 'invoices.jsonl'); this.docs = new Map(); this.icv = 0; this.pih = ''; this.next = 1;
    fs.mkdirSync(path.join(dir, 'xml'), { recursive: true });
    if (fs.existsSync(this.file)) this.load();
  }
  load() {
    const raw = fs.readFileSync(this.file); let end = raw.length;
    // A power cut can leave half a line at the end. That invoice was never handed to the cashier, so drop it.
    if (end && raw[end - 1] !== 10) { end = raw.lastIndexOf(10) + 1; fs.truncateSync(this.file, end); }
    for (const l of raw.subarray(0, end).toString('utf8').split('\n')) if (l) this.apply(JSON.parse(l));
  }
  apply(e) {
    if (e.t === 'doc') { this.docs.set(e.id, { ...e, status: 'wait' }); this.icv = e.icv; this.pih = e.hash; this.next = e.no + 1; this.trim(); }
    else if (e.t === 'st') { const d = this.docs.get(e.id); if (d) { d.status = e.status; d.note = e.note; } }
    else if (e.t === 'from') this.next = Math.max(this.next, e.no);
  }
  trim() { if (this.docs.size > KEEP * 1.2) for (const [k, d] of this.docs) { if (this.docs.size <= KEEP) break; if (d.status !== 'wait') this.docs.delete(k); } }
  append(e) { const f = fs.openSync(this.file, 'a'); try { fs.writeSync(f, JSON.stringify(e) + '\n'); fs.fsyncSync(f); } finally { fs.closeSync(f); } this.apply(e); }
  xmlPath(d) { return path.join(this.dir, 'xml', new Date(d.at + 3 * 3600e3).toISOString().slice(0, 7), String(d.no).padStart(6, '0') + '.xml'); }
  add(doc, xml) { const p = this.xmlPath(doc); fs.mkdirSync(path.dirname(p), { recursive: true }); const f = fs.openSync(p, 'w'); try { fs.writeSync(f, xml); fs.fsyncSync(f); } finally { fs.closeSync(f); } this.append({ t: 'doc', ...doc }); return this.docs.get(doc.id); }
  status(id, status, note) { this.append({ t: 'st', id, status, note }); }
  waiting() { return [...this.docs.values()].filter(d => d.status === 'wait').sort((a, b) => a.icv - b.icv); }
  count(s) { let n = 0; for (const d of this.docs.values()) if (d.status === s) n++; return n; }
}
module.exports = { Store };
