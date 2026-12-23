// Shows Yuki's reminders when the app is closed.
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    for (const w of ws) { if ("focus" in w) return w.focus(); }
    return clients.openWindow(url);
  }));
});
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(clients.claim()));

importScripts("./config.js?v=2026122312042");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js", "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

const C = self.YUKI_CONFIG || {};
if (C.firebase && C.firebase.apiKey) {
  firebase.initializeApp(C.firebase);
  firebase.messaging().onBackgroundMessage(p => {
    const d = p.data || {};
    return self.registration.showNotification(d.title || "Yuki ♡", {
      body: d.body || "",
      icon: "./icons/icon-192.png",
      badge: "./icons/badge-72.png",
      tag: "yuki-turn",
      renotify: true,
      requireInteraction: true,
      vibrate: [120, 60, 120],
      data: { url: d.url || "./" }
    });
  });
}
