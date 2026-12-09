import { validExercise, validRecord } from './records.js';
import { MAX_SETS, modes, movements } from './plan.js';
import { MAX_DAYS, MAX_MOVEMENTS, newDayId, newMovementId, readRoutine, resolveMovement,
  resolveRoutine, routineKey, starterRoutine, workoutTitle } from './routine.js';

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

function readWorkbook(buffer, routine = false) {
  const header = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  if (buffer.byteLength > maxBytes || header.join(',') !== '80,75,3,4') {
    throw new Error('Scegli un file .xlsx valido, fino a 16 MB.');
  }
  const book = XLSX.read(buffer, { sheetRows: routine ? 1002 : maxBackupRows + 2, cellFormula: true });
  if (!routine && Object.values(book.Sheets).some(sheet => Object.keys(sheet).some(key => sheet[key]?.f))) {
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

export const routineMovementLabel = (group, movement) => group === movement ? group : group + ' / ' + movement;

function routineRows(book, name, headers, automated) {
  const sheet = book.Sheets[name];
  if (!sheet?.['!ref']) throw new Error('Manca il foglio ' + name + '.');
  const end = XLSX.utils.decode_range(sheet['!fullref'] ?? sheet['!ref']).e.r;
  if (end > 1000) throw new Error('Troppe righe nel foglio ' + name + '.');
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null,
    range: { s: { r: 4, c: 1 }, e: { r: Math.max(4, end), c: automated ? 5 : 4 } } });
  if (!headers.every((header, i) => rows[0]?.[i] === header)) throw new Error('Controlla le intestazioni del foglio ' + name + '.');
  return rows.slice(1).flatMap((cells, i) => {
    const line = i + 6;
    for (const column of automated ? ['B', 'C', 'D', 'F'] : ['B', 'C', 'D', 'E']) {
      const cell = sheet[column + line];
      if (cell?.f || cell?.F) throw new Error('Inserisci un valore nel foglio ' + name + ', cella ' + column + line + '.');
    }
    const inputs = automated && name === 'Giorni' ? [cells[1]] : cells.slice(0, 3);
    if (!inputs.some(value => value != null && String(value).trim())) return [];
    return [{ cells, line, reference: cells[automated ? 4 : 3] }];
  });
}

export function readRoutineWorkbook(buffer, previous) {
  const book = readWorkbook(buffer, true);
  const cover = book.Sheets.Scheda;
  if (cover?.B5?.v !== 'Nome scheda' || cover.C5?.f || cover.C5?.F || typeof cover.C5?.v !== 'string' || !cover.C5.v.trim()) {
    throw new Error('Inserisci il nome della scheda in C5 nel foglio Scheda.');
  }
  const title = cover.C5.v.trim();
  const automated = book.Sheets.Giorni?.F5?.v === 'ID giorno';
  if (automated !== (book.Sheets.Movimenti?.F5?.v === 'ID movimento')) {
    throw new Error('Manca una colonna del modello FlexRep. Scarica di nuovo il modello.');
  }
  const labels = new Map(Object.entries(movements).map(([id, [group, label]]) => [routineMovementLabel(group, label), id]));
  const known = new Map([...starterRoutine().days, ...(previous?.days ?? [])].map(day => [day.id, day]));
  const days = new Map();
  const referencedDays = new Set();
  const referencedMovements = new Set();
  const codeOf = value => String(value ?? '').trim().toUpperCase();
  for (const { cells: [rawCode, dayName, flag], line, reference } of routineRows(book, 'Giorni',
    ['Codice giorno', 'Nome allenamento', 'Facoltativo'], automated)) {
    const code = codeOf(rawCode);
    if (!code || days.has(code) || typeof dayName !== 'string' || !dayName.trim()) {
      throw new Error('Controlla il codice univoco e il nome nel foglio Giorni, riga ' + line + '.');
    }
    const optionalValue = String(flag ?? '').trim().toLowerCase();
    if (!['sì', 'si', 'no', 'true', 'false', '1', '0', ''].includes(optionalValue)) {
      throw new Error('Indica Sì o No nel foglio Giorni, riga ' + line + '.');
    }
    const knownDay = known.has(reference) && !referencedDays.has(reference);
    const id = knownDay ? reference : newDayId();
    referencedDays.add(id);
    days.set(code, { id, title: dayName.trim(), optional: ['sì', 'si', 'true', '1'].includes(optionalValue), items: [] });
  }
  if (!days.size || days.size > MAX_DAYS) throw new Error('Inserisci da 1 a ' + MAX_DAYS + ' allenamenti nel foglio Giorni.');
  for (const { cells: [rawCode, label, amount], line, reference } of routineRows(book, 'Movimenti',
    ['Codice giorno', 'Movimento', 'Serie'], automated)) {
    const day = days.get(codeOf(rawCode));
    const text = typeof label === 'string' ? label.trim() : '';
    const movement = labels.get(text) ?? (Object.hasOwn(movements, text) ? text : null);
    const sets = amount == null ? 0 : Number(amount);
    if (!day || !movement || !Number.isInteger(sets) || sets < 1 || sets > MAX_SETS) {
      throw new Error('Controlla il codice giorno, il movimento e il numero di serie nel foglio Movimenti, riga ' + line + '.');
    }
    if (day.items.length >= MAX_MOVEMENTS) throw new Error('Troppi movimenti per «' + day.title + '».');
    const original = known.get(day.id)?.items.find(item => item.id === reference);
    if (original && !referencedMovements.has(reference) && resolveMovement(original).compatible[0] === movement) {
      referencedMovements.add(reference);
      day.items.push({ ...original, sets });
    } else {
      day.items.push({ id: newMovementId(day.id), sets, movement });
    }
  }
  const result = { title, days: [...days.values()] };
  const empty = result.days.find(day => !day.items.length);
  if (empty) throw new Error('Aggiungi almeno un movimento per «' + empty.title + '».');
  if (!readRoutine(JSON.stringify(result))) throw new Error('Controlla che i nomi siano di massimo 60 caratteri.');
  return result;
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

export function downloadWorkbook(buffer, filename) {
  const url = URL.createObjectURL(new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function downloadBackup(buffer) {
  const localDate = new Intl.DateTimeFormat('sv-SE').format(new Date());
  downloadWorkbook(buffer, 'FlexRep-backup-' + localDate + '.xlsx');
}
