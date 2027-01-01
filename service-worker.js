'use strict';

const CACHE_NAME = 'islem-dortlu-v15';
const CORE_PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './bot.js',
  './audio.js',
  './tutorial.js',
  './online.js',
  './app.js',
  './ui-render.js',
  './ui-online.js',
  './privacy.html',
  './manifest.json'
];
const OPTIONAL_PRECACHE = [
  './icons/icon-192.png',
  './icons/icon-512.png',
  './textures/linen.jpg',
  './textures/walnut.jpg',
  './textures/card-back.svg',
  './fonts/lora-latin.woff2',
  './fonts/lora-latin-ext.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_PRECACHE).then(() =>
        Promise.allSettled(OPTIONAL_PRECACHE.map((url) => cache.add(url)))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

const STATIC_EXT_RE = /\.(?:html|css|js|png|jpg|svg|json|ico|webp|woff2)$/i;
const EXCLUDED_PREFIX_RE = /^\/(?:api|socket\.io|ws)(?:\/|$)/i;
const NAV_TIMEOUT_MS = 2000;

function shouldCacheStaticUrl(url) {
  if (url.search) return false;
  if (EXCLUDED_PREFIX_RE.test(url.pathname)) return false;
  return url.pathname === '/' || STATIC_EXT_RE.test(url.pathname);
}

function fetchWithTimeout(req, timeoutMs) {
  if (typeof AbortController !== 'function') return fetch(req);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (EXCLUDED_PREFIX_RE.test(url.pathname)) return;

  // Navigation requests (including /?room=XXXXXX invite links): Network-First with 2s timeout
  if (req.mode === 'navigate') {
    const isPrivacyNav = url.pathname.endsWith('/privacy.html');
    const isIndexNav = url.pathname === '/' || url.pathname.endsWith('/index.html');
    const cacheKey = isPrivacyNav ? './privacy.html' : './index.html';
    event.respondWith(
      fetchWithTimeout(req, NAV_TIMEOUT_MS)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic' && !url.search && (isIndexNav || isPrivacyNav)) {
            const clone = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone)).catch(() => {}));
          }
          return res;
        })
        .catch(() => caches.match(cacheKey).then((cached) => cached || Response.error()))
    );
    return;
  }

  if (!shouldCacheStaticUrl(url)) return;

  // Static assets: Stale-While-Revalidate for instant cold start (~50ms) + fresh background update
  event.respondWith(
    caches.match(req).then((cached) => {
      const netPromise = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(netPromise);
        return cached;
      }
      return netPromise.then((res) => res || Response.error());
    })
  );
});
