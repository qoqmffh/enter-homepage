/* 모바일 앱형화면 지시서(2026-12-01 §5) — 가벼운 서비스 워커.
   정적 파일(css/js/폰트/이미지)만 캐시-우선, HTML은 네트워크 우선(배포하면 바로
   새 내용). 관리자 서버(카페24, lead·visit API)는 절대 가로채지 않는다 — 요청을
   그대로 흘려보내서(return 조기 종료) 원래 네트워크 동작과 완전히 같게 둔다.
   dist 루트(빌드 시 build.py가 복사)에서 서비스해야 scope가 사이트 전체를 덮는다. */
var SW_VERSION = 'v1';
var STATIC_CACHE = 'enter-static-' + SW_VERSION;
var STATIC_RE = /\.(css|js|mjs|woff2?|ttf|png|jpe?g|webp|svg|ico|gif)(\?.*)?$/i;

self.addEventListener('install', function (e) {
  self.skipWaiting();
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== STATIC_CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return; // POST(정책 신청 등)는 절대 안 건드림
  var url = new URL(req.url);

  // 관리자 서버(카페24)·API 엔드포인트는 이 서비스 워커가 아예 보지 않는다(원래 그대로
  // 네트워크로). 방문 비콘(/api/visit.php)이 여기 걸리면 방문 기록이 왜곡될 수 있다.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return;

  var isHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') !== -1;
  if (isHTML) {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(STATIC_CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (cached) { return cached || caches.match('/'); });
      })
    );
    return;
  }

  if (STATIC_RE.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          var copy = res.clone();
          caches.open(STATIC_CACHE).then(function (c) { c.put(req, copy); });
          return res;
        });
      })
    );
  }
});
