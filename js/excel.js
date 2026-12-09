import { validExercise, validRecord } from './records.js';
import { modes, movements } from './plan.js';
import { resolveRoutine, routineKey, workoutTitle } from './routine.js';

const catalogColumns = ['ID', 'Muscolo', 'Movimento', 'Esercizio', 'Attrezzo', 'Carico'];
const backupVersion = 1;
const backupColumns = ['Chiave', 'Versione record', 'Origine', 'Valore'];
const maxBackupRows = 100000;
const maxBytes = 16 * 1024 * 1024;
const iso = value => new Date(value).toISOString();
const cells = (book, name) => {
  const sheet = book.Sheets[name];
  if (!sheet) throw new Error('Manca il foglio ' + name + '.');
  return XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: null });
};

function readWorkbook(buffer) {
  const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (buffer.byteLength > maxBytes || header.join(',') !== '80,75,3,4') {
    throw new Error('Scegli un file .xlsx valido, fino a 16 MB.');
  }
  const book = XLSX.read(buffer, { sheets: undefined, sheetRows: maxBackupRows + 2, cellFormula: true });
  if (Object.values(book.Sheets).some(sheet => Object.keys(sheet).some(key => sheet[key]?.f))) {
    throw new Error('I fogli Excel di FlexRep devono contenere valori, senza formule.');
  }
  return book;
}

export function readCatalog(buffer) {
  const rows = cells(readWorkbook(buffer), 'Esercizi');
  const header = rows.findIndex(row => catalogColumns.every(name => row.includes(name)));
  if (header < 0) throw new Error('Le colonne dell’archivio esercizi sono incomplete.');
  const columns = catalogColumns.map(name => rows[header].indexOf(name));
  const exercises = new Map();
  for (const row of rows.slice(header + 1)) {
    const [id, group, movement, name, equipment, mode] = columns.map(col => row[col]);
    const exercise = { id, movement, name, equipment: equipment ?? '', mode };
    if (!validExercise(exercise) || id.startsWith('custom-') || group !== movements[movement][0] || exercises.has(id)) {
      throw new Error('Controlla ID, muscolo, movimento e carico nella riga di ' + (name || id || 'un esercizio') + '.');
    }
    exercises.set(id, exercise);
  }
  if (!exercises.size) throw new Error('Il catalogo è vuoto.');
  return exercises;
}

export async function fetchCatalog() {
  const response = await fetch('./esercizi.xlsx', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Archivio esercizi irraggiungibile.');
  return readCatalog(await response.arrayBuffer());
}

export function createBackup(records, exercises, now = Date.now()) {
  const book = XLSX.utils.book_new();
  function append(name, rows, widths, filter = false) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols'] = widths.map(wch => ({ wch }));
    if (filter) sheet['!autofilter'] = { ref: sheet['!ref'] };
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  const archive = [...records.values()];
  const routine = resolveRoutine(records.get(routineKey)?.data);
  if (archive.length > maxBackupRows) throw new Error('Il diario supera il limite di righe per un backup.');
  append('Backup', [['FlexRep', backupVersion], ['Creato il (UTC)', iso(now)]], [24, 31]);
  const logs = [];
  for (const { id, data } of archive) {
    if (!data || !id.startsWith('log:')) continue;
    const [, cycle, day, slot, exercise, index] = id.split(':');
    logs.push([iso(data.at), workoutTitle(day, routine, data.workout), slot, data.name, exercise, Number(index) + 1, modes[data.mode].label,
      data.weight, data.reps, cycle]);
  }
  logs.sort((a, b) => b[0].localeCompare(a[0]) || a[5] - b[5]);
  append('Storico', [['Data (UTC)', 'Allenamento', 'Slot', 'Esercizio', 'ID esercizio', 'Serie', 'Modalità',
    'Peso (kg)', 'Ripetizioni', 'Sessione'], ...logs], [27, 30, 22, 38, 28, 8, 24, 12, 12, 38], true);
  const favorites = archive.filter(({ id, data }) => id.startsWith('fav:') && data === true)
    .map(({ id }) => [id.slice(4), exercises.get(id.slice(4))?.name ?? id.slice(4)]);
  append('Preferiti', [['ID esercizio', 'Esercizio'], ...favorites], [42, 42], true);
  const custom = archive.filter(({ id }) => id.startsWith('custom:')).map(({ data }) =>
    [data.id, data.name, data.movement, data.equipment, modes[data.mode].label]);
  append('Personalizzati', [['ID', 'Esercizio', 'Movimento', 'Attrezzo', 'Carico'], ...custom], [45, 37, 24, 26, 22], true);
  append('Dati', [backupColumns, ...archive.map(({ id, clock, writer, data }) => [id, clock, writer, JSON.stringify(data)])],
    [55, 19, 38, 55], true);
  const output = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true });
  if (output.byteLength > maxBytes) throw new Error('Il backup supera il limite di 16 MB.');
  return output;
}

export function readBackup(buffer) {
  const book = readWorkbook(buffer);
  const [[app, version] = []] = cells(book, 'Backup');
  if (app !== 'FlexRep' || version !== backupVersion) throw new Error('Versione del backup FlexRep incompatibile.');
  const [header, ...rows] = cells(book, 'Dati');
  if (!backupColumns.every((column, i) => header?.[i] === column) || rows.length > maxBackupRows) {
    throw new Error('Il foglio Dati è incompleto o troppo grande.');
  }
  const records = new Map();
  for (const [id, clock, writer, value] of rows) {
    let data;
    try { data = JSON.parse(value); } catch { throw new Error('Valore non valido nel foglio Dati.'); }
    const record = { id, clock, writer, data };
    if (typeof value !== 'string' || records.has(id) || !validRecord(record)) {
      throw new Error('Record duplicato o non valido nel foglio Dati.');
    }
    records.set(id, record);
  }
  return [...records.values()];
}

export function downloadBackup(buffer) {
  const url = URL.createObjectURL(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const a = document.createElement('a');
  a.href = url;
  const localDate = new Intl.DateTimeFormat('sv-SE').format(new Date());
  a.download = 'FlexRep-backup-' + localDate + '.xlsx';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
