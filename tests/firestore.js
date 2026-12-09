import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { keys } from '../js/records.js';
import { routineKey, starterRoutine } from '../js/routine.js';

const jar = process.env.FLEXREP_FIRESTORE_JAR;
if (!jar) throw new Error('Imposta FLEXREP_FIRESTORE_JAR con il percorso dell’emulatore Firestore.');
const port = '8187';
const project = 'demo-flexrep-tests';
const exampleRoutine = title => JSON.stringify({ ...starterRoutine(), title });
const host = 'http://127.0.0.1:' + port;
const emulator = spawn('java', ['-Duser.language=en', '-Duser.country=US', '-jar', jar, '--host', '127.0.0.1', '--port', port,
  '--project_id', project, '--single_project_mode', 'true',
  '--rules', fileURLToPath(new URL('../firestore.rules', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] });
let report = '';
emulator.stdout.on('data', data => { report += data; });
emulator.stderr.on('data', data => { report += data; });

const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function headers(uid) {
  const head = { 'content-type': 'application/json' };
  if (!uid) return head;
  const now = Math.floor(Date.now() / 1000);
  const token = { iss: 'https://securetoken.google.com/' + project, aud: project, sub: uid, user_id: uid,
    auth_time: now, iat: now, exp: now + 3600, firebase: { sign_in_provider: 'google.com', identities: {} } };
  head.authorization = 'Bearer ' + encode({ alg: 'none', typ: 'JWT' }) + '.' + encode(token) + '.';
  return head;
}

function value(data) {
  if (data === null) return { nullValue: null };
  if (typeof data === 'boolean') return { booleanValue: data };
  if (typeof data === 'string') return { stringValue: data };
  if (Number.isInteger(data)) return { integerValue: String(data) };
  if (typeof data === 'number') return { doubleValue: data };
  return { mapValue: { fields: Object.fromEntries(Object.entries(data).map(([key, item]) => [key, value(item)])) } };
}

const docs = host + '/v1/projects/' + project + '/databases/(default)/documents';
async function check(method, uid, owner, id, expected, body) {
  const path = docs + '/users/' + owner + '/records' + (id ? '/' + encodeURIComponent(id) : '');
  const response = await fetch(path, { method, headers: headers(uid),
    body: body && JSON.stringify({ fields: Object.fromEntries(Object.entries(body).map(([key, item]) => [key, value(item)])) }) });
  const payload = await response.text();
  assert.equal(response.status, expected, method + ' ' + path + ' as ' + uid + '\n' + payload);
}

async function browserSync(alice, bob) {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.FLEXREP_PLAYWRIGHT);
  const sitePort = '4175';
  const site = 'http://127.0.0.1:' + sitePort + '/FlexRep/';
  const server = spawn(process.execPath, [fileURLToPath(new URL('./serve.js', import.meta.url))], {
    env: { ...process.env, FLEXREP_PORT: sitePort },
  });
  let browser;
  const favorite = keys.favorite('chest-press');
  const offlineFavorite = keys.favorite('pulley');
  try {
    for (let i = 0; ; i++) {
      try { if ((await fetch(site)).ok) break; } catch { /* Wait for preview. */ }
      if (i >= 30) throw new Error('Il server di prova non risponde.');
      await delay(100);
    }
    browser = await chromium.launch({ executablePath: process.env.FLEXREP_BROWSER });
    async function device(uid) {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(site);
      await page.evaluate(async ({ uid, project, port }) => {
        const { initializeApp } = await import('./vendor/firebase-app.js');
        const { initializeFirestore, connectFirestoreEmulator, memoryLocalCache } = await import('./vendor/firebase-firestore.js');
        const { syncProfile } = await import('./js/cloud.js');
        const { openStorage } = await import('./js/storage.js');
        const firestore = initializeFirestore(initializeApp({ projectId: project }, 'test-sync'), { localCache: memoryLocalCache() });
        connectFirestoreEmulator(firestore, '127.0.0.1', port, { mockUserToken: { sub: uid } });
        const auth = { currentUser: { uid } };
        const storage = await openStorage(project);
        const scope = storage.scopeFor(uid);
        const sync = syncProfile(firestore, auth, uid, scope, storage, {
          changed: () => {},
          status: (kind, error) => { window.syncTestStatus = kind; window.syncTestError = error?.message; },
        });
        window.syncTest = {
          write: async (id, value) => { await storage.mutate(scope, [id], () => [[id, value]]); sync.kick(); },
          value: async id => (await storage.load(scope)).find(record => record.id === id)?.data,
          has: async id => (await storage.load(scope)).some(record => record.id === id && record.data),
          queued: async id => (await storage.pending(scope)).some(record => record.id === id),
        };
      }, { uid, project, port: Number(port) });
      await page.waitForFunction(() => window.syncTestStatus === 'synced' || window.syncTestStatus === 'error');
      assert.equal(await page.evaluate(() => window.syncTestError), undefined);
      return { context, page };
    }
    const first = await device(alice);
    const second = await device(alice);
    const separate = await device(bob);
    await first.page.evaluate(id => window.syncTest.write(id, true), favorite);
    await second.page.waitForFunction(id => window.syncTest.has(id), favorite);
    assert.ok(!(await separate.page.evaluate(id => window.syncTest.has(id), favorite)));
    await first.context.setOffline(true);
    await first.page.evaluate(id => window.syncTest.write(id, true), offlineFavorite);
    const updated = exampleRoutine('Scheda salvata offline');
    await first.page.evaluate(([id, value]) => window.syncTest.write(id, value), [routineKey, updated]);
    assert.ok(await first.page.evaluate(id => window.syncTest.queued(id), offlineFavorite));
    assert.ok(!(await second.page.evaluate(id => window.syncTest.has(id), offlineFavorite)));
    await first.context.setOffline(false);
    await second.page.waitForFunction(id => window.syncTest.has(id), offlineFavorite);
    await second.page.waitForFunction(async ([id, value]) => await window.syncTest.value(id) === value, [routineKey, updated]);
    assert.equal(await separate.page.evaluate(id => window.syncTest.value(id), routineKey), undefined);
    await first.page.waitForFunction(async id => !(await window.syncTest.queued(id)), offlineFavorite);
    console.log('Sincronizzazione: modifiche condivise dallo stesso UID, separazione e invio della coda offline verificati.');
  } finally {
    await browser?.close();
    server.kill();
  }
}

try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(host)).ok) break; } catch { /* Wait for the local emulator. */ }
    if (i >= 80 || emulator.exitCode !== null) throw new Error(report || 'Emulatore non disponibile.');
    await delay(150);
  }
  const clock = 1796400000000;
  const writer = '11111111-1111-4111-8111-111111111111';
  const secondWriter = '22222222-2222-4222-8222-222222222222';
  const alice = 'flexrep-alice';
  const bob = 'flexrep-bob';
  const payload = { data: true, clock, writer };
  const id = keys.favorite('lat-machine');
  await check('PATCH', null, alice, id, 403, payload);
  await check('PATCH', bob, alice, id, 403, payload);
  await check('PATCH', alice, alice, id, 200, payload);
  await check('GET', alice, alice, id, 200);
  await check('GET', null, alice, id, 403);
  await check('GET', bob, alice, id, 403);
  await check('GET', bob, alice, null, 403);
  await check('GET', alice, alice, null, 200);
  await check('PATCH', bob, bob, id, 200, { ...payload, data: false });
  await check('PATCH', alice, alice, id, 403, { ...payload, clock: clock - 1 });
  await check('PATCH', alice, alice, id, 403, { ...payload, data: false });
  await check('PATCH', alice, alice, id, 200, { ...payload, writer: secondWriter, data: false });
  await check('PATCH', alice, alice, id, 403, { ...payload, clock: clock + 1, data: 'preferito' });
  await check('DELETE', alice, alice, id, 403);
  const log = keys.log('prima', 'A:back-vertical', 'lat-machine', 0);
  const workout = { name: 'Lat machine', mode: 'total', weight: 40.5, reps: 10, at: clock };
  await check('PATCH', alice, alice, log, 200, { ...payload, data: workout });
  await check('PATCH', alice, alice, log, 403, { ...payload, clock: clock + 1, data: { ...workout, weight: -10 } });
  await check('PATCH', alice, alice, log, 200, { ...payload, clock: clock + 1, data: null });
  await check('PATCH', alice, alice, keys.week, 200, { ...payload, data: secondWriter });
  await check('PATCH', alice, alice, keys.day('A'), 200, { ...payload, data: { week: secondWriter, cycle: writer } });
  await check('PATCH', alice, alice, routineKey, 200, { ...payload, data: exampleRoutine('Scheda iniziale di Alice') });
  await check('PATCH', bob, alice, routineKey, 403, { ...payload, clock: clock + 1, data: exampleRoutine('Scheda Bob') });
  await check('GET', bob, alice, routineKey, 403);
  await check('PATCH', alice, alice, routineKey, 403, { ...payload, clock: clock + 1, data: 'x'.repeat(26001) });
  const customDay = 'giorno-11111111111111111111111111111111';
  const customSlot = customDay + ':mov-22222222222222222222222222222222';
  await check('PATCH', alice, alice, keys.day(customDay), 200, { ...payload, data: { week: secondWriter, cycle: writer } });
  await check('PATCH', alice, alice, keys.row(customSlot, 'lat-machine', 1), 200,
    { ...payload, data: { weight: 42, reps: null, repsSet: true } });
  await check('PATCH', alice, alice, keys.log('prima', customSlot, 'lat-machine', 0), 200,
    { ...payload, data: { ...workout, workout: 'Seduta del venerdì' } });
  console.log('Firestore: accesso per UID, validazione, revisioni e rimozione logica verificati nell’emulatore.');
  if (process.env.FLEXREP_PLAYWRIGHT) await browserSync(alice, bob);
} catch (error) {
  console.error(report);
  throw error;
} finally {
  emulator.kill();
}
