'use strict';
// Keeps a copy of the app on the phone so it opens without coverage. Works only over HTTPS (or localhost).
// The network is tried first so changes show up at once; with weak coverage the copy is used after 1.5 s.
const CACHE = 'compra-v14';
const SHELL = ['./', 'index.html', 'style.css', 'categories.js', 'demo.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const WAIT_MS = 1500;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => Promise.all(SHELL.map(url => fetch(url, { cache: 'reload' }).then(res => cache.put(url, res)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return; // the list itself comes from Supabase
  const fromCache = () => caches.match(event.request, { ignoreSearch: true });
  const fromNetwork = fetch(event.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, copy));
    }
    return res;
  });
  event.waitUntil(fromNetwork.catch(() => {})); // keep updating the copy even if the cached one was shown
  event.respondWith(new Promise(resolve => {
    const timer = setTimeout(() => fromCache().then(hit => hit && resolve(hit)), WAIT_MS);
    fromNetwork
      .then(res => {
        clearTimeout(timer);
        if (res.ok) return resolve(res);
        fromCache().then(hit => resolve(hit || res));
      })
      .catch(() => { clearTimeout(timer); fromCache().then(hit => resolve(hit || Response.error())); });
  }));
});
