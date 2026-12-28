// Zwischenspeicher, der Tankerkönig schont: gleiche Anfragen gehen höchstens
// einmal pro `ttl` hinaus, und bei Fehlern gibt es die letzten bekannten Daten.
export function createCache({ ttl, maxEntries = 200, now = Date.now }) {
  const entries = new Map();
  const running = new Map();

  return async function cached(key, load) {
    const hit = entries.get(key);
    if (hit && now() - hit.time < ttl) return { ...hit, stale: false };
    if (running.has(key)) return running.get(key);

    const job = (async () => {
      try {
        const entry = { value: await load(), time: now() };
        entries.delete(key);
        entries.set(key, entry);
        if (entries.size > maxEntries) entries.delete(entries.keys().next().value);
        return { ...entry, stale: false };
      } catch (error) {
        if (hit) return { ...hit, stale: true };
        throw error;
      } finally {
        running.delete(key);
      }
    })();
    running.set(key, job);
    return job;
  };
}
