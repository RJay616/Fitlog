// 版本规范：1.1、1.2 小迭代；2.1 起为大改版
const CACHE_VERSION = '2.07';
const CACHE_NAME = `fitlog-v${CACHE_VERSION}-cache`;
// v2.07（需求316 续）：课表图片预览用的「带文件名的下载地址」缓存（不随版本清理，独立命名）
const DL_CACHE = 'fitlog-dl-cache';
const DL_PREFIX = '/__dl__/';
const APP_FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png'
];

function dlFilenameFromUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const idx = u.pathname.indexOf(DL_PREFIX);
    if (idx < 0) return '';
    return decodeURIComponent(u.pathname.slice(idx + DL_PREFIX.length));
  } catch (_) {
    return '';
  }
}

// 把页面生成的课表 PNG 存进 DL_CACHE，键就是带文件名的同源地址 `./__dl__/<文件名>`
self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type !== 'weekly-png') return;
  const port = event.ports && event.ports[0];
  const done = ok => { if (port) port.postMessage({ ok }); };
  if (!data.url || !data.blob) { done(false); return; }
  event.waitUntil(
    caches.open(DL_CACHE)
      .then(cache =>
        cache.put(new Request(data.url), new Response(data.blob, { headers: { 'Content-Type': 'image/png' } }))
          .then(() => cache.keys())
          .then(keys => Promise.all(keys.filter(req => req.url !== data.url).map(req => cache.delete(req))))
      )
      .then(() => done(true))
      .catch(() => done(false))
  );
});

// 返回带文件名的课表 PNG：
// - <img> 加载（destination=image）时按普通图片返回，保证预览正常显示；
// - 其余（下载 / 导航）带 Content-Disposition 附件名，系统据此保存为 FitLog课表_日期_时分秒.png。
async function serveNamedDownload(request) {
  const filename = dlFilenameFromUrl(request.url);
  let cached = null;
  try {
    const cache = await caches.open(DL_CACHE);
    cached = await cache.match(request.url);
  } catch (_) { cached = null; }
  if (!cached) return new Response('', { status: 404, statusText: 'Not Found' });
  const buf = await cached.arrayBuffer();
  const headers = {
    'Content-Type': 'image/png',
    'Content-Length': String(buf.byteLength),
    'Cache-Control': 'no-store'
  };
  const dest = request.destination || '';
  if (dest !== 'image') {
    const ascii = filename.replace(/[^\x20-\x7E]/g, '').replace(/["\\]/g, '') || 'FitLog_schedule.png';
    headers['Content-Disposition'] = `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  }
  return new Response(buf, { status: 200, headers });
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(key => key !== CACHE_NAME && key !== DL_CACHE).map(key => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (dlFilenameFromUrl(event.request.url)) {
    event.respondWith(serveNamedDownload(event.request));
    return;
  }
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
