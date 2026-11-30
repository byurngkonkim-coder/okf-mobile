// 설치형 앱(홈 화면 아이콘)용 서비스워커 — 화면 파일만 다룬다. 드라이브·구글·Gemini 요청은 건드리지 않는다.
// 네트워크 우선: 배포를 고치면 바로 새 화면이 뜨고, 끊겼을 때만 마지막 화면을 보여 준다(데이터는 app.js 가 IndexedDB 에 둔다).
const CACHE = 'okf-mobile-shell-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./')))
  );
});
