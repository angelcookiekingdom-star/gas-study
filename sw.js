// 빌드할 때 VERSION과 FILES가 채워진다.
const VERSION = '232e77d3a4', HASH = {"./index.html":"f697fc37b6859e7a6426d9427036f05405bff9a9535ebdac38d16d8a6ead72c7","./style.css":"50b869ed06be13bcf3c0bbe0eb2d97285b2621db82938ce41884c09a718ab144","./logic.js":"b0ce3c3a5bf1a90d4dd5607ba23a85bc1f9cf72929bbf22ce2f83d04015a0a0b","./store.js":"0d44a4377e72db252bb4df83b48ad468374b8f7123e299a13471da2979fb17a3","./app.js":"38b8e8df5218b11dd8963f87077f8a33be614127ddbcdaeecacdcbe7ef10630c","./manifest.webmanifest":"17f87b7d861d5425c13179e60de4b2bab2295c34766542278069840dcd4d035b","./icon-192.png":"561aa14f98784eee3e0f3f998ef9d5874c8088a2b1d456ef30e4f0cea23fd880","./icon-512.png":"5be2848340c5b7eedd0760cb291ca53d287be4cabbfa1814053e0e52b9168cef","./content.json":"20608ff42f230a6799a99b2745796e12c7a4ec1d39c99fd849c7dc2d328bfa80"}, FILES = Object.keys(HASH), CACHE = 'gas-study-' + VERSION;
self.addEventListener('install', e => {
  // 하나라도 받지 못하거나 배포 중이라 옛 파일이 섞이면 설치를 멈추고 이전 버전을 계속 쓴다.
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    try {
      await Promise.all(FILES.map(async f => {
        const r = await fetch(new Request(f, { cache: 'reload' }));
        if (!r.ok) throw new Error(f + ' ' + r.status);
        const h = new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()));
        if ([...h].map(x => x.toString(16).padStart(2, '0')).join('') !== HASH[f]) throw new Error(f + ' 버전 불일치');
        await c.put(f, r);
      }));
    } catch (err) { await caches.delete(CACHE); throw err; }
  })());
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
