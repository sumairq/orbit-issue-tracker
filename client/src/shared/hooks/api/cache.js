const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_TTL_MS = 5 * 60 * 1000;

export const createQueryCache = ({
  maxEntries = DEFAULT_MAX_ENTRIES,
  ttlMs = DEFAULT_TTL_MS,
  now = Date.now,
} = {}) => {
  const entries = new Map();
  let generation = 0;

  const isExpired = (entry) => ttlMs > 0 && now() - entry.storedAt >= ttlMs;

  const get = (key) => {
    const entry = entries.get(key);
    if (!entry) return undefined;

    if (isExpired(entry)) {
      entries.delete(key);
      return undefined;
    }

    // Refresh LRU recency by moving the accessed entry to the end of the Map.
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  };

  const set = (key, value, expectedGeneration) => {
    if (expectedGeneration !== undefined && expectedGeneration !== generation) {
      return false;
    }

    if (maxEntries <= 0) {
      entries.clear();
      return false;
    }

    if (entries.has(key)) {
      entries.delete(key);
    } else if (entries.size >= maxEntries) {
      // Purge expired entries first before evicting the least-recently-used key.
      for (const [entryKey, entry] of entries) {
        if (isExpired(entry)) {
          entries.delete(entryKey);
        }
      }
      while (entries.size >= maxEntries) {
        const oldestKey = entries.keys().next().value;
        entries.delete(oldestKey);
      }
    }

    entries.set(key, { value, storedAt: now() });
    return true;
  };

  const invalidate = (matcher) => {
    if (typeof matcher === 'string') {
      entries.delete(matcher);
      return;
    }

    if (typeof matcher === 'function') {
      for (const key of Array.from(entries.keys())) {
        if (matcher(key)) {
          entries.delete(key);
        }
      }
      return;
    }

    if (matcher instanceof RegExp) {
      for (const key of Array.from(entries.keys())) {
        if (matcher.test(key)) {
          entries.delete(key);
        }
      }
    }
  };

  const clear = () => {
    entries.clear();
    generation += 1;
  };

  const getGeneration = () => generation;

  const size = () => entries.size;

  return {
    get,
    set,
    invalidate,
    clear,
    getGeneration,
    size,
  };
};

export const queryCache = createQueryCache();
