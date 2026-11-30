self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  event.waitUntil(self.registration.showNotification("Lembrete de agendamento", {
    body: typeof payload.body === "string" ? payload.body.slice(0, 180) : "Seu atendimento está próximo.",
    icon: "/brand/leaf-logo.svg",
    data: { url: typeof payload.url === "string" ? payload.url : "/" },
    tag: typeof payload.id === "string" ? `booking-${payload.id}` : "booking-reminder",
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data && event.notification.data.url;
  const target = new URL(typeof path === "string" ? path : "/", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(clients.openWindow(target.href));
});
