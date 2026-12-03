/* 답싹 구 주소(kjoo95.github.io/dapssak) 서비스 워커 — 새 주소(dapssak.vercel.app)로 이전했으므로
   남아 있는 캐시를 지우고 스스로 등록을 해제합니다. */
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.clients.claim();
    }).then(function () {
      return self.registration.unregister();
    })
  );
});

self.addEventListener('fetch', function (e) {
  e.respondWith(
    fetch(e.request).catch(function () {
      return new Response('', { status: 503, statusText: 'Moved' });
    })
  );
});
