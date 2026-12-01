export type CacheResource =
  | "shifts"
  | "payments"
  | "obligations"
  | "places"
  | "contacts"
  | "shift_templates"
  | "shift_handoffs";

export const DEFAULT_FRESH_TTL_MS = 15_000;
export const MAX_STALE_TTL_MS = 5 * 60_000;

type CacheEntry<T> = {
  userId: string;
  data: T;
  updatedAt: number;
};

type InflightEntry<T> = {
  userId: string;
  generation: number;
  promise: Promise<T>;
};

export type DataCache = {
  getActiveUserId: () => string | null;
  setActiveUser: (userId: string | null) => void;
  clear: () => void;
  invalidate: (...resources: CacheResource[]) => void;
  get: <T>(resource: CacheResource, now?: number) => T | null;
  isFresh: (resource: CacheResource, ttlMs?: number, now?: number) => boolean;
  fetch: <T>(
    resource: CacheResource,
    userId: string,
    fetcher: () => Promise<T>,
    options?: { force?: boolean; freshTtlMs?: number; now?: number },
  ) => Promise<T>;
};

export function createDataCache(options?: { isEnabled?: () => boolean }): DataCache {
  const isEnabled = options?.isEnabled ?? (() => typeof window !== "undefined");

  let activeUserId: string | null = null;
  const entries = new Map<CacheResource, CacheEntry<unknown>>();
  const inflight = new Map<CacheResource, InflightEntry<unknown>>();
  const generations = new Map<CacheResource, number>();

  function nextGeneration(resource: CacheResource): number {
    const next = (generations.get(resource) ?? 0) + 1;
    generations.set(resource, next);
    return next;
  }

  function currentGeneration(resource: CacheResource): number {
    return generations.get(resource) ?? 0;
  }

  function clear(): void {
    activeUserId = null;
    entries.clear();
    inflight.clear();
    for (const resource of [
      "shifts",
      "payments",
      "obligations",
      "places",
      "contacts",
      "shift_templates",
      "shift_handoffs",
    ] as const) {
      nextGeneration(resource);
    }
  }

  function setActiveUser(userId: string | null): void {
    if (!isEnabled()) return;
    if (!userId) {
      clear();
      return;
    }
    if (activeUserId !== null && activeUserId !== userId) {
      clear();
    }
    activeUserId = userId;
  }

  function invalidate(...resources: CacheResource[]): void {
    for (const resource of resources) {
      nextGeneration(resource);
      entries.delete(resource);
      inflight.delete(resource);
    }
  }

  function get<T>(resource: CacheResource, now = Date.now()): T | null {
    if (!isEnabled() || !activeUserId) return null;
    const entry = entries.get(resource);
    if (!entry || entry.userId !== activeUserId) return null;
    if (now - entry.updatedAt > MAX_STALE_TTL_MS) {
      entries.delete(resource);
      return null;
    }
    return entry.data as T;
  }

  function isFresh(resource: CacheResource, ttlMs = DEFAULT_FRESH_TTL_MS, now = Date.now()): boolean {
    if (!isEnabled() || !activeUserId) return false;
    const entry = entries.get(resource);
    if (!entry || entry.userId !== activeUserId) return false;
    return now - entry.updatedAt <= ttlMs;
  }

  async function fetchResource<T>(
    resource: CacheResource,
    userId: string,
    fetcher: () => Promise<T>,
    fetchOptions?: { force?: boolean; freshTtlMs?: number; now?: number },
  ): Promise<T> {
    if (!isEnabled()) {
      return fetcher();
    }

    setActiveUser(userId);
    const now = fetchOptions?.now ?? Date.now();
    const force = fetchOptions?.force ?? false;
    const freshTtlMs = fetchOptions?.freshTtlMs ?? DEFAULT_FRESH_TTL_MS;

    if (!force && isFresh(resource, freshTtlMs, now)) {
      const cached = get<T>(resource, now);
      if (cached !== null) return cached;
    }

    const gen = currentGeneration(resource);
    const existing = inflight.get(resource);
    if (!force && existing && existing.userId === userId && existing.generation === gen) {
      return existing.promise as Promise<T>;
    }

    const requestGen = force ? nextGeneration(resource) : gen;
    const promise = Promise.resolve()
      .then(fetcher)
      .then((data) => {
        if (activeUserId === userId && currentGeneration(resource) === requestGen) {
          entries.set(resource, { userId, data, updatedAt: fetchOptions?.now ?? Date.now() });
        }
        return data;
      })
      .finally(() => {
        const current = inflight.get(resource);
        if (current && current.promise === promise) {
          inflight.delete(resource);
        }
      });

    inflight.set(resource, { userId, generation: requestGen, promise });
    return promise;
  }

  return {
    getActiveUserId: () => (isEnabled() ? activeUserId : null),
    setActiveUser,
    clear,
    invalidate,
    get,
    isFresh,
    fetch: fetchResource,
  };
}

const defaultCache = createDataCache();

export function setCacheUser(userId: string | null): void {
  defaultCache.setActiveUser(userId);
}

export function clearDataCache(): void {
  defaultCache.clear();
}

export function invalidateCache(...resources: CacheResource[]): void {
  defaultCache.invalidate(...resources);
}

export function getCachedResource<T>(resource: CacheResource, now?: number): T | null {
  return defaultCache.get<T>(resource, now);
}

export function isResourceFresh(resource: CacheResource, ttlMs?: number, now?: number): boolean {
  return defaultCache.isFresh(resource, ttlMs, now);
}

export function fetchCachedResource<T>(
  resource: CacheResource,
  userId: string,
  fetcher: () => Promise<T>,
  options?: { force?: boolean; freshTtlMs?: number; now?: number },
): Promise<T> {
  return defaultCache.fetch(resource, userId, fetcher, options);
}
