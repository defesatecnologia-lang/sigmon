/**
 * Service Worker para Progressive Web App (PWA)
 * v5 - Lê sw-assets.json pós-build para pré-cachear assets Vite com hash
 */

const CACHE_NAME = 'sigmon-app-v15';
const API_CACHE = 'sigmon-api-v15';
const ASSETS_CACHE = 'sigmon-assets-v15';

let BASE_URL = '';

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'INIT_BASE_URL') {
    BASE_URL = event.data.baseUrl || '';
  }
});

self.addEventListener('install', event => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then(async cache => {
        try {
          const resp = await fetch('./sw-assets.json');
          const urls = await resp.json();
          const uniqueUrls = [...new Set(urls)];
          await cache.addAll(uniqueUrls);
          // offline.html nao consta no sw-assets.json, mas e o fallback
          // de navegacao — falhar aqui nao deve derrubar o install.
          await cache.add('./offline.html').catch(() => {});
          console.log('[SW] Pré-cache de', uniqueUrls.length, 'assets via sw-assets.json');
        } catch (err) {
          console.error('[SW] Falha ao pré-carregar sw-assets.json:', err);
          await cache.addAll([
            './index.php',
            './offline.html',
            './manifest.json',
            './images/favicon-32x32.png',
            './images/favicon-16x16.png',
            './images/apple-touch-icon.png'
          ]);
        }
      }),
      caches.open(ASSETS_CACHE).then(cache => {
        // Font Awesome agora self-host via Vite; webfonts entao via sw-assets.json.
        return Promise.resolve();
      })
    ]).catch(err => {
      console.error('[SW] Install failed:', err);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName !== CACHE_NAME &&
              cacheName !== API_CACHE &&
              cacheName !== ASSETS_CACHE) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// cache.put pode falhar (quota, esquema nao suportado, resposta
// consumida) — nunca propagar como unhandled rejection no console.
function putInCacheSafe(req, res) {
  caches.open(CACHE_NAME)
    .then(cache => cache.put(req, res))
    .catch(() => { /* ignora: cache e apenas otimizacao */ });
}

// Quedas transitorias de conexao (tunel/port-forward instavel) sao
// comuns neste ambiente: 1 retry apos 300ms antes de declarar falha.
// Seguro aqui porque so e usado em GET (navegacao/API-leitura/assets).
function fetchWithRetry(req) {
  return fetch(req).catch(() =>
    new Promise(resolve => setTimeout(resolve, 300)).then(() => fetch(req))
  );
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Extensoes do navegador disparam fetch com esquemas como
  // chrome-extension:// — o Cache API nao os suporta e cache.put
  // lanca "Request scheme 'chrome-extension' is unsupported".
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.method !== 'GET') return;

  // Requisicoes PJAX (fragmentos de pagina): network-only, nunca
  // cachear HTML autenticado nem servir copia stale do cache. Falha
  // de rede: responde 200 com header marcador em vez de 503 — status
  // de erro geraria "Failed to load resource" no console; o cliente
  // PJAX reconhece o marcador e cai para navegacao completa.
  if (request.headers.get('x-requested-with') === 'PJAX') {
    event.respondWith(
      fetchWithRetry(request).catch(() => new Response(
        JSON.stringify({ success: false, code: 'NETWORK_ERROR', message: 'Sem conexão com o servidor', data: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-SW-Network-Error': '1' } }
      ))
    );
    return;
  }

  // API requests - Network only, never cache.
  // Falha de rede vira 503 JSON em vez de rejeitar o FetchEvent
  // (evita "network error response: promise was rejected" no console);
  // a pagina trata !ok normalmente e pode tentar de novo.
  // Excecao: session_check (polling de fundo) responde 200 marcado —
  // um 503 geraria "GET ... 503" no console a cada queda transitoria,
  // e o cliente apenas ignora o tick e tenta no proximo intervalo.
  if (url.pathname.includes('/api/') || url.search.includes('page=api/')) {
    const isSessionCheck = /session_check/.test(url.search) || /session_check/.test(url.pathname);
    event.respondWith(
      fetchWithRetry(request).catch(() => new Response(
        JSON.stringify({ success: false, code: 'NETWORK_ERROR', message: 'Sem conexão com o servidor', data: [] }),
        isSessionCheck
          ? { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-SW-Network-Error': '1' } }
          : { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      ))
    );
    return;
  }

  // Navegação (HTML) - SEMPRE do servidor, nunca do cache.
  // Retry unico antes do fallback: era ele que transformava uma queda
  // transitoria de conexao num 503 tela cheia no reload da pagina.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetchWithRetry(request).catch(() =>
        caches.match('./offline.html').then(resp => resp || new Response('Sem conexão.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=UTF-8' } }))
      )
    );
    return;
  }

  // Assets estáticos (css, js, imagens) - Cache-first para assets Vite com hash, network-first para o resto
  const isViteHashedAsset = /\/assets\/.+\.[a-f0-9]{8}\.(js|css|woff2?|ttf|eot|png|jpe?g|gif|svg|webp)$/.test(url.pathname);

  if (isViteHashedAsset) {
    event.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(response => {
          if (response && response.status === 200 && response.type === 'basic') {
            const responseToCache = response.clone();
            putInCacheSafe(request, responseToCache);
          }
          return response;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(request).then(response => {
      if (!response || response.status !== 200 || response.type !== 'basic') {
        return response;
      }
      const responseToCache = response.clone();
      putInCacheSafe(request, responseToCache);
      return response;
    }).catch(() =>
      caches.match(request).then(cached => {
        if (cached) return cached;
        return caches.match('./index.php').then(cached =>
          cached || new Response('Sem conexão.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=UTF-8' } })
        );
      })
    )
  );
});

self.addEventListener('sync', event => {
  if (event.tag === 'sync-api') {
    if (!BASE_URL) {
      console.error('[SW] BASE_URL not initialized — postMessage INIT_BASE_URL first');
      return;
    }
    event.waitUntil(
      fetch(BASE_URL + '/index.php?page=api/api_ping', { method: 'GET' })
        .catch(err => console.error('[SW] Sync failed:', err))
    );
  }
});

self.addEventListener('push', event => {
  const options = {
    body: event.data ? event.data.text() : 'Notificação do Sistema',
    icon: '/images/android-chrome-192x192.png',
    badge: '/images/favicon-32x32.png',
    vibrate: [100, 50, 100],
    data: { dateOfArrival: Date.now(), primaryKey: 1 }
  };
  event.waitUntil(self.registration.showNotification('SIGMON', options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window' }).then(clientList => {
      for (const client of clientList) {
        if (client.url === '/' && 'focus' in client) return client.focus();
      }
      if (clients.openWindow) return clients.openWindow('/');
    })
  );
});
