import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import { test } from 'node:test';
import { days } from '../js/plan.js';
import { createBackup, readBackup, readCatalog } from '../js/excel.js';
import { completeRow, getCycle, history, isNewer, keys, metrics, validRecord } from '../js/records.js';

runInThisContext(readFileSync(new URL('../vendor/xlsx.mini.min.js', import.meta.url), 'utf8'));
const workbook = readFileSync(new URL('../esercizi.xlsx', import.meta.url));
const catalog = readCatalog(Uint8Array.from(workbook).buffer);
const writer = '11111111-1111-4111-8111-111111111111';
const cycle = '22222222-2222-4222-8222-222222222222';
const nextCycle = '33333333-3333-4333-8333-333333333333';
const record = (id, data, clock = 1796400000000) => ({ id, data, clock, writer });
const asMap = list => new Map(list.map(row => [row.id, row]));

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
