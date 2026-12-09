import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';

runInThisContext(await readFile(new URL('../vendor/xlsx.mini.min.js', import.meta.url), 'utf8'));

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.FLEXREP_PLAYWRIGHT ?? 'playwright');
const port = '4174';
const url = 'http://127.0.0.1:' + port + '/FlexRep/';
const work = await mkdtemp(join(tmpdir(), 'flexrep-test-'));
const server = spawn(process.execPath, [fileURLToPath(new URL('./serve.js', import.meta.url))], {
  env: { ...process.env, FLEXREP_PORT: port },
  stdio: 'inherit',
});
let browser;
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* Wait for preview. */ }
    if (i >= 30) throw new Error('Il server di prova non risponde.');
    await delay(100);
  }
  browser = await chromium.launch({ executablePath: process.env.FLEXREP_BROWSER });
  const context = await browser.newContext({ colorScheme: 'light', acceptDownloads: true, viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    if (!localStorage.getItem('flexrep-day:locale')) localStorage.setItem('flexrep-day:locale', 'A');
  });
  await page.goto(url);
  await page.getByRole('heading', { name: 'Dorso e bicipiti' }).waitFor();
  assert.deepEqual(await page.getByRole('tab').evaluateAll(tabs => tabs.map(tab => tab.getAttribute('aria-label'))),
    ['Dorso e bicipiti', 'Gambe e richiamo upper', 'Petto, spalle e tricipiti', 'Gambe e addominali (facoltativo)']);
  assert.deepEqual(await page.locator('.day-tab-top strong').allTextContents(), ['Dorso', 'Gambe', 'Petto', 'Gambe']);
  assert.equal(await page.locator('.day-letter').count(), 0);
  if (process.env.FLEXREP_SCREENSHOT) await page.screenshot({ path: process.env.FLEXREP_SCREENSHOT });
  const movement = page.locator('[data-slot="A:back-vertical"]');
  const variant = movement.getByLabel('Variante');
  const weight = movement.getByRole('textbox', { name: 'Kg totali, serie 1', exact: true });
  const secondWeight = movement.getByRole('textbox', { name: 'Kg totali, serie 2', exact: true });
  const reps = movement.getByRole('textbox', { name: 'Ripetizioni, serie 1', exact: true });
  const secondReps = movement.getByRole('textbox', { name: 'Ripetizioni, serie 2', exact: true });
  const thirdReps = movement.getByRole('textbox', { name: 'Ripetizioni, serie 3', exact: true });
  const saveSeries = movement.locator('[data-save-series]');
  const persistent = '45,5';
  assert.ok(await reps.isDisabled());
  assert.ok(await secondWeight.isDisabled());
  assert.equal(await movement.getByRole('checkbox').count(), 0);
  await weight.fill(persistent);
  await page.waitForFunction(() => !document.querySelector('[data-slot="A:back-vertical"] [data-field="reps"]').disabled);
  assert.equal(await secondWeight.inputValue(), persistent);
  assert.ok(await secondReps.isDisabled());
  await reps.fill('8');
  await movement.getByRole('button', { name: 'Salva 3 serie' }).waitFor();
  assert.equal(await secondReps.inputValue(), '7');
  assert.equal(await thirdReps.inputValue(), '6');
  assert.equal(await movement.getByText('0/3 fatte').count(), 1);
  await secondReps.fill('10');
  await saveSeries.click();
  await movement.getByText('3/3 fatte').waitFor();
  assert.equal(await secondReps.inputValue(), '10');
  assert.equal(await thirdReps.inputValue(), '9');
  await movement.getByRole('button', { name: 'Annulla ultima serie salvata' }).click();
  await movement.getByText('2/3 fatte').waitFor();
  await movement.getByRole('button', { name: 'Salva 1 serie' }).click();
  await movement.getByText('3/3 fatte').waitFor();
  await movement.getByRole('button', { name: 'Aggiungi serie' }).click();
  await movement.getByRole('textbox', { name: 'Ripetizioni, serie 4', exact: true }).waitFor();
  await movement.getByRole('button', { name: 'Rimuovi ultima' }).click();
  await movement.getByRole('textbox', { name: 'Ripetizioni, serie 4', exact: true }).waitFor({ state: 'detached' });
  await movement.getByRole('button', { name: /Aggiungi ai preferiti/ }).click();
  await movement.getByRole('button', { name: /Rimuovi dai preferiti/ }).waitFor();
  await variant.selectOption('trazioni');
  await movement.getByText('Corpo libero', { exact: true }).waitFor();
  assert.equal(await weight.count(), 0);
  assert.ok(await secondReps.isDisabled());
  await reps.fill('5');
  await movement.getByRole('button', { name: 'Salva 3 serie' }).click();
  await movement.getByText('3/3 fatte').waitFor();
  await variant.selectOption('lat-machine');
  await weight.waitFor();
  assert.equal(await weight.inputValue(), persistent);
  assert.ok(await saveSeries.isDisabled());

  await page.getByRole('button', { name: 'Nuova settimana' }).click();
  await page.getByRole('button', { name: 'Inizia settimana' }).click();
  await movement.getByText('0/3 fatte').waitFor();
  assert.equal(await reps.inputValue(), '8');
  await movement.getByText(/Ultimo allenamento/).waitFor();
  await movement.getByRole('button', { name: 'Vedi progressi' }).click();
  await page.getByRole('heading', { name: 'Storico' }).waitFor();
  assert.match(await page.locator('.history-entry').textContent(), /Dorso e bicipiti.*45,5 kg × 8/s);
  await page.getByRole('button', { name: 'Archivio', exact: true }).click();
  await page.getByRole('button', { name: 'Nuovo esercizio' }).click();
  const customDialog = page.getByRole('dialog', { name: 'Nuovo esercizio' });
  await customDialog.getByLabel('Nome', { exact: true }).fill('Lat test personale');
  await customDialog.getByLabel('Movimento', { exact: true }).selectOption('back-vertical');
  await customDialog.getByLabel('Modalità di carico', { exact: true }).selectOption('total');
  await page.getByRole('button', { name: 'Salva esercizio' }).click();
  await page.getByRole('heading', { name: 'Lat test personale' }).waitFor();
  await page.getByRole('button', { name: 'Scheda', exact: true }).click();
  assert.equal(await variant.locator('option').filter({ hasText: 'Lat test personale' }).count(), 1);
  assert.equal(await variant.locator('option').filter({ hasText: 'Panca piana' }).count(), 0);
  await page.getByRole('button', { name: 'Modifica scheda' }).click();
  const editor = page.getByRole('dialog', { name: 'Scheda personale' });
  await editor.getByLabel('Nome della scheda').fill('La mia scheda');
  await editor.getByRole('button', { name: 'Aggiungi allenamento' }).click();
  await editor.getByLabel('Nome dell’allenamento').fill('Allenamento del venerdì');
  await editor.getByLabel('Allenamento facoltativo').check();
  await editor.getByLabel('Movimento da aggiungere').selectOption('chest-horizontal');
  await editor.getByRole('button', { name: 'Aggiungi movimento' }).click();
  await editor.getByLabel('Serie per Spinta orizzontale, posizione 1').fill('2');
  await editor.getByRole('button', { name: 'Salva scheda' }).click();
  await page.getByRole('heading', { name: 'La mia scheda' }).waitFor();
  await page.getByRole('button', { name: 'Modifica scheda' }).click();
  const planDownload = page.waitForEvent('download');
  await editor.getByRole('button', { name: 'Scarica la mia scheda Excel' }).click();
  const filled = await planDownload;
  const filledPath = join(work, 'mia-scheda.xlsx');
  await filled.saveAs(filledPath);
  const workbookData = await readFile(filledPath);
  const personal = XLSX.read(workbookData);
  assert.equal(personal.Sheets.Scheda.C5.v, 'La mia scheda');
  assert.equal(personal.Sheets.Giorni.C10.v, 'Allenamento del venerdì');
  assert.equal(personal.Sheets.Giorni.F6.v, 'A');
  assert.match(personal.Sheets.Giorni.F10.v, /^giorno-/);
  assert.equal(personal.Sheets.Movimenti.F6.v, 'A:back-vertical');
  assert.equal(personal.Workbook.Sheets[3].Hidden, 1);
  const parts = XLSX.CFB.read(workbookData, { type: 'array' });
  const moveXml = new TextDecoder().decode(XLSX.CFB.find(parts, '/xl/worksheets/sheet3.xml').content);
  assert.match(moveXml, /sqref="B6:B185"/);
  assert.match(moveXml, /sqref="C6:C185"/);
  await editor.locator('#edit-import-file').setInputFiles(filledPath);
  await editor.getByText(/Scheda Excel caricata/).waitFor();
  await editor.getByRole('button', { name: 'Salva scheda' }).click();
  await editor.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Allenamento del venerdì (facoltativo)', exact: true }).click();
  await page.getByText('2 serie totali').waitFor();
  await page.getByRole('tab', { name: 'Dorso e bicipiti', exact: true }).click();
  await page.getByRole('button', { name: 'Impostazioni' }).click();
  const theme = page.getByLabel('Aspetto');
  assert.equal(await theme.inputValue(), 'auto');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await theme.selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  const downloadWait = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Esporta .xlsx' }).click();
  const download = await downloadWait;
  const backupPath = join(work, 'backup.xlsx');
  await download.saveAs(backupPath);

  await page.evaluate(() => navigator.serviceWorker.ready.then(() => null));
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { name: 'Dorso e bicipiti' }).waitFor();
  await page.getByRole('heading', { name: 'La mia scheda' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await weight.inputValue(), persistent);
  await reps.fill('9');
  await secondReps.clear();
  await movement.getByRole('button', { name: 'Salva 1 serie' }).click();
  await movement.getByText('1/3 fatte').waitFor();
  await page.reload();
  assert.equal(await reps.inputValue(), '9');
  await movement.getByText('1/3 fatte').waitFor();
  await page.getByRole('button', { name: 'Azzera giorno' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Azzera giorno' }).click();
  await movement.getByText('0/3 fatte').waitFor();
  await movement.getByRole('button', { name: 'Vedi progressi' }).click();
  await page.locator('#trend-chart').waitFor();
  assert.equal(await page.locator('.history-entry').count(), 2);

  const clean = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', isMobile: true, hasTouch: true });
  clean.on('pageerror', error => errors.push(error.message));
  await clean.addInitScript(() => {
    localStorage.setItem('allenamento-checklist-v2', JSON.stringify({ active: 'C', done: { 'C:calves': true } }));
  });
  await clean.goto(url);
  await clean.getByRole('heading', { name: 'Gambe e richiamo upper' }).waitFor();
  await clean.getByRole('heading', { name: 'La tua routine' }).waitFor();
  await clean.getByText('Spunta 3.0', { exact: true }).waitFor();
  assert.ok(await clean.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.FLEXREP_SCREENSHOT) await clean.screenshot({ path: process.env.FLEXREP_SCREENSHOT.replace(/\.png$/, '-mobile.png') });
  await clean.getByRole('button', { name: 'Impostazioni' }).click();
  await clean.locator('#import-file').setInputFiles(backupPath);
  await clean.getByRole('dialog').getByRole('button', { name: 'Importa', exact: true }).click();
  await clean.getByText(/Backup importato/).waitFor();
  await clean.getByRole('heading', { name: 'La mia scheda' }).waitFor();
  await clean.getByRole('button', { name: 'Progressi', exact: true }).click();
  await clean.getByLabel('Esercizio', { exact: true }).selectOption('lat-machine');
  await clean.getByRole('heading', { name: 'Storico' }).waitFor();
  assert.match(await clean.locator('.history-entry').textContent(), /45,5 kg × 8/);
  assert.deepEqual(errors, []);

  // Use the real Auth SDK with simulated Google and Firebase responses.
  const { firebaseConfig, googleOAuthClientId } = await import('../firebase-config.js');
  if (firebaseConfig && googleOAuthClientId) {
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true,
      hasTouch: true, serviceWorkers: 'block', acceptDownloads: true });
    const login = await mobile.newPage();
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = claims => encode({ alg: 'RS256' }) + '.' + encode(claims) + '.fake-signature';
    const account = { localId: 'flexrep-test-user', email: 'diario@example.test', emailVerified: true };
    let incorrectState = true;
    let credential;
    let presented;
    await mobile.route('**/*', async route => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin === new URL(url).origin) return route.continue();
      if (target.origin === 'https://accounts.google.com' && target.pathname === '/o/oauth2/v2/auth') {
        assert.equal(target.searchParams.get('response_type'), 'id_token');
        assert.equal(target.searchParams.get('redirect_uri'), url + 'google-callback.html');
        credential = token({ aud: googleOAuthClientId, iss: target.origin, nonce: target.searchParams.get('nonce'),
          exp: Math.floor(Date.now() / 1000) + 60 });
        const fragment = new URLSearchParams({ id_token: credential,
          state: incorrectState ? 'stato-diverso' : target.searchParams.get('state') });
        return route.fulfill({ status: 302, headers: { location: url + 'google-callback.html#' + fragment } });
      }
      if (target.hostname !== 'identitytoolkit.googleapis.com') return route.abort();
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
        'access-control-allow-methods': 'POST, GET, OPTIONS' };
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (target.pathname.endsWith('accounts:signInWithIdp')) {
        const body = new URLSearchParams(request.postDataJSON().postBody);
        assert.equal(body.get('providerId'), 'google.com');
        presented = body.get('id_token');
        const now = Math.floor(Date.now() / 1000);
        const firebaseToken = token({ sub: account.localId, iat: now, exp: now + 3600,
          firebase: { sign_in_provider: 'google.com' } });
        return route.fulfill({ status: 200, headers: cors, json: { ...account, providerId: 'google.com',
          idToken: firebaseToken, refreshToken: 'test-refresh', expiresIn: '3600' } });
      }
      if (target.pathname.endsWith('accounts:lookup')) {
        return route.fulfill({ status: 200, headers: cors, json: { users: [account] } });
      }
      return route.abort();
    });
    await login.goto(url);
    await login.getByText('Accedi con Google per creare la tua scheda personale.').waitFor();
    assert.equal(await login.getByRole('tab').count(), 0);
    await login.getByRole('button', { name: 'Apri impostazioni' }).click();
    assert.equal(await login.getByRole('dialog').getByRole('button', { name: /^Accedi/ }).count(), 1);
    await login.getByRole('button', { name: 'Accedi con Google', exact: true }).click();
    await login.getByText('La richiesta di accesso è scaduta', { exact: false }).waitFor();
    assert.equal(new URL(login.url()).hash, '');
    assert.equal(presented, undefined);
    incorrectState = false;
    await login.getByRole('link', { name: 'Torna a FlexRep' }).click();
    await login.getByRole('button', { name: 'Impostazioni' }).click();
    await login.getByRole('button', { name: 'Accedi con Google', exact: true }).click();
    await login.waitForURL(url);
    await login.getByRole('button', { name: 'Impostazioni' }).click();
    await login.getByText(/diario@example\.test/).waitFor();
    assert.equal(presented, credential);
    await login.getByRole('button', { name: 'Chiudi', exact: true }).click();
    await login.getByText('Aggiungi il primo allenamento o importa una scheda da Excel.').waitFor();
    assert.equal(await login.getByRole('tab').count(), 0);
    await login.getByRole('button', { name: 'Crea scheda' }).click();
    const plan = login.getByRole('dialog', { name: 'Scheda personale' });
    await plan.getByRole('button', { name: 'Aggiungi allenamento' }).click();
    await plan.getByLabel('Nome dell’allenamento').fill('La mia prima seduta');
    await plan.getByLabel('Movimento da aggiungere').selectOption('chest-horizontal');
    await plan.getByRole('button', { name: 'Aggiungi movimento' }).click();
    assert.equal(await plan.getByLabel('Serie per Spinta orizzontale, posizione 1').inputValue(), '3');
    const templateDownload = login.waitForEvent('download');
    await plan.getByRole('button', { name: 'Scarica modello Excel' }).click();
    const model = await templateDownload;
    const modelPath = join(work, 'modello-scheda.xlsx');
    await model.saveAs(modelPath);
    const blank = XLSX.read(await readFile(modelPath));
    assert.equal(blank.Sheets.Scheda.C5?.v ?? '', '');
    assert.equal(blank.Sheets.Giorni.C6?.v ?? '', '');
    assert.equal(blank.Sheets.Movimenti.C6?.v ?? '', '');
    XLSX.utils.sheet_add_aoa(blank.Sheets.Scheda, [['La mia scheda']], { origin: 'C5' });
    XLSX.utils.sheet_add_aoa(blank.Sheets.Giorni, [['Dorso', 'No'], ['Gambe', 'No'], ['Petto', 'No'], ['Richiamo', 'Sì']], { origin: 'C6' });
    XLSX.utils.sheet_add_aoa(blank.Sheets.Movimenti,
      [['G1', 'back-vertical', 3], ['G2', 'calves', 3], ['G3', 'chest-horizontal', 3], ['G4', 'abs', 3]], { origin: 'B6' });
    await plan.locator('#edit-import-file').setInputFiles({
      name: 'scheda-compilata.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(XLSX.write(blank, { type: 'array', bookType: 'xlsx' })),
    });
    await plan.getByText(/Scheda Excel caricata/).waitFor();
    assert.equal(await login.getByRole('tab').count(), 0);
    await plan.getByRole('button', { name: 'Salva scheda' }).click();
    await login.getByRole('heading', { name: 'La mia scheda' }).waitFor();
    assert.equal(await login.getByRole('tab').count(), 4);
    await login.reload();
    await login.getByRole('heading', { name: 'La mia scheda' }).waitFor();
    console.log('Accesso nella stessa scheda: verifica dello stato, rientro e sessione Firebase simulata.');
    console.log('Nuovo profilo vuoto e modello Excel scaricato, importato come bozza e salvato.');
  }
  console.log('Browser: scheda, serie, varianti, preferiti, personalizzati, temi, reset, offline e backup verificati.');
} finally {
  await browser?.close();
  server.kill();
  await rm(work, { recursive: true, force: true });
}
