self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "ClassHub";
  const options = {
    body: data.body || "Du hast eine neue Benachrichtigung.",
    tag: data.tag || "classhub-message",
    renotify: false,
    data: { url: data.url || "/hub" },
  };

  event.waitUntil(
    (async () => {
      const tag = (data.tag || "")
        .replace("classhub-group-call-", "classhub-group-")
        .replace("classhub-private-call-", "classhub-private-");
      if (tag.startsWith("classhub-group-") || tag.startsWith("classhub-private-")) {
        try {
          const muted = await new Promise((resolve, reject) => {
            const request = indexedDB.open("classhub-chat-notifications", 1);
            request.onupgradeneeded = () => request.result.createObjectStore("muted");
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const db = request.result;
              const transaction = db.transaction("muted", "readonly");
              const result = transaction.objectStore("muted").get(tag);
              result.onsuccess = () => resolve(result.result === true);
              result.onerror = () => reject(result.error);
              transaction.oncomplete = () => db.close();
              transaction.onabort = () => {
                db.close();
                reject(transaction.error);
              };
            };
          });
          if (muted) return;
        } catch {
          // Bei nicht verfügbarem lokalen Speicher normal benachrichtigen.
        }
      }
      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "/hub", self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(targetUrl);
          return;
        }
      }

      await self.clients.openWindow(targetUrl);
    })(),
  );
});

self.addEventListener("notificationclose", () => {});

const APP_CACHE = "classhub-shell-v4";
const SHELL_ASSETS = [
  "/",
  "/offline.html",
  "/brand/logo.svg",
  "/favicon.svg?v=5",
  "/icons/classhub-ch-v4-192.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== APP_CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  // Never cache dynamic pages or image responses. Attachments, avatars and other
  // private media must only be loaded through the authenticated app/API flow.
  event.respondWith(
    fetch(event.request).catch(async () => {
      const fallback = await caches.match("/offline.html");
      return fallback || new Response("Offline", { status: 503 });
    }),
  );
});
