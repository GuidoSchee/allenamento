import { getCycle, isNewer, keys, validRecord } from './records.js';
import { days } from './plan.js';

const request = operation => new Promise((resolve, reject) => {
  operation.onsuccess = () => resolve(operation.result);
  operation.onerror = () => reject(operation.error);
});

export async function openStorage(project) {
  // Scope is also stored on each row so tabs for different pages can share the origin safely.
  const writer = crypto.randomUUID();
  const opening = indexedDB.open('flexrep-v4:' + location.pathname.replace(/[^/]+\.html$/, ''), 1);
  const db = await new Promise((resolve, reject) => {
    opening.onupgradeneeded = () => {
      const store = opening.result.createObjectStore('records', { keyPath: ['scope', 'id'] });
      store.createIndex('byScope', 'scope');
      store.createIndex('pending', ['scope', 'pending']);
      opening.result.createObjectStore('settings');
    };
    opening.onblocked = () => reject(new Error('Chiudi le altre schede di FlexRep e riprova.'));
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  db.onversionchange = () => db.close();
  const changes = 'BroadcastChannel' in window ? new BroadcastChannel(db.name) : null;
  let observed = 0;
  const scopeFor = uid => uid ? project + ':' + uid : 'locale';
  const observe = records => {
    for (const record of records) observed = Math.max(observed, record.clock ?? 0);
    return records;
  };

  async function transaction(stores, mode, action) {
    const tx = db.transaction(stores, mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error ?? new Error('Salvataggio annullato.'));
    });
    try {
      const result = await action(tx);
      await done;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* Already closed. */ }
      await done.catch(() => {});
      throw error;
    }
  }

  function newRecord(scope, id, data, previous) {
    observed = Math.max(Date.now(), observed + 1, (previous?.clock ?? 0) + 1);
    const record = { scope, id, data, writer, clock: observed, pending: scope === 'locale' ? 0 : 1 };
    if (!validRecord(record)) throw new Error('Dati della serie non validi.');
    return record;
  }

  function publish(scope, records) {
    if (records.length) changes?.postMessage({ scope, records });
    return records;
  }

  async function mutate(scope, ids, build, createOnly = false) {
    const result = await transaction(['records'], 'readwrite', async tx => {
      const store = tx.objectStore('records');
      const current = await Promise.all(ids.map(id => request(store.get([scope, id]))));
      const writes = build(new Map(ids.map((id, i) => [id, current[i]])));
      const records = writes.map(([id, data]) => {
        const previous = current[ids.indexOf(id)];
        const record = newRecord(scope, id, data, previous);
        if (createOnly && !previous && record.pending === 1) record.pending = 2;
        return record;
      });
      await Promise.all(records.map(record => request(store.put(record))));
      return records;
    });
    return publish(scope, result);
  }

  async function receive(scope, incoming, isImport = false, skipActive = false) {
    observe(isImport ? [] : incoming);
    const saved = await transaction(['records'], 'readwrite', async tx => {
      const store = tx.objectStore('records');
      // Imports are additive. Preserve the active period when restoring into an existing diary.
      const hadRecords = isImport && skipActive && await request(store.index('byScope').count(scope));
      const existing = await Promise.all(incoming.map(record => request(store.get([scope, record.id]))));
      const updated = [];
      for (let i = 0; i < incoming.length; i++) {
        const { id, data, clock, writer } = incoming[i];
        const local = existing[i];
        if (isImport) {
          if (local || (hadRecords && (id === keys.week || id.startsWith('day:')))) continue;
          const record = newRecord(scope, id, data);
          if (record.pending) record.pending = 2; // Create only on the server.
          updated.push(record);
        } else {
          const remote = { id, data, clock, writer };
          if (local?.pending === 2 || isNewer(remote, local)
              || (local?.pending && local.clock === clock && local.writer === writer)) {
            updated.push({ ...remote, scope, pending: 0 });
          }
        }
      }
      await Promise.all(updated.map(record => request(store.put(record))));
      return updated;
    });
    return publish(scope, saved);
  }

  async function migrateLegacy(saved) {
    if (!saved) return null;
    const result = await transaction(['records', 'settings'], 'readwrite', async tx => {
      const settings = tx.objectStore('settings');
      if (await request(settings.get('legacy-migrated'))) return null;
      const store = tx.objectStore('records');
      const scope = 'locale';
      const current = new Map((await request(store.index('byScope').getAll(scope))).map(record => [record.id, record]));
      const records = [];
      for (const day of days) {
        const cycle = getCycle(current, day.id);
        for (const slot of day.items) {
          if (!Object.hasOwn(saved.done ?? {}, saved.old ? slot.legacy : slot.id)
              || saved.done[saved.old ? slot.legacy : slot.id] !== true) continue;
          const id = keys.legacy(cycle, slot.id);
          if (!current.has(id)) records.push(newRecord(scope, id, true));
        }
      }
      await Promise.all(records.map(record => request(store.put(record))));
      await request(settings.put(true, 'legacy-migrated'));
      return records;
    });
    if (result === null) return null;
    publish('locale', result);
    return { day: saved.active, count: result.length };
  }

  return {
    scopeFor,
    mutate,
    receive,
    migrateLegacy,
    load: scope => transaction(['records'], 'readonly', async tx =>
      observe(await request(tx.objectStore('records').index('byScope').getAll(scope)))),
    pending: scope => transaction(['records'], 'readonly', tx =>
      request(tx.objectStore('records').index('pending').getAll(IDBKeyRange.bound([scope, 1], [scope, 2]), 100))),
    subscribe(callback) {
      if (changes) changes.onmessage = event => {
        const { scope, records } = event.data;
        observe(records);
        callback(scope, records);
      };
    },
  };
}

export function legacyState() {
  try {
    const raw = localStorage.getItem('allenamento-checklist-v2');
    const saved = JSON.parse(raw ?? localStorage.getItem('allenamento-checklist-v1'));
    return saved && typeof saved === 'object' ? { ...saved, old: raw === null } : null;
  } catch {
    return null;
  }
}
