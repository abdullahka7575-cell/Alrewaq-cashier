// Network first so updates arrive, cached copy when offline.
const C='alrewaq-cashier-v21',F=['./','menu.js','qr.js','img/logo-print.png','img/waraq.jpg','img/malfoof.jpg','img/box-dyafah.jpg','img/box-rewaq.jpg','img/box-family.jpg','img/box-lamma.jpg','img/box-jamaat.jpg','img/box-ennabi.jpg','img/waraq-malfoof-unified.jpg','img/samosa-unified.jpg','img/kibbeh-unified.jpg','img/fatteh-unified.jpg','img/mantoo-unified.jpg','img/frozen-samosa.jpg','img/frozen-kibbeh.jpg','manifest.webmanifest','icon-180.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('alrewaq-cashier-')&&x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).pathname.startsWith('/api/'))return;
 const font=/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(r.url);
 if(!font&&new URL(r.url).origin!==location.origin)return;
 const net=()=>fetch(r).then(x=>{if(x.ok||x.type==='opaque'){const y=x.clone();e.waitUntil(caches.open(C).then(c=>c.put(r,y)))}return x});
 const hit=()=>caches.match(r,{ignoreSearch:!font});
 e.respondWith(font?hit().then(x=>x||net()):Promise.race([net(),new Promise((_,j)=>setTimeout(j,4000))]).catch(()=>hit().then(x=>x||(r.mode==='navigate'?caches.match('./'):null)||Response.error())));
});
