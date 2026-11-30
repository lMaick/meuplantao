import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import test, { describe } from "node:test";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/supabase/client") {
      return {
        url: "data:text/javascript,export const createClient = () => globalThis.__dalTestClient",
        shortCircuit: true,
      };
    }
    if (specifier.startsWith("@/")) {
      const base = new URL(`../src/${specifier.slice(2)}`, import.meta.url);
      const url = fs.existsSync(new URL(`${base.href}.ts`)) ? `${base.href}.ts` : `${base.href}/index.ts`;
      return nextResolve(url, context);
    }
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !specifier.endsWith(".ts") &&
      !specifier.endsWith(".js") &&
      !specifier.endsWith(".mjs") &&
      !specifier.endsWith(".json")
    ) {
      const parentUrl = context.parentURL ? new URL(context.parentURL) : new URL(import.meta.url);
      const resolved = new URL(specifier, parentUrl);
      if (fs.existsSync(new URL(`${resolved.href}.ts`))) {
        return nextResolve(`${resolved.href}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  createDataCache,
  DEFAULT_FRESH_TTL_MS,
  MAX_STALE_TTL_MS,
  clearDataCache,
  fetchCachedResource,
  getCachedResource,
} = await import("../src/lib/cache/data-cache.ts");

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("createDataCache", () => {
  test("hit, miss, TTL fresh (15s), expiração stale (5min) e force: true", async () => {
    const cache = createDataCache({ isEnabled: () => true });
    let now = 1_000_000;
    let calls = 0;

    assert.equal(cache.get("shifts", now), null);
    assert.equal(cache.isFresh("shifts", DEFAULT_FRESH_TTL_MS, now), false);

    const first = await cache.fetch(
      "shifts",
      "user-a",
      async () => {
        calls++;
        return [{ id: "s1" }];
      },
      { now },
    );
    assert.deepEqual(first, [{ id: "s1" }]);
    assert.equal(calls, 1);

    // Dentro de 15s (fresh): retorna do cache sem novo fetch
    now += DEFAULT_FRESH_TTL_MS;
    assert.equal(cache.isFresh("shifts", DEFAULT_FRESH_TTL_MS, now), true);
    const second = await cache.fetch(
      "shifts",
      "user-a",
      async () => {
        calls++;
        return [{ id: "s2" }];
      },
      { now },
    );
    assert.deepEqual(second, [{ id: "s1" }]);
    assert.equal(calls, 1);

    // Passou de 15s, mas dentro de 5min: get() ainda devolve stale e fetch() atualiza
    now += 1;
    assert.equal(cache.isFresh("shifts", DEFAULT_FRESH_TTL_MS, now), false);
    assert.deepEqual(cache.get("shifts", now), [{ id: "s1" }]);

    const refreshed = await cache.fetch(
      "shifts",
      "user-a",
      async () => {
        calls++;
        return [{ id: "s2" }];
      },
      { now },
    );
    assert.deepEqual(refreshed, [{ id: "s2" }]);
    assert.equal(calls, 2);

    // force: true ignora fresh TTL e refaz fetch
    const forced = await cache.fetch(
      "shifts",
      "user-a",
      async () => {
        calls++;
        return [{ id: "s3" }];
      },
      { force: true, now },
    );
    assert.deepEqual(forced, [{ id: "s3" }]);
    assert.equal(calls, 3);

    // Após 5min (MAX_STALE_TTL_MS): expira e get() retorna null
    assert.equal(cache.get("shifts", now + MAX_STALE_TTL_MS + 1), null);
  });

  test("deduplica fetches simultâneos para o mesmo recurso e usuário", async () => {
    const cache = createDataCache({ isEnabled: () => true });
    let calls = 0;
    let resolveFetch;
    const fetcher = () => {
      calls++;
      return new Promise((resolve) => {
        resolveFetch = resolve;
      });
    };

    const p1 = cache.fetch("places", "user-a", fetcher, { now: 1000 });
    const p2 = cache.fetch("places", "user-a", fetcher, { now: 1000 });
    const p3 = cache.fetch("places", "user-a", fetcher, { now: 1000 });

    await Promise.resolve();
    assert.equal(calls, 1);

    resolveFetch([{ id: "p1" }]);
    assert.deepEqual(await Promise.all([p1, p2, p3]), [[{ id: "p1" }], [{ id: "p1" }], [{ id: "p1" }]]);
    assert.equal(calls, 1);
  });

  test("guarda de generation impede fetch lento pré-invalidate de sobrescrever cache", async () => {
    const cache = createDataCache({ isEnabled: () => true });
    let resolveSlow;
    const slowPromise = cache.fetch(
      "obligations",
      "user-a",
      () =>
        new Promise((resolve) => {
          resolveSlow = resolve;
        }),
      { now: 1000 },
    );

    await Promise.resolve();
    cache.invalidate("obligations");
    resolveSlow([{ id: "old-obligation" }]);

    const resolved = await slowPromise;
    assert.deepEqual(resolved, [{ id: "old-obligation" }]);
    assert.equal(cache.get("obligations", 1000), null);
  });

  test("isolamento estrito Usuário A vs Usuário B e clear()", async () => {
    const cache = createDataCache({ isEnabled: () => true });

    await cache.fetch("contacts", "user-a", async () => [{ id: "ca" }], { now: 1000 });
    assert.equal(cache.getActiveUserId(), "user-a");
    assert.deepEqual(cache.get("contacts", 1000), [{ id: "ca" }]);

    // Trocar para user-b limpa entradas de user-a imediatamente
    cache.setActiveUser("user-b");
    assert.equal(cache.getActiveUserId(), "user-b");
    assert.equal(cache.get("contacts", 1000), null);

    await cache.fetch("contacts", "user-b", async () => [{ id: "cb" }], { now: 1000 });
    assert.deepEqual(cache.get("contacts", 1000), [{ id: "cb" }]);

    cache.clear();
    assert.equal(cache.getActiveUserId(), null);
    assert.equal(cache.get("contacts", 1000), null);
  });

  test("modo desabilitado (SSR) não armazena cache nem retorna entradas", async () => {
    const cache = createDataCache({ isEnabled: () => false });
    let calls = 0;

    cache.setActiveUser("user-a");
    assert.equal(cache.getActiveUserId(), null);
    assert.equal(cache.get("shifts"), null);
    assert.equal(cache.isFresh("shifts"), false);

    const a = await cache.fetch("shifts", "user-a", async () => {
      calls++;
      return [{ id: "1" }];
    });
    const b = await cache.fetch("shifts", "user-a", async () => {
      calls++;
      return [{ id: "2" }];
    });

    assert.equal(calls, 2);
    assert.deepEqual(a, [{ id: "1" }]);
    assert.deepEqual(b, [{ id: "2" }]);
    assert.equal(cache.get("shifts"), null);
  });
});

describe("getAuthenticatedUserId e invalidação em auth", () => {
  test("usa getSession() sem chamar getUser(), deduplica chamadas simultâneas e limpa no SIGNED_OUT", async () => {
    let getSessionCalls = 0;
    let getUserCalls = 0;
    const authListeners = [];

    globalThis.window = {};
    globalThis.__dalTestClient = {
      auth: {
        onAuthStateChange: (cb) => {
          authListeners.push(cb);
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
        getSession: async () => {
          getSessionCalls++;
          return { data: { session: { user: { id: "user-session-1" } } }, error: null };
        },
        getUser: async () => {
          getUserCalls++;
          return { data: { user: { id: "user-from-getuser" } }, error: null };
        },
      },
    };

    try {
      const { getAuthenticatedUserId } = await import("../src/lib/dal.ts");

      // 5 chamadas simultâneas (como no dashboard/pagamentos) -> 1 resolução de sessão
      const ids = await Promise.all([
        getAuthenticatedUserId(),
        getAuthenticatedUserId(),
        getAuthenticatedUserId(),
        getAuthenticatedUserId(),
        getAuthenticatedUserId(),
      ]);

      assert.deepEqual(ids, [
        "user-session-1",
        "user-session-1",
        "user-session-1",
        "user-session-1",
        "user-session-1",
      ]);
      assert.equal(getSessionCalls, 1);
      assert.equal(getUserCalls, 0);
      assert.equal(authListeners.length, 1);

      // Popula cache padrão para esse usuário e valida limpeza via SIGNED_OUT
      await fetchCachedResource("places", "user-session-1", async () => [{ id: "place-1" }]);
      assert.deepEqual(getCachedResource("places"), [{ id: "place-1" }]);

      authListeners[0]("SIGNED_OUT", null);
      assert.equal(getCachedResource("places"), null);
    } finally {
      clearDataCache();
      delete globalThis.window;
      delete globalThis.__dalTestClient;
    }
  });

  test("cai em getUser() quando getSession() retorna sessão nula ou não existe", async () => {
    let getSessionCalls = 0;
    let getUserCalls = 0;

    globalThis.window = {};
    globalThis.__dalTestClient = {
      auth: {
        getSession: async () => {
          getSessionCalls++;
          return { data: { session: null }, error: null };
        },
        getUser: async () => {
          getUserCalls++;
          return { data: { user: { id: "user-fallback-1" } }, error: null };
        },
      },
    };

    try {
      const { getAuthenticatedUserId } = await import("../src/lib/dal.ts");
      const idFromNullSession = await getAuthenticatedUserId();
      assert.equal(idFromNullSession, "user-fallback-1");
      assert.equal(getSessionCalls, 1);
      assert.equal(getUserCalls, 1);

      // Agora sem getSession na interface auth
      globalThis.__dalTestClient = {
        auth: {
          getUser: async () => {
            getUserCalls++;
            return { data: { user: { id: "user-fallback-2" } }, error: null };
          },
        },
      };

      const idWithoutGetSession = await getAuthenticatedUserId();
      assert.equal(idWithoutGetSession, "user-fallback-2");
      assert.equal(getUserCalls, 2);
    } finally {
      clearDataCache();
      delete globalThis.window;
      delete globalThis.__dalTestClient;
    }
  });
});

describe("Contratos estáticos: isolamento user_id, invalidação DAL e hidratação das 6 telas", () => {
  test("módulos do DAL usam import relativo, preservam .eq('user_id', ...) e invalidam recursos corretos", () => {
    const dalSpecs = [
      {
        file: "src/lib/shifts/index.ts",
        resource: '"shifts"',
        mutations: [/invalidateCache\("shifts", "obligations"\)/g],
        minInvalidations: 2,
      },
      {
        file: "src/lib/obligations/index.ts",
        resource: '"obligations"',
        mutations: [/invalidateCache\("obligations", "payments"\)/g],
        minInvalidations: 3,
      },
      {
        file: "src/lib/payments/index.ts",
        resource: '"payments"',
        mutations: [/invalidateCache\("payments", "obligations"\)/g],
        minInvalidations: 2,
      },
      {
        file: "src/lib/places/index.ts",
        resource: '"places"',
        mutations: [/invalidateCache\("places"\)/g],
        minInvalidations: 3,
      },
      {
        file: "src/lib/contacts/index.ts",
        resource: '"contacts"',
        mutations: [/invalidateCache\("contacts"\)/g],
        minInvalidations: 3,
      },
      {
        file: "src/lib/shifts/templates.ts",
        resource: '"shift_templates"',
        mutations: [/invalidateCache\("shift_templates"\)/g],
        minInvalidations: 1,
      },
    ];

    for (const spec of dalSpecs) {
      const src = read(spec.file);
      assert.match(src, /from "\.\.\/cache\/data-cache"/, `${spec.file} deve usar import relativo`);
      assert.match(src, new RegExp(`fetchCachedResource\\(\\s*${spec.resource}`), `${spec.file} usa fetchCachedResource`);
      assert.match(src, /\.eq\("user_id",\s*(u|userId)\)/, `${spec.file} deve filtrar por user_id`);
      const count = spec.mutations.reduce((acc, re) => acc + (src.match(re) ?? []).length, 0);
      assert.ok(count >= spec.minInvalidations, `${spec.file} deve invalidar ${spec.minInvalidations} mutações`);
    }

    const payments = read("src/lib/payments/index.ts");
    assert.match(payments, /listObligations\(\)/, "listPayments deve reaproveitar listObligations()");
    assert.match(read("src/lib/auth/logout-button.tsx"), /clearDataCache\(\)/);
  });

  test("as 6 telas principais leem cache inicial com getCachedResource e botão de retry usa force: true", () => {
    for (const file of [
      "src/components/dashboard/dashboard.tsx",
      "src/app/calendario/page.tsx",
      "src/components/shifts/shift-calendar.tsx",
      "src/components/payments/payments-page.tsx",
      "src/app/historico/page.tsx",
      "src/lib/places/places-page.tsx",
      "src/components/contacts/contacts-page.tsx",
    ]) {
      assert.match(read(file), /getCachedResource/, `${file} deve inicializar do cache`);
    }

    assert.match(read("src/components/dashboard/dashboard.tsx"), /load\(\{\s*force:\s*true\s*\}\)/);
    assert.match(read("src/app/calendario/page.tsx"), /load\(\{\s*force:\s*true\s*\}\)/);
    assert.match(read("src/lib/places/places-page.tsx"), /refresh\(\{\s*force:\s*true\s*\}\)/);
  });
});
