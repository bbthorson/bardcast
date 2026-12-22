/* global self */
// Bardcast's service worker. It shows alerts and nothing else: no
// caching, so it can never serve an old version of the app.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Browsers insist every push shows something, so an unreadable one still says where to look.
  }
  const url = message.url ?? "/";
  event.waitUntil(
    self.registration.showNotification(message.title ?? "There's something new in Bardcast", {
      body: message.body ?? "",
      icon: "/icon-192.png",
      // One alert per thing, however many times it's delivered.
      tag: message.tag ?? url,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "/", self.location.origin);
  // Only ever into Bardcast.
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Someone part-way through recording an answer would lose it: only take over a tab nobody is looking at.
      if (open && open.visibilityState === "hidden") {
        try {
          await open.navigate(url);
          return await open.focus();
        } catch {
          // A tab this worker doesn't control can't be moved: open a new one.
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
