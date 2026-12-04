import { initializeApp } from '../vendor/firebase-app.js';
import { browserLocalPersistence, indexedDBLocalPersistence, initializeAuth } from '../vendor/firebase-auth.js';

export function initializeFlexRepAuth(config) {
  const app = initializeApp(config);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  return { app, auth };
}
