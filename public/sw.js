/* Service worker for push notifications only: it caches nothing. */

self.addEventListener("push", (event) => {
  const { title, body } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, { body, icon: "/app-icon/192", lang: "es" })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async (windows) => {
      const open = windows.find((w) => new URL(w.url).pathname === "/");
      if (!open) return self.clients.openWindow("/");
      // The open page may be hours old.
      await open.navigate("/").catch(() => {});
      return open.focus();
    })
  );
});
