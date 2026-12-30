// 빌드할 때 VERSION과 FILES가 채워진다.
const VERSION = 'd72c378e37', HASH = {"./index.html":"f697fc37b6859e7a6426d9427036f05405bff9a9535ebdac38d16d8a6ead72c7","./style.css":"3655d0f13687c35e54dc6465a7319bbcdbf96b48354d0f4bca39afd08d921ea6","./logic.js":"b0ce3c3a5bf1a90d4dd5607ba23a85bc1f9cf72929bbf22ce2f83d04015a0a0b","./store.js":"0d44a4377e72db252bb4df83b48ad468374b8f7123e299a13471da2979fb17a3","./app.js":"690aa67629920493a434ccc00625a7dcbbccc281c200fb89c548bfcc2780502e","./manifest.webmanifest":"17f87b7d861d5425c13179e60de4b2bab2295c34766542278069840dcd4d035b","./icon-192.png":"561aa14f98784eee3e0f3f998ef9d5874c8088a2b1d456ef30e4f0cea23fd880","./icon-512.png":"5be2848340c5b7eedd0760cb291ca53d287be4cabbfa1814053e0e52b9168cef","./content.json":"0920473a25a34023879728543cd390ffd3c3853d593a6b35ee2a1ad64c3dd927"}, FILES = Object.keys(HASH), CACHE = 'gas-study-' + VERSION;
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
