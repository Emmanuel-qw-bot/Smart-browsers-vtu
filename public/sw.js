self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {
    title: "Smart Browsers Alert",
    body: "You have a new update on your account.",
    url: "/app/notifications",
  };

  if (event.data) {
    try {
      data = { ...data, ...event.data.json() };
    } catch {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: "/smart-browsers-icon.svg",
    badge: "/smart-browsers-icon.svg",
    vibrate: [200, 100, 200],
    data: { url: data.url || "/app/notifications" },
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const requestedUrl = event.notification.data?.url || "/app/notifications";
  const parsedUrl = new URL(requestedUrl, self.location.origin);
  const safeUrl = parsedUrl.origin === self.location.origin
    ? parsedUrl.href
    : new URL("/app/notifications", self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          client.navigate(safeUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(safeUrl) : undefined;
    })
  );
});
