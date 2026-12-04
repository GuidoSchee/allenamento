import { initializeApp } from '../vendor/firebase-app.js';
import { browserLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider,
  indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithPopup, signOut } from '../vendor/firebase-auth.js';
import { collection, doc, initializeFirestore, memoryLocalCache, onSnapshot, runTransaction } from '../vendor/firebase-firestore.js';
import { isNewer, validRecord } from './records.js';

export function connectCloud(config) {
  const app = initializeApp(config);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  const firestore = initializeFirestore(app, { localCache: memoryLocalCache() });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return {
    watchUser: callback => onAuthStateChanged(auth, callback),
    signIn: () => signInWithPopup(auth, provider, browserPopupRedirectResolver),
    signOut: () => signOut(auth),
    sync: (...args) => syncProfile(firestore, auth, ...args),
  };
}

export function syncProfile(firestore, auth, uid, scope, storage, callbacks) {
  const path = collection(firestore, 'users', uid, 'records');
  let stopped = false;
  let busy = false;
  let retry;
  let unwatch;
  let seenServer = false;
  let failed = false;
  const active = () => !stopped && auth.currentUser?.uid === uid;
  const status = (kind, detail) => { if (active()) callbacks.status(kind, detail); };

  function watch() {
    unwatch?.();
    failed = false;
    seenServer = false;
    unwatch = onSnapshot(path, { includeMetadataChanges: true }, snapshot => {
      if (!active()) return;
      if (snapshot.metadata.fromCache) {
        seenServer = false;
        status(navigator.onLine ? 'waiting' : 'offline');
        return;
      }
      const docs = seenServer ? snapshot.docChanges().map(change => change.doc) : snapshot.docs;
      seenServer = true;
      void merge(docs.map(parse)).then(kick).catch(error => status('error', error));
    }, error => {
      failed = true;
      seenServer = false;
      status('error', error);
    });
  }

  function parse(snapshot) {
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    const record = { id: snapshot.id, clock: data.clock, writer: data.writer, data: data.data };
    return validRecord(record) ? record : null;
  }

  async function merge(records) {
    if (!active()) return;
    const changed = await storage.receive(scope, records.filter(Boolean));
    if (active() && changed.length) callbacks.changed(changed);
  }

  function kick() {
    clearTimeout(retry);
    if (!active() || busy) return;
    if (!navigator.onLine) { status('offline'); return; }
    if (failed) return;
    retry = setTimeout(flush, 550);
  }

  async function flush() {
    if (!active() || busy || !navigator.onLine) return;
    busy = true;
    try {
      const pending = await storage.pending(scope);
      if (!active()) return;
      if (!pending.length) { status(seenServer ? 'synced' : 'waiting'); return; }
      status('pending');
      const acknowledged = await runTransaction(firestore, async transaction => {
        if (!active()) throw new Error('Profilo cambiato.');
        const refs = pending.map(record => doc(path, record.id));
        const latest = (await Promise.all(refs.map(ref => transaction.get(ref)))).map(parse);
        if (!active()) throw new Error('Profilo cambiato.');
        return pending.map((local, i) => {
          if ((local.pending === 2 && latest[i]) || !isNewer(local, latest[i])) return latest[i];
          const { data, clock, writer, id } = local;
          transaction.set(refs[i], { data, clock, writer });
          return { id, data, clock, writer };
        });
      });
      await merge(acknowledged);
      retry = setTimeout(flush, 0);
    } catch (error) {
      status(navigator.onLine ? 'error' : 'offline', error);
      if (active() && navigator.onLine && error.code !== 'permission-denied') retry = setTimeout(flush, 12000);
    } finally {
      busy = false;
    }
  }

  const online = () => { if (failed) watch(); kick(); };
  const offline = () => status('offline');
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  watch();
  status(navigator.onLine ? 'waiting' : 'offline');
  kick();
  return {
    kick,
    retry() { if (failed) watch(); kick(); },
    stop() {
      stopped = true;
      clearTimeout(retry);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      unwatch?.();
    },
  };
}
