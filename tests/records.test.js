import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { test } from 'node:test';
import { readRoutine, resolveRoutine, routineKey, starterRoutine, usesStarterSlot } from '../js/routine.js';
import { seriesRows, seriesToSave } from '../js/series.js';
import { days } from '../js/plan.js';
import { createBackup, readBackup, readCatalog, readRoutineWorkbook } from '../js/excel.js';
import { completeRow, getCycle, history, isNewer, keys, metrics, validRecord } from '../js/records.js';

runInThisContext(readFileSync(new URL('../vendor/xlsx.mini.min.js', import.meta.url), 'utf8'));
const workbook = readFileSync(new URL('../esercizi.xlsx', import.meta.url));
const template = Uint8Array.from(readFileSync(new URL('../modello-scheda.xlsx', import.meta.url))).buffer;
const catalog = readCatalog(Uint8Array.from(workbook).buffer);
const writer = '11111111-1111-4111-8111-111111111111';
const cycle = '22222222-2222-4222-8222-222222222222';
const nextCycle = '33333333-3333-4333-8333-333333333333';
const record = (id, data, clock = 1796400000000) => ({ id, data, clock, writer });
const asMap = list => new Map(list.map(row => [row.id, row]));

test('parte vuoto e riconosce i dati di una scheda FlexRep precedente', () => {
  assert.deepEqual(resolveRoutine().days, []);
  assert.ok(usesStarterSlot(keys.log('prima', 'A:back-vertical', 'lat-machine', 0)));
  assert.ok(usesStarterSlot(keys.legacy('prima', 'D:calves')));
  assert.equal(usesStarterSlot(keys.favorite('lat-machine')), false);
  assert.equal(resolveRoutine(undefined, starterRoutine()).days.length, 4);
});

test('importa il modello Excel vuoto dopo la compilazione e conserva i riferimenti riordinati', () => {
  const changed = XLSX.read(template, { type: 'array' });
  assert.equal(changed.Sheets.Scheda.C5?.v ?? '', '');
  assert.deepEqual([6, 7, 8, 9].map(row => changed.Sheets.Giorni['B' + row].v), ['G1', 'G2', 'G3', 'G4']);
  assert.equal(changed.Sheets.Giorni.C6?.v ?? '', '');
  assert.equal(changed.Sheets.Movimenti.C6?.v ?? '', '');
  assert.equal(changed.Workbook.Sheets[3].Hidden, 1);
  const put = (sheet, at, rows) => XLSX.utils.sheet_add_aoa(changed.Sheets[sheet], rows, { origin: at });
  put('Scheda', 'C5', [['Scheda da Excel']]);
  // Giorni reordered, with movement rows still using the same stable Excel day codes.
  put('Giorni', 'B6', [['G2', 'Petto', 'No'], ['G1', 'Trazioni e rematori', 'Sì']]);
  put('Giorni', 'F6', [['B'], ['A']]);
  put('Movimenti', 'B6', [['G1', 'Dorso / Tirata verticale', 5], ['G2', 'Petto / Spinta orizzontale', 4]]);
  put('Movimenti', 'F6', [['A:back-vertical'], ['B:chest-horizontal']]);
  const exportChanged = () => XLSX.write(changed, { type: 'array', bookType: 'xlsx' });
  const plan = readRoutineWorkbook(exportChanged());
  assert.deepEqual(plan.days.map(day => day.id), ['B', 'A']);
  assert.equal(plan.days[1].title, 'Trazioni e rematori');
  assert.deepEqual(plan.days[1].items[0], { id: 'A:back-vertical', sets: 5 });
  changed.Sheets.Movimenti.B6.v = 'G200';
  assert.throws(() => readRoutineWorkbook(exportChanged()), /Movimenti, riga 6/);
});

test('importa ancora il modello FlexRep precedente', () => {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of [
    ['Scheda', [['Nome scheda', 'Precedente']]],
    ['Giorni', [['Codice giorno', 'Nome allenamento', 'Facoltativo', 'Riferimento esistente'],
      ['G1', 'Dorso', 'No', 'A']]],
    ['Movimenti', [['Codice giorno', 'Movimento', 'Serie', 'Riferimento esistente'],
      ['G1', 'Dorso / Tirata verticale', 3, 'A:back-vertical']]],
  ]) {
    const sheet = XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.sheet_add_aoa(sheet, rows, { origin: 'B5' });
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  const plan = readRoutineWorkbook(XLSX.write(book, { type: 'array', bookType: 'xlsx' }));
  assert.equal(plan.days[0].items[0].id, 'A:back-vertical');
});

test('propone peso e ripetizioni in ordine, con correzioni e salvataggio parziale', () => {
  const exercise = catalog.get('lat-machine');
  const pending = seriesRows([{ weight: 40, reps: null }, undefined, undefined], exercise);
  assert.deepEqual(pending.map(row => row.weight), [40, 40, 40]);
  assert.deepEqual(pending.map(row => row.repsEnabled), [true, false, false]);
  const values = [{ weight: 40, reps: 8 }, undefined, undefined];
  assert.deepEqual(seriesRows(values, exercise).map(row => row.reps), [8, 7, 6]);
  values[1] = { weight: 35, reps: 9, weightSet: true, repsSet: true };
  assert.deepEqual(seriesRows(values, exercise).map(({ weight, reps }) => [weight, reps]), [[40, 8], [35, 9], [40, 8]]);
  values[1].reps = null;
  assert.equal(seriesRows(values, exercise)[2].repsEnabled, false);
  const saved = seriesToSave(values, exercise, [], 1000, 'Dorso');
  assert.equal(saved.length, 1);
  assert.equal(saved[0][1].workout, 'Dorso');
  assert.deepEqual(seriesToSave(values, exercise, [saved[0][1]], 1001, 'Dorso'), []);
  const bodyweight = catalog.get('trazioni');
  const short = seriesRows([{ weight: null, reps: 2 }, undefined, undefined], bodyweight);
  assert.ok(short[0].repsEnabled);
  assert.deepEqual(short.map(row => row.reps), [2, 1, null]);
});

test('conserva scheda personalizzata e sessioni anche negli export', () => {
  const starter = starterRoutine();
  const id = 'giorno-11111111111111111111111111111111';
  const slot = id + ':mov-22222222222222222222222222222222';
  const routine = { title: 'Scheda personale', days: [{ id, title: 'Seduta del venerdì', optional: false,
    items: [{ id: slot, sets: 2, movement: 'chest-horizontal' }] }, starter.days[0]] };
  const data = JSON.stringify(routine);
  assert.deepEqual(readRoutine(data), routine);
  assert.equal(resolveRoutine(data).days[0].items[0].title, 'Spinta orizzontale');
  assert.equal(readRoutine(JSON.stringify({ ...routine, days: [routine.days[0], routine.days[0]] })), null);
  const stored = [
    record(routineKey, data),
    record(keys.row(slot, 'panca-piana-bil', 1), { weight: 39, reps: null, repsSet: true }),
    record(keys.log(cycle, slot, 'panca-piana-bil', 0), {
      name: 'Panca piana bilanciere', mode: 'total', weight: 40, reps: 8, at: 1796399999000, workout: 'Seduta del venerdì',
    }),
  ];
  assert.ok(stored.every(validRecord));
  assert.deepEqual(readBackup(createBackup(asMap(stored), catalog)), stored);
  assert.equal(history(asMap(stored.slice(1)), 'panca-piana-bil')[0].workout, 'Seduta del venerdì');
});

test('mantiene la scheda 3.0 e ogni slot ha varianti Excel', () => {
  assert.deepEqual(days.map(day => day.id), ['A', 'C', 'B', 'D']);
  assert.deepEqual(days.map(day => day.items.length), [6, 7, 7, 6]);
  assert.deepEqual(days.map(day => day.items.reduce((sum, item) => sum + item.sets, 0)), [18, 21, 22, 18]);
  assert.deepEqual(days.filter(day => day.optional).map(day => day.id), ['D']);
  assert.equal(new Set(days.flatMap(day => day.items.map(item => item.id))).size, 26);
  for (const day of days) {
    for (const slot of day.items) {
      assert.ok([...catalog.values()].some(entry => slot.compatible.includes(entry.movement)), slot.id);
    }
  }
  assert.equal(catalog.get('panca-piana-man').mode, 'dumbbell');
  assert.equal(catalog.get('trazioni').mode, 'bodyweight');
});

test('registra le serie complete e conserva lo storico dopo i reset', () => {
  const exercise = catalog.get('panca-piana-bil');
  assert.equal(completeRow({ weight: null, reps: 8 }, exercise, 1000), null);
  assert.equal(completeRow({ weight: 55, reps: null }, exercise, 1000), null);
  const completed = completeRow({ weight: 55, reps: 8 }, exercise, 1000);
  const logs = [
    record(keys.log('prima', 'B:chest-horizontal', exercise.id, 0), completed),
    record(keys.log('prima', 'B:chest-horizontal', exercise.id, 1), { ...completed, at: 86401000 }),
    record(keys.log('prima', 'B:chest-horizontal', exercise.id, 2), null),
    record(keys.log('prima', 'B:chest-horizontal', 'chest-press', 0), completed),
  ];
  const records = asMap([...logs, record(keys.day('B'), { week: 'prima', cycle })]);
  assert.equal(getCycle(records, 'B'), cycle);
  assert.equal(getCycle(records, 'A'), 'prima');
  records.set(keys.week, record(keys.week, nextCycle));
  assert.equal(getCycle(records, 'B'), nextCycle);
  const sessions = history(records, exercise.id);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].sets.length, 2);
  assert.equal(history(records, exercise.id, 'prima:B:chest-horizontal').length, 0);
  assert.equal(metrics(sessions[0]).volume, 880);
});

test('interpreta assistenza, corpo libero e peso per manubrio', () => {
  const body = completeRow({ weight: 42, reps: 7 }, catalog.get('trazioni'), 500);
  assert.equal(body.weight, null);
  assert.deepEqual(metrics({ mode: body.mode, sets: [body] }), { load: null, reps: 7, volume: null, estimate: null });
  assert.equal(metrics({ mode: 'assisted', sets: [{ weight: 32, reps: 6 }, { weight: 28, reps: 8 }] }).load, 28);
  assert.equal(metrics({ mode: 'dumbbell', sets: [{ weight: 20, reps: 8 }] }).volume, 320);
});

test('ordina le revisioni e scarta record incoerenti', () => {
  const favorite = record(keys.favorite('curl-man'), true);
  assert.ok(validRecord(favorite));
  assert.ok(isNewer({ ...favorite, writer: cycle }, favorite));
  assert.ok(!isNewer({ ...favorite, clock: favorite.clock - 1 }, favorite));
  assert.ok(!validRecord(record(keys.selected('A:back-vertical'), undefined)));
  assert.ok(!validRecord(record(keys.row('A:back-vertical', 'lat-machine', 20), { weight: 20, reps: 8 })));
  assert.ok(!validRecord(record(keys.row('A:back-vertical', 'lat-machine', 0), { weight: '20', reps: 8 })));
});

test('esporta e rilegge un vero file Excel, comprese bozza e spunte annullate', () => {
  const rows = [
    record(keys.week, cycle),
    record(keys.selected('A:back-vertical'), 'lat-machine'),
    record(keys.row('A:back-vertical', 'lat-machine', 0), { weight: 40.5, reps: 12 }),
    record(keys.log(cycle, 'A:back-vertical', 'lat-machine', 0), {
      name: 'Lat machine', mode: 'total', weight: 40.5, reps: 12, at: 1796399999000,
    }),
    record(keys.log(cycle, 'A:back-vertical', 'lat-machine', 1), null),
    record(keys.favorite('lat-machine'), true),
    record(keys.custom('custom-gym'), { id: 'custom-gym', name: '=2+2', movement: 'rear', mode: 'bodyweight', equipment: '' }),
    record(keys.legacy(cycle, 'A:biceps-1'), true),
  ];
  const backup = createBackup(asMap(rows), catalog);
  assert.deepEqual(readBackup(backup), rows);
  const summary = XLSX.read(backup).Sheets.Storico;
  assert.equal(summary.B1.v, 'Allenamento');
  assert.equal(summary.B2.v, 'Dorso e bicipiti');
  assert.throws(() => readBackup(Uint8Array.from(workbook).buffer), /Manca il foglio Backup/);
});
