import * as config from '../firebase-config.js';
import { MAX_SETS } from './plan.js';
import { getCycle, initialCycle, isNewer, keys, validExercise } from './records.js';
import { emptyRoutine, resolveRoutine, routineKey, starterRoutine, usesStarterSlot } from './routine.js';
import { setupRoutineEditor } from './routine-editor.js';
import { editSeries, seriesToSave } from './series.js';
import { legacyState, openStorage } from './storage.js';
import { createBackup, downloadBackup, fetchCatalog, readBackup } from './excel.js';
import { startGoogleSignIn } from './google-signin.js';
import { byId, isFavorite, refreshRoutineStatus, renderCatalog, renderProgress, renderRoutine, setupViews, slotInfo } from './views.js';

const { firebaseConfig, googleOAuthClientId } = config;
const state = {
  records: new Map(), exercises: new Map(), view: 'routine', day: null, expanded: new Set(),
  routine: resolveRoutine(),
  legacyRoutine: false, needsSignIn: false,
  progressId: '', progressMode: '', scope: null, user: null, version: 0,
};
let storage;
let cloud;
let sync;
let syncKind = 'local';
let catalog = new Map();
let catalogIssue = '';
let toastTimer;
let installPrompt;
let confirmAction;
let repaint = false;
let switching = false;
let initializing = true;
let fatal = false;
const views = ['routine', 'progress', 'catalog'];
const activeDay = () => state.routine.days.find(item => item.id === state.day);
const findSlot = element => activeDay()?.items.find(item => item.id === element.closest('[data-slot]')?.dataset.slot);
const unavailable = () => switching || !state.scope;

function toast(message) {
  clearTimeout(toastTimer);
  const field = byId('toast');
  field.textContent = message;
  field.hidden = false;
  toastTimer = setTimeout(() => { field.hidden = true; }, 4300);
}

function errorNotice(message) {
  const field = byId('error');
  field.textContent = message;
  field.hidden = !message;
}

const statuses = {
  local: 'Diario su questo dispositivo',
  offline: 'Offline · modifiche salvate qui',
  waiting: 'Connessione a Firestore in corso',
  pending: 'Sincronizzazione in corso',
  synced: 'Diario sincronizzato',
  error: 'Sincronizzazione da riprovare · dati salvati qui',
};

function showStatus(kind = syncKind, error) {
  syncKind = kind;
  const label = statuses[kind];
  byId('footer-status').textContent = label;
  byId('footer-dot').classList.toggle('error', kind === 'error');
  byId('sign-in').hidden = !cloud || !googleOAuthClientId || Boolean(state.user) || fatal;
  byId('sign-in').disabled = unavailable() || !navigator.onLine;
  byId('sign-out').hidden = !cloud || !state.user;
  byId('sign-out').disabled = unavailable();
  byId('sync-retry').hidden = !state.user || kind !== 'error';
  const userLabel = state.user?.email || state.user?.displayName || 'Account Google';
  byId('account-status').textContent = state.user ? userLabel + ' · ' + label
    : cloud && googleOAuthClientId ? 'Profilo locale. Accedi con Google per usare un diario personale su più dispositivi.'
      : 'Profilo locale. Collega un progetto Firebase per usare Google e sincronizzare.';
  if (error?.code === 'permission-denied') byId('account-status').textContent += ' Controlla le regole Firestore.';
  if (!state.user && cloud && !navigator.onLine) byId('account-status').textContent += ' L’accesso richiede una connessione.';
  byId('export').disabled = unavailable();
  byId('import').disabled = unavailable();
}

function setScope() {
  for (const id of views) byId(id).hidden = unavailable() || state.view !== id;
  byId('loading').hidden = fatal || !unavailable();
  byId('settings-button').disabled = switching || fatal;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    button.disabled = unavailable();
  }
}

function renderView() {
  repaint = false;
  setScope();
  if (unavailable()) return;
  if (state.view === 'routine') renderRoutine(state);
  if (state.view === 'catalog') renderCatalog(state);
  if (state.view === 'progress') renderProgress(state);
}

function renderAfterSync() {
  if (repaint) return;
  repaint = true;
  requestAnimationFrame(() => {
    if (!repaint) return;
    if (state.view === 'routine' && document.activeElement?.closest('#items')) return;
    renderView();
  });
}

function updateExercises() {
  state.exercises = new Map(catalog);
  for (const { id, data } of state.records.values()) {
    if (id.startsWith('custom:')) state.exercises.set(data.id, data);
  }
}

function applyRecords(records) {
  let custom = false;
  let routine = false;
  for (const record of records) {
    const previous = state.records.get(record.id);
    if (isNewer(record, previous) || (previous?.pending === 2 && record.pending === 0)
        || (previous?.clock === record.clock && previous.writer === record.writer)) {
      state.records.set(record.id, record);
      if (record.id.startsWith('custom:')) custom = true;
      if (record.id === routineKey) routine = true;
      if (!state.legacyRoutine && usesStarterSlot(record.id)) {
        state.legacyRoutine = true;
        if (!state.records.has(routineKey)) routine = true;
      }
    }
  }
  if (custom) updateExercises();
  if (routine) updateRoutine(state.day);
}

const dayKey = scope => 'flexrep-day:' + scope;
function savedDay(scope) {
  try { return localStorage.getItem(dayKey(scope)); } catch { return null; }
}
function setDay(day) {
  state.day = day;
  try { localStorage.setItem(dayKey(state.scope), day); } catch { /* Navigation still works. */ }
}

function updateRoutine(previousDay) {
  state.routine = resolveRoutine(state.records.get(routineKey)?.data, state.legacyRoutine ? starterRoutine() : emptyRoutine());
  const day = state.routine.days.find(item => item.id === previousDay) ?? state.routine.days[0];
  if (!day) {
    state.day = null;
    return;
  }
  setDay(day.id);
  if (!day.items.some(slot => state.expanded.has(slot.id))) state.expanded.add(day.items[0].id);
}

async function switchUser(user, migratedDay) {
  const version = ++state.version;
  const scope = storage.scopeFor(user?.uid);
  sync?.stop();
  sync = null;
  switching = true;
  if (!initializing) {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  }
  confirmAction = null;
  state.scope = null;
  state.user = user;
  state.needsSignIn = Boolean(cloud && googleOAuthClientId && !user);
  state.records = new Map();
  state.exercises = new Map();
  // Remove personal content while the next account loads.
  for (const id of ['items', 'week-summary', 'muscle-summary', 'progress-content', 'catalog-list']) byId(id).replaceChildren();
  byId('progress-exercise').replaceChildren();
  byId('progress-mode').replaceChildren();
  byId('catalog-search').value = '';
  byId('catalog-group').value = '';
  byId('catalog-favs').checked = false;
  byId('progress-group').value = '';
  byId('custom-form').reset();
  byId('settings-feedback').textContent = '';
  byId('account-feedback').textContent = '';
  byId('toast').hidden = true;
  errorNotice('');
  setScope();
  showStatus(user ? 'waiting' : 'local');
  try {
    const records = await storage.load(scope);
    if (version !== state.version) return;
    state.scope = scope;
    state.records = new Map(records.map(record => [record.id, record]));
    updateExercises();
    state.expanded = new Set();
    const previousDay = savedDay(scope);
    state.legacyRoutine = Boolean(/^[ACBD]$/.test(previousDay ?? '') || (!user && migratedDay)
      || records.some(record => usesStarterSlot(record.id)));
    updateRoutine(previousDay ?? (user ? null : migratedDay));
    state.progressId = '';
    state.progressMode = '';
    state.view = 'routine';
    switching = false;
    initializing = false;
    renderView();
    showStatus(user ? 'waiting' : 'local');
    if (user) sync = cloud.sync(user.uid, scope, storage, {
      changed(changed) {
        if (version !== state.version) return;
        applyRecords(changed);
        renderAfterSync();
      },
      status(kind, error) { if (version === state.version) showStatus(kind, error); },
    });
  } catch (error) {
    if (version === state.version) loadFailed(error);
  }
}

function loadFailed(error) {
  fatal = true;
  byId('loading').hidden = true;
  setScope();
  showStatus('error');
  errorNotice('Impossibile aprire il salvataggio locale. Riapri FlexRep in un browser con IndexedDB disponibile.');
  console.error(error);
}

async function save(ids, build, repaintNow = true, createOnly = false) {
  if (unavailable()) return null;
  const { scope, version } = state;
  try {
    const records = await storage.mutate(scope, ids, build, createOnly);
    if (version !== state.version) return null;
    applyRecords(records);
    if (records.length) {
      errorNotice('');
      if (repaintNow) renderView();
      else if (state.view === 'routine') refreshRoutineStatus(state);
      sync?.kick();
    }
    return records;
  } catch (error) {
    if (version === state.version) errorNotice('Modifica non salvata. ' + (error.message ?? 'Riprova.'));
    return null;
  }
}

function selectDay(day, focus = false) {
  setDay(day);
  const { items } = activeDay();
  if (!items.some(slot => state.expanded.has(slot.id))) state.expanded.add(items[0].id);
  renderView();
  if (focus) byId('tab-' + day).focus();
}

function showConfirm(title, message, label, action) {
  const dialog = byId('confirm');
  dialog.returnValue = 'cancel';
  byId('confirm-title').textContent = title;
  byId('confirm-text').textContent = message;
  byId('confirm-action').textContent = label;
  confirmAction = action;
  dialog.showModal();
}

function fieldValue(field) {
  const raw = field.value.trim();
  if (raw === '') return null;
  const reps = field.dataset.field === 'reps';
  if (reps && /^\d{1,3}$/.test(raw) && Number(raw) > 0) return Number(raw);
  if (!reps && /^(?:\d{1,4}(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(raw)) {
    const number = Number(raw.replace(',', '.'));
    if (number <= 2000) return number;
  }
  return undefined;
}

function editRow(field, slot) {
  const { exercise, count, cycle } = slotInfo(state, slot);
  const { field: name } = field.dataset;
  const index = Number(field.dataset.index);
  const value = fieldValue(field);
  if (!exercise || field.disabled || value === undefined || !Number.isInteger(index) || index < 0 || index >= count) return;
  const { day } = state;
  const countId = keys.count(slot.id, exercise.id);
  const draftIds = Array.from({ length: index === 0 ? count : index + 1 }, (_, i) => keys.row(slot.id, exercise.id, i));
  const logIds = draftIds.map((_, i) => keys.log(cycle, slot.id, exercise.id, i));
  void save([keys.week, keys.day(day), countId, ...draftIds, ...logIds], current => {
    if (getCycle(current, day) !== cycle || (current.get(countId)?.data ?? slot.sets) !== count) return [];
    const drafts = draftIds.map(id => current.get(id)?.data);
    const logs = logIds.map(id => current.get(id)?.data);
    return editSeries(drafts, exercise, logs, index, name, value).map(([i, row]) => [draftIds[i], row]);
  }, false);
}

async function saveSeries(button, slot, exercise, count, cycle) {
  const { id: day, title } = activeDay();
  const draftIds = Array.from({ length: count }, (_, i) => keys.row(slot.id, exercise.id, i));
  const logIds = draftIds.map((_, i) => keys.log(cycle, slot.id, exercise.id, i));
  const dayId = keys.day(day);
  const countId = keys.count(slot.id, exercise.id);
  button.disabled = true;
  const result = await save([keys.week, dayId, countId, ...draftIds, ...logIds], current => {
    if (getCycle(current, day) !== cycle || (current.get(countId)?.data ?? slot.sets) !== count) {
      throw new Error('Nel frattempo è cambiato l’allenamento. Riaprilo e riprova.');
    }
    return seriesToSave(draftIds.map(id => current.get(id)?.data), exercise,
      logIds.map(id => current.get(id)?.data), Date.now(), title).map(([i, value]) => [logIds[i], value]);
  }, false);
  if (result?.length) toast(result.length === 1 ? 'Serie salvata.' : result.length + ' serie salvate.');
  else if (button.isConnected) refreshRoutineStatus(state);
}

setupViews();
setupRoutineEditor({
  current: () => ({ raw: state.records.get(routineKey)?.data, fallback: state.legacyRoutine ? starterRoutine() : emptyRoutine() }),
  save: (previous, next) => save([routineKey], current => {
    if (current.get(routineKey)?.data !== previous) {
      throw new Error('La scheda è stata modificata su un altro dispositivo. Chiudi questa finestra e riaprila.');
    }
    return [[routineKey, next]];
  }, true, previous === undefined),
  saved: () => toast('Scheda personale salvata.'),
});
setScope();
byId('theme').value = window.flexrepTheme.choice;
byId('theme').addEventListener('change', event => window.flexrepTheme.select(event.target.value));
byId('settings-button').addEventListener('click', () => {
  byId('settings-feedback').textContent = '';
  byId('account-feedback').textContent = '';
  byId('settings').showModal();
});
byId('routine-auth').addEventListener('click', () => {
  byId('settings-button').click();
  byId('sign-in').focus();
});
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => byId(button.dataset.close).close());
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => {
  if (unavailable()) return;
  state.view = button.dataset.view;
  renderView();
});
byId('days').addEventListener('click', event => {
  const button = event.target.closest('[data-day]');
  if (button && !unavailable()) selectDay(button.dataset.day, true);
});
byId('days').addEventListener('keydown', event => {
  const { days } = state.routine;
  const i = days.findIndex(day => day.id === state.day);
  const destinations = { ArrowRight: (i + 1) % days.length, ArrowLeft: (i + days.length - 1) % days.length,
    Home: 0, End: days.length - 1 };
  if (!Object.hasOwn(destinations, event.key)) return;
  event.preventDefault();
  selectDay(days[destinations[event.key]].id, true);
});
byId('items').addEventListener('toggle', event => {
  if (event.target.tagName !== 'DETAILS' || !event.target.isConnected) return;
  if (event.target.open) state.expanded.add(event.target.dataset.slot);
  else state.expanded.delete(event.target.dataset.slot);
}, true);
byId('items').addEventListener('change', event => {
  const { target } = event;
  const slot = findSlot(target);
  if (!slot) return;
  if (target.matches('[data-exercise]') && target.value) {
    if (!slotInfo(state, slot).compatible.some(item => item.id === target.value)) return;
    void save([keys.selected(slot.id)], () => [[keys.selected(slot.id), target.value]]).then(result => {
      if (result) document.querySelector('[data-slot="' + slot.id + '"] [data-exercise]')?.focus();
    });
  }
});
byId('items').addEventListener('input', event => {
  const { target } = event;
  if (!['weight', 'reps'].includes(target.dataset.field)) return;
  const slot = findSlot(target);
  if (slot) editRow(target, slot);
});
byId('items').addEventListener('focusout', event => {
  const { target } = event;
  if (['weight', 'reps'].includes(target.dataset.field)) {
    const slot = findSlot(target);
    const row = slot && slotInfo(state, slot).rows[Number(target.dataset.index)];
    if (fieldValue(target) === undefined) {
      target.value = String(row?.[target.dataset.field] ?? '').replace('.', ',');
    }
  }
  if (repaint) requestAnimationFrame(() => {
    if (repaint && !document.activeElement?.closest('#items')) renderView();
  });
});
byId('items').addEventListener('click', event => {
  const button = event.target.closest('[data-count], [data-history], [data-save-series], [data-undo-series]');
  if (!button) return;
  const slot = findSlot(button);
  if (!slot) return;
  const { exercise, count, cycle, rows } = slotInfo(state, slot);
  if (!exercise) return;
  if (Object.hasOwn(button.dataset, 'saveSeries')) {
    void saveSeries(button, slot, exercise, count, cycle);
    return;
  }
  if (Object.hasOwn(button.dataset, 'undoSeries')) {
    const index = rows.findLastIndex(row => row.done);
    if (index < 0) return;
    const { day } = state;
    const log = keys.log(cycle, slot.id, exercise.id, index);
    const previous = state.records.get(log);
    void save([keys.week, keys.day(day), log], current => {
      const saved = current.get(log);
      if (getCycle(current, day) !== cycle || saved?.clock !== previous?.clock || saved?.writer !== previous?.writer) {
        throw new Error('Nel frattempo è cambiato l’allenamento. Riaprilo e riprova.');
      }
      return saved?.data ? [[log, null]] : [];
    }, false).then(result => { if (result?.length) toast('Ultima serie salvata annullata.'); });
    return;
  }
  if (button.dataset.history) {
    state.view = 'progress';
    state.progressId = exercise.id;
    state.progressMode = '';
    byId('progress-group').value = '';
    renderView();
    byId('progress-exercise').focus();
    return;
  }
  const increment = Number(button.dataset.count);
  const id = keys.count(slot.id, exercise.id);
  const last = keys.log(cycle, slot.id, exercise.id, count - 1);
  void save([id, last], current => {
    const previous = current.get(id)?.data ?? slot.sets;
    if (previous !== count || previous + increment < 1 || previous + increment > MAX_SETS
        || (increment < 0 && current.get(last)?.data)) return [];
    return [[id, previous + increment]];
  }).then(result => {
    if (result?.length) document.querySelector('[data-slot="' + slot.id + '"] [data-count="' + increment + '"]')?.focus();
  });
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-favorite]');
  if (!button || unavailable()) return;
  const { favorite: id } = button.dataset;
  const key = keys.favorite(id);
  const slotId = button.closest('[data-slot]')?.dataset.slot;
  void save([key], current => [[key, current.get(key)?.data !== true]]).then(result => {
    if (!result) return;
    const root = slotId ? document.querySelector('[data-slot="' + slotId + '"]') : byId('catalog-list');
    (root?.querySelector('[data-favorite="' + id + '"]') ?? byId('catalog-favs')).focus();
    toast(isFavorite(state, id) ? 'Aggiunto ai preferiti.' : 'Rimosso dai preferiti.');
  });
});

byId('week-reset').addEventListener('click', () => showConfirm('Nuova settimana?',
  'Riparti con una nuova settimana. Le serie registrate restano nello storico e ritroverai i carichi e le ripetizioni inseriti.',
  'Inizia settimana', async () => {
    if (await save([keys.week], () => [[keys.week, crypto.randomUUID()]], false)) {
      selectDay(state.routine.days[0].id);
      toast('Nuova settimana iniziata.');
    }
  }));
byId('day-reset').addEventListener('click', () => {
  const { id: day, title } = activeDay();
  const id = keys.day(day);
  showConfirm('Azzera questo allenamento?', 'Avvia una nuova sessione per «' + title + '». Le serie registrate restano nello storico.',
    'Azzera giorno', async () => {
      if (await save([keys.week, id], current =>
        [[id, { week: current.get(keys.week)?.data ?? initialCycle, cycle: crypto.randomUUID() }]])) {
        toast('Nuova sessione iniziata.');
      }
    });
});
byId('confirm').addEventListener('close', () => {
  const action = confirmAction;
  confirmAction = null;
  if (byId('confirm').returnValue === 'ok' && action) void action();
});

for (const id of ['catalog-search', 'catalog-group', 'catalog-favs']) byId(id).addEventListener('input', () => renderCatalog(state));
byId('progress-group').addEventListener('change', () => renderProgress(state));
byId('progress-exercise').addEventListener('change', event => {
  state.progressId = event.target.value;
  state.progressMode = '';
  renderProgress(state);
});
byId('progress-mode').addEventListener('change', event => {
  state.progressMode = event.target.value;
  renderProgress(state);
});
byId('custom-open').addEventListener('click', () => {
  byId('custom-form').reset();
  byId('custom-feedback').textContent = '';
  byId('custom').showModal();
});
byId('custom-form').addEventListener('submit', async event => {
  event.preventDefault();
  const exercise = {
    id: 'custom-' + crypto.randomUUID(),
    name: byId('custom-name').value.trim(),
    movement: byId('custom-move').value,
    equipment: byId('custom-equipment').value.trim(),
    mode: byId('custom-mode').value,
  };
  if (!validExercise(exercise)) { byId('custom-feedback').textContent = 'Completa il nome e scegli un movimento.'; return; }
  const submit = event.target.querySelector('[type="submit"]');
  submit.disabled = true;
  const key = keys.custom(exercise.id);
  const result = await save([key], () => [[key, exercise]], false);
  submit.disabled = false;
  if (!result) return;
  byId('custom').close();
  byId('catalog-search').value = exercise.name;
  byId('catalog-group').value = '';
  byId('catalog-favs').checked = false;
  renderView();
  toast('Esercizio aggiunto all’archivio personale.');
});

byId('export').addEventListener('click', async () => {
  const { scope, version } = state;
  if (unavailable()) return;
  try {
    const records = await storage.load(scope);
    if (state.version !== version) return;
    downloadBackup(createBackup(new Map(records.map(record => [record.id, record])), state.exercises));
    byId('settings-feedback').textContent = 'Backup esportato.';
  } catch (error) {
    if (state.version === version) byId('settings-feedback').textContent = 'Esportazione non riuscita. ' + error.message;
  }
});
byId('import').addEventListener('click', () => {
  byId('import-file').value = '';
  byId('import-file').click();
});
byId('import-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  if (!file || unavailable()) return;
  const { scope, version } = state;
  try {
    if (file.size > 16 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx')) throw new Error('Scegli un file .xlsx fino a 16 MB.');
    const records = readBackup(await file.arrayBuffer());
    if (state.version !== version) return;
    byId('settings').close();
    const profile = state.user?.email || state.user?.displayName || 'Profilo locale';
    showConfirm('Importa backup Excel?', records.length + ' record nel backup. Destinazione: ' + profile + '.', 'Importa', async () => {
      if (state.version !== version) return;
      try {
        const changes = await storage.receive(scope, records, true, true);
        if (state.version !== version) return;
        applyRecords(changes);
        sync?.kick();
        renderView();
        toast(changes.length ? 'Backup importato. ' + changes.length + ' record aggiunti.' : 'I record del backup sono già presenti.');
      } catch (error) { errorNotice('Importazione non riuscita. ' + error.message); }
    });
  } catch (error) {
    if (state.version === version) byId('settings-feedback').textContent = 'Importazione non riuscita. ' + error.message;
  }
});

byId('sign-in').addEventListener('click', () => {
  if (!googleOAuthClientId || unavailable()) return;
  try { startGoogleSignIn(googleOAuthClientId); } catch {
    byId('account-feedback').textContent = 'Apri FlexRep in una normale scheda del browser e riprova.';
  }
});
byId('sign-out').addEventListener('click', async () => {
  try { await cloud.signOut(); } catch { byId('account-feedback').textContent = 'Uscita non riuscita. Riprova.'; }
});
byId('sync-retry').addEventListener('click', () => sync?.retry());
window.addEventListener('online', () => showStatus());
window.addEventListener('offline', () => showStatus(state.user ? 'offline' : 'local'));

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  byId('install-section').hidden = false;
});
byId('install').addEventListener('click', async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  installPrompt = null;
  byId('install-section').hidden = true;
});
window.addEventListener('appinstalled', () => { byId('install-section').hidden = true; });

async function start() {
  const catalogReady = fetchCatalog().catch(error => {
    catalogIssue = error.message;
    return new Map();
  });
  storage = await openStorage(firebaseConfig?.projectId ?? '');
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('./sw.js').catch(error => console.warn('FlexRep offline:', error));
  }
  const migrated = await storage.migrateLegacy(legacyState());
  catalog = await catalogReady;
  if (catalogIssue) {
    byId('catalog-error').hidden = false;
    byId('catalog-error').textContent = catalogIssue + ' Puoi continuare con gli esercizi personalizzati.';
  }
  storage.subscribe((scope, records) => {
    if (scope !== state.scope) return;
    applyRecords(records);
    renderAfterSync();
    sync?.kick();
  });
  if (firebaseConfig) {
    try {
      cloud = (await import('./cloud.js')).connectCloud(firebaseConfig);
      cloud.watchUser(user => void switchUser(user, migrated?.day));
      return;
    } catch (error) {
      console.error(error);
      catalogIssue = 'Configurazione Firebase da verificare.';
    }
  }
  await switchUser(null, migrated?.day);
  if (firebaseConfig && !cloud) errorNotice(catalogIssue);
  if (migrated?.count) toast(migrated.count === 1 ? 'Una spunta della versione 3.0 recuperata nel profilo locale.'
    : migrated.count + ' spunte della versione 3.0 recuperate nel profilo locale.');
}

start().catch(loadFailed);
