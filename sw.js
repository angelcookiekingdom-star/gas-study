// 빌드할 때 VERSION과 FILES가 채워진다.
const VERSION = '0a4b04ef1c', FILES = ["./index.html","./style.css","./logic.js","./store.js","./app.js","./manifest.webmanifest","./icon-192.png","./icon-512.png","./content.json"], CACHE = 'gas-study-' + VERSION;
self.addEventListener('install', e => {
  // 하나라도 받지 못하면 설치가 실패하고 이전 버전이 계속 동작한다.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).catch(async err => { await caches.delete(CACHE); throw err; }));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('gas-study-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c =>
    (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? await c.match('./index.html') : null) || fetch(e.request)));
});
self.addEventListener('message', e => {
  if (e.data === 'apply') self.skipWaiting();
  if (e.data === 'status') e.waitUntil(caches.open(CACHE).then(async c => {
    const hit = await Promise.all(FILES.map(f => c.match(f)));
    e.source.postMessage({ type: 'status', version: VERSION, ready: hit.every(Boolean), files: FILES.length });
  }));
});
