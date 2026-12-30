import { createQueryCache, queryCache } from 'shared/hooks/api/cache';
import { storeAuthToken, removeStoredAuthToken } from 'shared/utils/authToken';

describe('createQueryCache', () => {
  test('evicts the least-recently-used entry when maxEntries is exceeded', () => {
    const cache = createQueryCache({ maxEntries: 2, ttlMs: 0 });

    cache.set('/issues/1', { data: { id: 1 } });
    cache.set('/issues/2', { data: { id: 2 } });
    // Touch /issues/1 so /issues/2 becomes the least-recently-used entry.
    expect(cache.get('/issues/1')).toEqual({ data: { id: 1 } });

    cache.set('/issues/3', { data: { id: 3 } });

    expect(cache.size()).toBe(2);
    expect(cache.get('/issues/2')).toBeUndefined();
    expect(cache.get('/issues/1')).toEqual({ data: { id: 1 } });
    expect(cache.get('/issues/3')).toEqual({ data: { id: 3 } });
  });

  test('expires entries after ttlMs and purges them before LRU eviction', () => {
    let clock = 1000;
    const cache = createQueryCache({ maxEntries: 2, ttlMs: 500, now: () => clock });

    cache.set('/old', { data: 'old' });
    clock = 1300;
    cache.set('/fresh', { data: 'fresh' });

    // Advance past /old's TTL (1000 + 500 = 1500), while /fresh is still valid until 1800.
    clock = 1600;
    cache.set('/newest', { data: 'newest' });

    expect(cache.size()).toBe(2);
    expect(cache.get('/old')).toBeUndefined();
    expect(cache.get('/fresh')).toEqual({ data: 'fresh' });
    expect(cache.get('/newest')).toEqual({ data: 'newest' });

    // Advance past /fresh's TTL; get() drops it lazily.
    clock = 1800;
    expect(cache.get('/fresh')).toBeUndefined();
  });

  test('invalidates entries by exact key, predicate, or RegExp', () => {
    const cache = createQueryCache({ maxEntries: 10, ttlMs: 0 });
    cache.set('/project', { data: 'p' });
    cache.set('/projects', { data: 'ps' });
    cache.set('/issues/1', { data: 'i1' });
    cache.set('/issues/2', { data: 'i2' });
    cache.set('/currentUser', { data: 'u' });

    cache.invalidate('/issues/1');
    expect(cache.get('/issues/1')).toBeUndefined();
    expect(cache.get('/issues/2')).toEqual({ data: 'i2' });

    cache.invalidate((key) => key === '/project' || key.startsWith('/issues'));
    expect(cache.get('/project')).toBeUndefined();
    expect(cache.get('/issues/2')).toBeUndefined();
    expect(cache.get('/projects')).toEqual({ data: 'ps' });

    cache.invalidate(/^\/proj/);
    expect(cache.get('/projects')).toBeUndefined();
    expect(cache.get('/currentUser')).toEqual({ data: 'u' });
  });

  test('rejects stale writes whose expectedGeneration predates clear()', () => {
    const cache = createQueryCache({ maxEntries: 10, ttlMs: 0 });
    const genBeforeLogout = cache.getGeneration();

    cache.set('/project', { data: 'user-a' }, genBeforeLogout);
    cache.clear();

    expect(cache.size()).toBe(0);
    expect(cache.get('/project')).toBeUndefined();

    // A late in-flight response from before clear() must not repopulate the cache.
    const wroteStale = cache.set('/project', { data: 'user-a-late' }, genBeforeLogout);
    expect(wroteStale).toBe(false);
    expect(cache.get('/project')).toBeUndefined();

    // A fresh request under the new generation succeeds.
    const genAfterLogout = cache.getGeneration();
    expect(cache.set('/project', { data: 'user-b' }, genAfterLogout)).toBe(true);
    expect(cache.get('/project')).toEqual({ data: 'user-b' });
  });
});

describe('authToken cache clearing on logout and account switch', () => {
  const originalLocalStorage = global.localStorage;
  let storage;

  beforeEach(() => {
    storage = new Map();
    global.localStorage = {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
      clear: () => storage.clear(),
    };
    queryCache.clear();
  });

  afterEach(() => {
    queryCache.clear();
    global.localStorage = originalLocalStorage;
  });

  test('clears queryCache when logging out via removeStoredAuthToken', () => {
    storeAuthToken('token-user-a');
    queryCache.set('/project', { data: { project: { id: 1 } } });
    queryCache.set('/currentUser', { data: { currentUser: { id: 1 } } });

    removeStoredAuthToken();

    expect(queryCache.size()).toBe(0);
    expect(queryCache.get('/project')).toBeUndefined();
    expect(queryCache.get('/currentUser')).toBeUndefined();
  });

  test('clears queryCache when storing a different auth token without explicit logout', () => {
    storeAuthToken('token-user-a');
    queryCache.set('/project', { data: { project: { id: 1 } } });

    // Storing the same token preserves warm cache.
    storeAuthToken('token-user-a');
    expect(queryCache.get('/project')).toEqual({ data: { project: { id: 1 } } });

    // Switching to another account clears the previous user's cache.
    storeAuthToken('token-user-b');
    expect(queryCache.size()).toBe(0);
    expect(queryCache.get('/project')).toBeUndefined();
  });
});
