const CACHE_NAME = "sejong-mulgil-v14";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // HTML: network-first, keep the latest copy as offline fallback
  if (req.mode === "navigate" || req.headers.get("accept")?.includes("text/html")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // schedule.json: always network-first, stored under one fixed key so ?t= never piles up in Cache Storage
  if (url.pathname.endsWith("/schedule.json")) {
    const networkPromise = fetch(req).then((res) => {
      if (!res.ok) return res;
      const copy = res.clone();
      return caches.open(CACHE_NAME)
        .then((cache) => cache.put("./schedule.json", copy))
        .then(() => res)
        .catch(() => res);
    });
    event.waitUntil(networkPromise.catch(() => {}));
    event.respondWith(
      networkPromise.catch(() =>
        caches.match("./schedule.json").then((cached) => cached || Response.error())
      )
    );
    return;
  }

  // Static assets: stale-while-revalidate under a normalized key (query strings like ?v= / ?t= ignored)
  const cacheKey = url.origin + url.pathname;
  const networkPromise = fetch(req).then((res) => {
    if (!res.ok) return res;
    const copy = res.clone();
    return caches.open(CACHE_NAME)
      .then((cache) => cache.put(cacheKey, copy))
      .then(() => res)
      .catch(() => res);
  });
  event.waitUntil(networkPromise.catch(() => {}));
  event.respondWith(
    caches.match(cacheKey).then((cached) =>
      cached || networkPromise.catch(() => Response.error())
    )
  );
});

// Web Push 수신 → 알림 표시
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "세종 물길 · 접수 마감 알림";
  const options = {
    body: data.body || "",
    icon: "./icons/icon-192.png",
    badge: "./icons/icon-192.png",
    tag: data.tag || "sejong-mulgil",
    renotify: true,
    data: { url: data.url || "./" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// 알림 클릭 → 앱(탭) 포커스 또는 열기
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "./";
  const absUrl = new URL(target, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (clientList) => {
      for (const client of clientList) {
        if (client.url === absUrl || client.url.startsWith(self.location.origin)) {
          if (client.url !== absUrl && typeof client.navigate === "function") {
            try { await client.navigate(absUrl); } catch (e) {}
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(absUrl);
    })
  );
});
