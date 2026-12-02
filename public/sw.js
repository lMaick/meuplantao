const CACHE_NAME = "meuplantao-offline-v1";
const OFFLINE_URL = "/offline";
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/brand/meuplantao-simbolo-oficial.png",
];

const MAX_PUSH_PAYLOAD_CHARS = 512;
const MAX_TAG_LENGTH = 96;
const VALID_TAG_RE = /^[A-Za-z0-9._:-]+$/;
const NOTIFICATION_ICON = "/icons/icon-192.png";

const PUSH_NOTIFICATIONS_BY_KIND = Object.freeze({
  shift: Object.freeze({
    title: "MeuPlantão — Lembrete de plantão",
    body: "Você tem um plantão próximo na sua agenda. Abra o app para conferir.",
    route: "/calendario",
  }),
  overdue: Object.freeze({
    title: "MeuPlantão — Repasse em aberto",
    body: "Há um repasse vencido com saldo em aberto em A Receber.",
    route: "/pagamentos",
  }),
});

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function readPushJson(event) {
  if (!event || !event.data) {
    return null;
  }

  try {
    if (typeof event.data.text === "function") {
      const raw = event.data.text();
      if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_PUSH_PAYLOAD_CHARS) {
        return null;
      }
      return JSON.parse(raw);
    }

    if (typeof event.data.json === "function") {
      return event.data.json();
    }
  } catch {
    return null;
  }

  return null;
}

function parsePushPayload(event) {
  const parsed = readPushJson(event);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const keys = Object.keys(parsed);
  if (keys.length !== 2 || !hasOwn(parsed, "kind") || !hasOwn(parsed, "tag")) {
    return null;
  }

  const { kind, tag } = parsed;
  if (typeof kind !== "string" || !hasOwn(PUSH_NOTIFICATIONS_BY_KIND, kind)) {
    return null;
  }

  if (
    typeof tag !== "string" ||
    tag.length === 0 ||
    tag.length > MAX_TAG_LENGTH ||
    !VALID_TAG_RE.test(tag)
  ) {
    return null;
  }

  return { kind, tag };
}

function resolveNotificationTargetUrl(notification) {
  const data = notification && notification.data;
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }

  const { kind } = data;
  if (typeof kind !== "string" || !hasOwn(PUSH_NOTIFICATIONS_BY_KIND, kind)) {
    return null;
  }

  const route = PUSH_NOTIFICATIONS_BY_KIND[kind].route;
  try {
    const targetUrl = new URL(route, self.location.origin);
    if (targetUrl.origin !== self.location.origin) {
      return null;
    }
    return targetUrl;
  } catch {
    return null;
  }
}

function sortSameOriginClients(clients, targetPathname) {
  const sameOrigin = [];
  for (const client of clients) {
    if (!client || typeof client.url !== "string") {
      continue;
    }
    try {
      const clientUrl = new URL(client.url);
      if (clientUrl.origin === self.location.origin) {
        sameOrigin.push({ client, clientUrl });
      }
    } catch {
      // Ignora URLs malformadas de clientes.
    }
  }

  sameOrigin.sort((a, b) => {
    const aSamePath = a.clientUrl.pathname === targetPathname ? 1 : 0;
    const bSamePath = b.clientUrl.pathname === targetPathname ? 1 : 0;
    if (aSamePath !== bSamePath) {
      return bSamePath - aSamePath;
    }
    const aFocused = a.client.focused ? 1 : 0;
    const bFocused = b.client.focused ? 1 : 0;
    return bFocused - aFocused;
  });

  return sameOrigin;
}

async function openOrFocusRoute(targetUrl) {
  if (!self.clients) {
    return;
  }

  let rawClients = [];
  if (typeof self.clients.matchAll === "function") {
    try {
      const matched = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      if (Array.isArray(matched)) {
        rawClients = matched;
      }
    } catch {
      rawClients = [];
    }
  }

  const candidates = sortSameOriginClients(rawClients, targetUrl.pathname);
  for (const { client, clientUrl } of candidates) {
    let activeClient = client;
    const needsNavigate = clientUrl.pathname !== targetUrl.pathname;

    if (needsNavigate) {
      if (typeof activeClient.navigate !== "function") {
        continue;
      }
      try {
        const navigated = await activeClient.navigate(targetUrl.href);
        if (navigated === null) {
          continue;
        }
        if (navigated) {
          activeClient = navigated;
        }
      } catch {
        continue;
      }
    }

    if (typeof activeClient.focus === "function") {
      try {
        await activeClient.focus();
        return;
      } catch {
        continue;
      }
    }

    if (needsNavigate) {
      return;
    }
  }

  if (typeof self.clients.openWindow === "function") {
    try {
      await self.clients.openWindow(targetUrl.href);
    } catch {
      // Evita rejeição não tratada se o navegador impedir abrir janela.
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("meuplantao-offline-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Nunca intercepta nem armazena rotas de API ou callbacks de autenticação.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
    return;
  }

  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL);
      return cached || Response.error();
    }),
  );
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    Promise.resolve()
      .then(() => {
        const payload = parsePushPayload(event);
        if (
          !payload ||
          !self.registration ||
          typeof self.registration.showNotification !== "function"
        ) {
          return;
        }

        const config = PUSH_NOTIFICATIONS_BY_KIND[payload.kind];
        return self.registration.showNotification(config.title, {
          body: config.body,
          icon: NOTIFICATION_ICON,
          tag: payload.tag,
          data: { kind: payload.kind },
        });
      })
      .catch(() => undefined),
  );
});

self.addEventListener("notificationclick", (event) => {
  if (event && event.notification && typeof event.notification.close === "function") {
    event.notification.close();
  }

  const targetUrl = resolveNotificationTargetUrl(event && event.notification);
  if (!event || typeof event.waitUntil !== "function") {
    return;
  }

  event.waitUntil(targetUrl ? openOrFocusRoute(targetUrl) : Promise.resolve());
});
