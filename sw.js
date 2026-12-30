// 빌드할 때 VERSION과 FILES가 채워진다.
const VERSION = '881b01f133', HASH = {"./index.html":"3e58e67d30afcf4573e184c09922cf507d2a13efb8f6fbf1814bddee857de0e6","./style.css":"5da00a3144762addf89815cc5b6367d84858c8f5886bc07f6fa8aae8c6c7c940","./logic.js":"4a9ac70a921e86c63ce63af6672e95c670a1bc7c872dc45d7b3cae95b379a241","./store.js":"05ee6beaea35eb42464cfbbdf706abb479939d432a0eca10f0cd444b4641d304","./app.js":"2c1b5570200b1d97c2d316af3073280a9ccde6dec2e6ecbf7cfeddf863f62a86","./manifest.webmanifest":"17f87b7d861d5425c13179e60de4b2bab2295c34766542278069840dcd4d035b","./icon-192.png":"561aa14f98784eee3e0f3f998ef9d5874c8088a2b1d456ef30e4f0cea23fd880","./icon-512.png":"5be2848340c5b7eedd0760cb291ca53d287be4cabbfa1814053e0e52b9168cef","./content.json":"638185405d28040e8a5e346a97c98cfbc822059d88e26c82845fb1770eedf92b"}, FILES = Object.keys(HASH), CACHE = 'gas-study-' + VERSION;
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
