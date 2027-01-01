// 版本规范：1.1、1.2 小迭代；2.1 起为大改版
const CACHE_VERSION = '2.09';
const CACHE_NAME = `fitlog-v${CACHE_VERSION}-cache`;
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png'
];

// v2.08（316 回退）：上一版曾用 Service Worker 为课表图片提供「带文件名网址」，
// 实测安卓 Chrome 长按「下载图片」发起的下载请求不经过 SW，直接落到站点返回 404 / index.html，
// 存成 .html 且下载失败。已整体撤回该方案与独立缓存 fitlog-dl-cache，SW 恢复为纯离线缓存。

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await cache.addAll(APP_FILES);
      try { await cache.add('./icon-512.png'); } catch (_) { /* optional */ }
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(key => /^fitlog-v[0-9.]+-cache$/.test(key) && key !== CACHE_NAME).map(key => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();
        if (new URL(event.request.url).origin === self.location.origin) {
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then(cached => cached || caches.match('./index.html'))
      )
  );
});

// 点击提醒通知后打开并聚焦 App
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('./');
    })
  );
});
