import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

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
  const reps = movement.getByRole('textbox', { name: 'Ripetizioni, serie 1', exact: true });
  const done = movement.getByRole('checkbox', { name: 'Completa serie 1', exact: true });
  const persistent = '45,5';
  await done.check({ force: true });
  await page.getByText('Inserisci peso e ripetizioni prima di spuntare la serie.').waitFor();
  assert.ok(!(await done.isChecked()));
  await weight.fill(persistent);
  await reps.fill('8');
  await done.check();
  await movement.getByText('1/3 fatte').waitFor();
  await movement.getByRole('button', { name: 'Aggiungi serie' }).click();
  await movement.getByRole('textbox', { name: 'Ripetizioni, serie 4', exact: true }).waitFor();
  await movement.getByRole('button', { name: 'Rimuovi ultima' }).click();
  await movement.getByRole('textbox', { name: 'Ripetizioni, serie 4', exact: true }).waitFor({ state: 'detached' });
  await movement.getByRole('button', { name: /Aggiungi ai preferiti/ }).click();
  await movement.getByRole('button', { name: /Rimuovi dai preferiti/ }).waitFor();
  await variant.selectOption('trazioni');
  await movement.getByText('Corpo libero', { exact: true }).waitFor();
  assert.equal(await weight.count(), 0);
  await reps.fill('5');
  await done.check();
  await variant.selectOption('lat-machine');
  await weight.waitFor();
  assert.equal(await weight.inputValue(), persistent);
  assert.ok(await done.isChecked());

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
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await weight.inputValue(), persistent);
  await reps.fill('9');
  await done.check();
  await movement.getByText('1/3 fatte').waitFor();
  await page.reload();
  assert.equal(await reps.inputValue(), '9');
  assert.ok(await done.isChecked());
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
  await clean.getByText('Spunta 3.0', { exact: true }).waitFor();
  assert.ok(await clean.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  if (process.env.FLEXREP_SCREENSHOT) await clean.screenshot({ path: process.env.FLEXREP_SCREENSHOT.replace(/\.png$/, '-mobile.png') });
  await clean.getByRole('button', { name: 'Impostazioni' }).click();
  await clean.locator('#import-file').setInputFiles(backupPath);
  await clean.getByRole('dialog').getByRole('button', { name: 'Importa', exact: true }).click();
  await clean.getByText(/Backup importato/).waitFor();
  await clean.getByRole('button', { name: 'Progressi', exact: true }).click();
  await clean.getByLabel('Esercizio', { exact: true }).selectOption('lat-machine');
  await clean.getByRole('heading', { name: 'Storico' }).waitFor();
  assert.match(await clean.locator('.history-entry').textContent(), /45,5 kg × 8/);
  assert.deepEqual(errors, []);
  console.log('Browser: scheda, serie, varianti, preferiti, personalizzati, temi, reset, offline e backup verificati.');
} finally {
  await browser?.close();
  server.kill();
  await rm(work, { recursive: true, force: true });
}
