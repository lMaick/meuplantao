const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 60;
const MAX_ENTRIES = 2000;

// Best-effort por instância: limita tentativas de enumeração e excesso de polling.
const entries = new Map<string, { count: number; resetAt: number }>();

export function allowCalendarFeedRequest(key: string, now = Date.now()): boolean {
  const current = entries.get(key);
  if (current && current.resetAt > now && current.count >= MAX_REQUESTS) return false;

  if (!current || current.resetAt <= now) {
    entries.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entries.set(key, { count: current.count + 1, resetAt: current.resetAt });
  }

  if (entries.size > MAX_ENTRIES) {
    for (const [entryKey, entry] of entries) {
      if (entry.resetAt <= now) entries.delete(entryKey);
    }
    while (entries.size > MAX_ENTRIES) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }
  return true;
}

export function resetCalendarFeedRateLimitForTesting(): void {
  entries.clear();
}
