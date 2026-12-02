import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "public", "sw.js");
const SW_SOURCE = fs.readFileSync(SW_PATH, "utf8");

function createSwHarness({
  origin = "https://meuplantao.pro",
  clientsList = [],
  matchAllError = null,
  openWindowError = null,
  showNotificationError = null,
  cachedAssets = new Map([["/offline", { status: 200, url: `${origin}/offline` }]]),
  cacheKeys = ["meuplantao-offline-v0", "meuplantao-offline-v1", "unrelated-cache"],
  fetchImpl = async () => ({ ok: true, status: 200 }),
} = {}) {
  const listeners = new Map();
  const shownNotifications = [];
  const openWindowCalls = [];
  const addedAssets = [];
  const deletedCaches = [];
  let skipWaitingCalled = false;
  let claimCalled = false;

  const currentCacheKeys = [...cacheKeys];

  const cachesMock = {
    async open(name) {
      return {
        name,
        async addAll(assets) {
          addedAssets.push(...assets);
        },
      };
    },
    async keys() {
      return [...currentCacheKeys];
    },
    async delete(key) {
      deletedCaches.push(key);
      return true;
    },
    async match(key) {
      return cachedAssets.get(key) ?? undefined;
    },
  };

  const selfMock = {
    location: { origin },
    skipWaiting: async () => {
      skipWaitingCalled = true;
    },
    registration: {
      async showNotification(title, options) {
        if (showNotificationError) throw showNotificationError;
        shownNotifications.push({ title, options });
      },
    },
    clients: {
      async claim() {
        claimCalled = true;
      },
      async matchAll(options) {
        assert.equal(options?.type, "window");
        assert.equal(options?.includeUncontrolled, true);
        if (matchAllError) throw matchAllError;
        return clientsList;
      },
      async openWindow(url) {
        openWindowCalls.push(url);
        if (openWindowError) throw openWindowError;
        return { url };
      },
    },
    addEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };

  const context = {
    self: selfMock,
    URL,
    caches: cachesMock,
    fetch: fetchImpl,
    Response: {
      error: () => ({ type: "error", status: 0 }),
    },
    Object,
    Array,
    JSON,
    Promise,
  };

  vm.runInNewContext(SW_SOURCE, context, { filename: "public/sw.js" });

  async function dispatch(type, event = {}) {
    const handlers = listeners.get(type) ?? [];
    assert.ok(handlers.length > 0, `listener '${type}' deve existir no sw.js`);
    const waitPromises = [];
    let respondWithPromise = null;
    const enrichedEvent = {
      ...event,
      waitUntil(promise) {
        waitPromises.push(Promise.resolve(promise));
      },
      respondWith(promise) {
        respondWithPromise = Promise.resolve(promise);
      },
    };
    for (const handler of handlers) {
      handler(enrichedEvent);
    }
    await Promise.all(waitPromises);
    return {
      respondWithPromise,
    };
  }

  return {
    dispatch,
    shownNotifications,
    openWindowCalls,
    addedAssets,
    deletedCaches,
    get skipWaitingCalled() {
      return skipWaitingCalled;
    },
    get claimCalled() {
      return claimCalled;
    },
  };
}

describe("Service Worker public/sw.js — Push, Click e Offline", () => {
  test("confirma rotas reais de Agenda e A Receber no repositório", () => {
    assert.equal(
      fs.existsSync(path.join(ROOT, "src", "app", "calendario", "page.tsx")),
      true,
      "rota /calendario deve existir",
    );
    assert.equal(
      fs.existsSync(path.join(ROOT, "src", "app", "pagamentos", "page.tsx")),
      true,
      "rota real /pagamentos (A Receber) deve existir",
    );
  });

  test("preserva comportamento de install, activate e fallback offline sem gravar cache.put", async () => {
    assert.doesNotMatch(SW_SOURCE, /cache\.put\(/);

    const offlineErrHarness = createSwHarness({
      fetchImpl: async () => {
        throw new Error("offline");
      },
    });

    await offlineErrHarness.dispatch("install");
    assert.equal(offlineErrHarness.skipWaitingCalled, true);
    assert.ok(offlineErrHarness.addedAssets.includes("/offline"));
    assert.ok(offlineErrHarness.addedAssets.includes("/icons/icon-192.png"));

    await offlineErrHarness.dispatch("activate");
    assert.equal(offlineErrHarness.claimCalled, true);
    assert.deepEqual(offlineErrHarness.deletedCaches, ["meuplantao-offline-v0"]);

    const navRes = await offlineErrHarness.dispatch("fetch", {
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://meuplantao.pro/calendario",
      },
    });
    assert.ok(navRes.respondWithPromise);
    const resolved = await navRes.respondWithPromise;
    assert.equal(resolved.url, "https://meuplantao.pro/offline");

    const apiRes = await offlineErrHarness.dispatch("fetch", {
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://meuplantao.pro/api/notifications/push",
      },
    });
    assert.equal(apiRes.respondWithPromise, null, "/api/ não deve ser interceptado");

    const authRes = await offlineErrHarness.dispatch("fetch", {
      request: {
        method: "GET",
        mode: "navigate",
        url: "https://meuplantao.pro/auth/callback",
      },
    });
    assert.equal(authRes.respondWithPromise, null, "/auth/ não deve ser interceptado");
  });

  test("push aceita JSON fechado {kind:'shift'|'overdue',tag} com texto genérico fixo e tag validada", async () => {
    const h = createSwHarness();
    const maxTag = "shift:" + "a".repeat(90);
    assert.equal(maxTag.length, 96);

    await h.dispatch("push", {
      data: {
        text: () => JSON.stringify({ kind: "shift", tag: maxTag }),
      },
    });
    await h.dispatch("push", {
      data: {
        text: () => JSON.stringify({ kind: "overdue", tag: "overdue:2026-12-01" }),
      },
    });

    assert.equal(h.shownNotifications.length, 2);

    const [shiftNotif, overdueNotif] = h.shownNotifications;
    assert.equal(shiftNotif.options.tag, maxTag);
    assert.deepEqual({ ...shiftNotif.options.data }, { kind: "shift" });
    assert.equal(shiftNotif.options.icon, "/icons/icon-192.png");

    assert.equal(overdueNotif.options.tag, "overdue:2026-12-01");
    assert.deepEqual({ ...overdueNotif.options.data }, { kind: "overdue" });

    for (const notif of h.shownNotifications) {
      const text = `${notif.title} ${notif.options.body}`;
      assert.doesNotMatch(text, /R\$|\d/, "texto fixo não pode conter valores ou horários específicos");
      assert.doesNotMatch(text, /Hospital|Clínica|Dr\.|Dra\./i, "texto não deve vazar local ou pessoa");
    }
  });

  test("push rejeita payloads inválidos, campos extras, HTML/script, kind inválido e tag fora do padrão/limite", async () => {
    const h = createSwHarness();
    const invalidEvents = [
      {},
      { data: { text: () => "" } },
      { data: { text: () => "{invalid-json" } },
      { data: { text: () => "null" } },
      { data: { text: () => "[]" } },
      { data: { text: () => JSON.stringify({ kind: "shift" }) } },
      {
        data: {
          text: () =>
            JSON.stringify({ kind: "shift", tag: "t1", url: "https://evil.example/phish" }),
        },
      },
      {
        data: {
          text: () => JSON.stringify({ kind: "shift", tag: "t1", body: "Valor R$ 900" }),
        },
      },
      {
        data: {
          text: () => '{"kind":"shift","tag":"t1","__proto__":{"admin":true}}',
        },
      },
      { data: { text: () => JSON.stringify({ kind: "toString", tag: "t1" }) } },
      { data: { text: () => JSON.stringify({ kind: "unknown", tag: "t1" }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: "" }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: "tag com espaco" }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: "shift/../../evil" }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: "<script>alert(1)</script>" }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: 123 }) } },
      { data: { text: () => JSON.stringify({ kind: "shift", tag: "a".repeat(97) }) } },
      {
        data: {
          text: () => JSON.stringify({ kind: "shift", tag: "b".repeat(600) }),
        },
      },
    ];

    for (const ev of invalidEvents) {
      await h.dispatch("push", ev);
    }

    assert.equal(h.shownNotifications.length, 0);
  });

  test("push não falha mesmo se showNotification rejeitar", async () => {
    const h = createSwHarness({
      showNotificationError: new Error("permission denied"),
    });
    await h.dispatch("push", {
      data: { text: () => JSON.stringify({ kind: "shift", tag: "shift:1" }) },
    });
    assert.equal(h.shownNotifications.length, 0);
  });

  test("notificationclick com app fechado abre rotas locais fixas /calendario e /pagamentos", async () => {
    const h = createSwHarness();
    let closedCount = 0;

    await h.dispatch("notificationclick", {
      notification: {
        data: { kind: "shift" },
        close: () => {
          closedCount += 1;
        },
      },
    });
    await h.dispatch("notificationclick", {
      notification: {
        data: { kind: "overdue" },
        close: () => {
          closedCount += 1;
        },
      },
    });

    assert.equal(closedCount, 2);
    assert.deepEqual(h.openWindowCalls, [
      "https://meuplantao.pro/calendario",
      "https://meuplantao.pro/pagamentos",
    ]);
  });

  test("notificationclick foca/navega cliente existente na mesma origem e ignora URL externa", async () => {
    const focused = [];
    const navigated = [];

    const externalClient = {
      url: "https://evil.example/pagamentos",
      focused: true,
      async focus() {
        focused.push("external");
      },
      async navigate(url) {
        navigated.push(`external:${url}`);
        return externalClient;
      },
    };
    const dashboardClient = {
      url: "https://meuplantao.pro/dashboard",
      focused: false,
      async focus() {
        focused.push("dashboard");
      },
      async navigate(url) {
        navigated.push(url);
        return { ...dashboardClient, url };
      },
    };

    const h = createSwHarness({
      clientsList: [externalClient, dashboardClient],
    });

    await h.dispatch("notificationclick", {
      notification: {
        data: { kind: "overdue", url: "https://evil.example/steal" },
        close() {},
      },
    });

    assert.deepEqual(navigated, ["https://meuplantao.pro/pagamentos"]);
    assert.deepEqual(focused, ["dashboard"]);
    assert.deepEqual(h.openWindowCalls, []);
  });

  test("notificationclick prefere janela já na rota alvo sem forçar navigate", async () => {
    const events = [];
    const otherTab = {
      url: "https://meuplantao.pro/dashboard",
      focused: true,
      async focus() {
        events.push("focus:dashboard");
      },
      async navigate(url) {
        events.push(`navigate:${url}`);
        return otherTab;
      },
    };
    const calendarTab = {
      url: "https://meuplantao.pro/calendario",
      focused: false,
      async focus() {
        events.push("focus:calendario");
      },
      async navigate(url) {
        events.push(`navigate-cal:${url}`);
        return calendarTab;
      },
    };

    const h = createSwHarness({ clientsList: [otherTab, calendarTab] });
    await h.dispatch("notificationclick", {
      notification: { data: { kind: "shift" }, close() {} },
    });

    assert.deepEqual(events, ["focus:calendario"]);
    assert.deepEqual(h.openWindowCalls, []);
  });

  test("notificationclick trata falhas de navigate e focus fazendo fallback seguro para openWindow", async () => {
    const failingNavClient = {
      url: "https://meuplantao.pro/dashboard",
      async navigate() {
        throw new Error("cannot navigate discarded tab");
      },
      async focus() {},
    };
    const h1 = createSwHarness({ clientsList: [failingNavClient] });
    await h1.dispatch("notificationclick", {
      notification: { data: { kind: "shift" }, close() {} },
    });
    assert.deepEqual(h1.openWindowCalls, ["https://meuplantao.pro/calendario"]);

    const nullNavClient = {
      url: "https://meuplantao.pro/dashboard",
      async navigate() {
        return null;
      },
      async focus() {
        throw new Error("should not focus null navigate");
      },
    };
    const hNull = createSwHarness({ clientsList: [nullNavClient] });
    await hNull.dispatch("notificationclick", {
      notification: { data: { kind: "overdue" }, close() {} },
    });
    assert.deepEqual(hNull.openWindowCalls, ["https://meuplantao.pro/pagamentos"]);

    const failingFocusClient = {
      url: "https://meuplantao.pro/pagamentos",
      async focus() {
        throw new Error("focus not allowed");
      },
    };
    const h2 = createSwHarness({ clientsList: [failingFocusClient] });
    await h2.dispatch("notificationclick", {
      notification: { data: { kind: "overdue" }, close() {} },
    });
    assert.deepEqual(h2.openWindowCalls, ["https://meuplantao.pro/pagamentos"]);

    const totalFailure = createSwHarness({
      matchAllError: new Error("matchAll unavailable"),
      openWindowError: new Error("popup blocked"),
    });
    await totalFailure.dispatch("notificationclick", {
      notification: { data: { kind: "shift" }, close() {} },
    });
    assert.deepEqual(totalFailure.openWindowCalls, ["https://meuplantao.pro/calendario"]);
  });

  test("notificationclick nunca abre destino arbitrário se notification.data for inválido", async () => {
    const h = createSwHarness();
    for (const badNotification of [
      null,
      {},
      { data: null },
      { data: { url: "https://evil.example/attack" } },
      { data: { kind: "custom", url: "https://evil.example/attack" } },
      { data: { kind: "toString" } },
    ]) {
      await h.dispatch("notificationclick", {
        notification:
          badNotification === null ? null : { ...badNotification, close() {} },
      });
    }
    assert.deepEqual(h.openWindowCalls, []);
  });
});
