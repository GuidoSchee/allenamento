import { MAX_SETS, modes, movements } from './plan.js';
import { getCycle, history, keys, metrics } from './records.js';
import { workoutTitle } from './routine.js';
import { seriesRows } from './series.js';

export const byId = id => document.getElementById(id);
const paths = {
  dumbbell: '<path d="M6 7v10M3 9v6m15-8v10m3-8v6M6 12h12"/>',
  chart: '<path d="M3 3v18h18M7 15l4-4 3 2 5-6"/>',
  library: '<path d="M4 5h4v14H4zm7 0h4v14h-4zm7 1 3-.8 3 13-3 .8z" transform="translate(-1 0)"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.7 2.4 2 .9 2.2-.9L21 8.8 19.5 11v2l1.5 2.2-2.1 3.4-2.2-.9-2 .9L14 21h-4l-.7-2.4-2-.9-2.2.9L3 15.2 4.5 13v-2L3 8.8l2.1-3.4 2.2.9 2-.9z"/>',
  reset: '<path d="M3 12a9 9 0 1 1 2.5 6.2M3 5v7h7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5zm9 10-9 5-9-5m18 5-9 5-9-5"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  edit: '<path d="M12 20h9M16 4l4 4L9 19l-5 1 1-5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 16v4h16v-4"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const svg = name => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[name] + '</svg>';
export const icon = (name, extra = '') => '<span class="icon ' + extra + '">' + svg(name) + '</span>';
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const integer = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('it-IT', { dateStyle: 'medium' });
const shortDate = new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit' });
const compareText = (a, b) => a.localeCompare(b, 'it');
const groups = [...new Set(Object.values(movements).map(([group]) => group))].sort(compareText);
const option = (value, label, selected = false) =>
  '<option value="' + escape(value) + '"' + (selected ? ' selected' : '') + '>' + escape(label) + '</option>';

export function setupViews() {
  for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = svg(element.dataset.icon);
  const groupOptions = () => option('', 'Tutti i gruppi') + groups.map(group => option(group, group)).join('');
  byId('progress-group').innerHTML = groupOptions();
  byId('catalog-group').innerHTML = groupOptions();
  byId('custom-move').innerHTML = option('', 'Scegli il movimento')
    + Object.entries(movements).map(([id, [group, label]]) => option(id, group === label ? group : group + ' · ' + label)).join('');
  byId('custom-mode').innerHTML = Object.entries(modes).map(([id, mode]) => option(id, mode.label)).join('');
  const plot = () => { if (!byId('progress').hidden) drawTrend(); };
  new ResizeObserver(plot).observe(byId('progress'));
  new MutationObserver(plot).observe(document.documentElement, { attributeFilter: ['data-theme'] });
}

export function isFavorite(state, id) {
  return state.records.get(keys.favorite(id))?.data === true;
}

export function slotInfo(state, slot) {
  const selection = state.records.get(keys.selected(slot.id))?.data;
  const compatible = [...state.exercises.values()].filter(exercise => slot.compatible.includes(exercise.movement));
  const exercise = selection ? compatible.find(item => item.id === selection)
    : slot.compatible.map(move => compatible.find(item => item.movement === move)).find(Boolean);
  const cycle = getCycle(state.records, slot.id.split(':')[0]);
  const count = state.records.get(keys.count(slot.id, exercise?.id))?.data ?? slot.sets;
  const drafts = Array.from({ length: count }, (_, index) => state.records.get(keys.row(slot.id, exercise?.id, index))?.data);
  const logs = drafts.map((_, index) => state.records.get(keys.log(cycle, slot.id, exercise?.id, index))?.data);
  const rows = seriesRows(drafts, exercise, logs);
  const legacy = state.records.get(keys.legacy(cycle, slot.id))?.data === true;
  const done = rows.filter(row => row.done).length;
  return { slot, selection, compatible, exercise, cycle, count, rows, done, legacy, complete: legacy || done === count };
}

const favoriteButton = (state, exercise) => {
  const favorite = isFavorite(state, exercise.id);
  return `<button type="button" class="icon-btn favorite" data-favorite="${escape(exercise.id)}" aria-pressed="${favorite}"
    aria-label="${escape((favorite ? 'Rimuovi dai preferiti: ' : 'Aggiungi ai preferiti: ') + exercise.name)}">${icon('star')}</button>`;
};
const seriesText = set => set.mode === 'bodyweight' ? integer.format(set.reps) + ' rip.'
  : integer.format(set.weight) + ' ' + modes[set.mode].unit + ' × ' + integer.format(set.reps);
const disabled = condition => condition ? ' disabled' : '';
const fieldText = (row, field) => String(row[field] ?? '').replace('.', ',');
const saveSeriesLabel = count => count === 1 ? 'Salva 1 serie' : count ? 'Salva ' + count + ' serie' : 'Salva serie';

function renderRows(info) {
  const { exercise, rows, count } = info;
  if (!exercise) return '';
  const mode = modes[exercise.mode];
  const bodyweight = exercise.mode === 'bodyweight';
  const changed = rows.filter(row => row.changed).length;
  return `<p class="load-mode">${mode.label}</p>
    <div class="set-grid set-header ${bodyweight ? 'bodyweight' : ''}" aria-hidden="true">
      <span>Serie</span>${bodyweight ? '' : '<span>Peso (kg)</span>'}<span>Ripetizioni</span>
    </div>
    ${rows.map((row, i) => `<div class="set-grid set-row ${bodyweight ? 'bodyweight' : ''} ${row.done ? 'complete' : ''}">
      <span class="row-index">${i + 1}</span>
      ${bodyweight ? '' : `<input type="text" inputmode="decimal" maxlength="8" autocomplete="off" placeholder="–" data-field="weight"
        data-index="${i}" value="${fieldText(row, 'weight')}"${disabled(!row.weightEnabled)} aria-label="${mode.label}, serie ${i + 1}">`}
      <input type="text" inputmode="numeric" maxlength="3" autocomplete="off" placeholder="–" data-field="reps"
        data-index="${i}" value="${fieldText(row, 'reps')}"${disabled(!row.repsEnabled)} aria-label="Ripetizioni, serie ${i + 1}">
    </div>`).join('')}
    <p class="load-mode">${bodyweight ? 'Parti dalle ripetizioni della prima serie.' : 'Parti dal peso della prima serie.'}
      Controlla i valori proposti e salva le serie svolte.</p>
    <div class="move-actions">
      <button type="button" class="btn primary" data-save-series${disabled(!changed)}>${saveSeriesLabel(changed)}</button>
      <button type="button" class="btn text-btn" data-count="1"${disabled(count >= MAX_SETS)}>${icon('plus')} Aggiungi serie</button>
      <button type="button" class="btn text-btn" data-count="-1"${disabled(count <= 1 || rows.at(-1)?.done)}>${icon('minus')} Rimuovi ultima</button>
      <button type="button" class="btn text-btn" data-history="${escape(exercise.id)}">Vedi progressi</button>
      <button type="button" class="btn text-btn" data-undo-series${info.done ? '' : ' hidden'}>Annulla ultima serie salvata</button>
    </div>`;
}

function renderMovement(state, info) {
  const { slot, compatible, exercise, count, cycle, legacy, complete } = info;
  const sorted = compatible.slice().sort((a, b) => Number(isFavorite(state, b.id)) - Number(isFavorite(state, a.id))
    || slot.compatible.indexOf(a.movement) - slot.compatible.indexOf(b.movement) || compareText(a.name, b.name));
  const previous = exercise ? history(state.records, exercise.id, cycle + ':' + slot.id)[0] : null;
  const selectLabel = info.selection ? 'Variante non disponibile' : 'Scegli un esercizio';
  const options = (exercise ? '' : option('', selectLabel, true)) + sorted
    .map(item => option(item.id, (isFavorite(state, item.id) ? '★ ' : '') + item.name, exercise?.id === item.id)).join('');
  return `<details class="movement ${complete ? 'is-done' : ''}" data-slot="${slot.id}" ${state.expanded.has(slot.id) ? 'open' : ''}>
    <summary>
      <span class="move-icon">${icon(complete ? 'check' : 'dumbbell')}</span>
      <span class="move-title"><strong>${escape(slot.title)}</strong><small>${escape(slot.group)} · ${count} serie</small></span>
      <span class="move-count">${legacy ? 'Spunta 3.0' : info.done + '/' + count + ' fatte'}</span>${icon('chevron', 'chevron')}
    </summary>
    <div class="move-content">
      <div class="exercise-picker"><label>Variante<select data-exercise${disabled(!compatible.length)}>${options}</select></label>
        ${exercise ? favoriteButton(state, exercise) : ''}</div>
      ${compatible.length ? '' : '<p class="load-mode">Aggiungi un esercizio compatibile dall’Archivio.</p>'}
      ${renderRows(info)}
      <div class="last">${previous
        ? `<p class="last-name">Ultimo allenamento · ${date.format(previous.at)}</p><p>${previous.sets.map(seriesText).join(' · ')}</p>`
        : '<p>Nessun allenamento precedente per questa variante.</p>'}</div>
    </div>
  </details>`;
}

export function refreshRoutineStatus(state) {
  const { days } = state.routine;
  const day = days.find(item => item.id === state.day);
  const daily = new Map(days.map(item => [item.id, item.items.map(slot => slotInfo(state, slot))]));
  const doneByDay = id => daily.get(id).filter(info => info.complete).length;
  const done = doneByDay(day.id);
  const extra = days.filter(item => item.optional);
  const fixedDays = days.filter(item => !item.optional);
  const fixedDone = fixedDays.filter(item => doneByDay(item.id) === item.items.length).length;
  for (const item of days) {
    const button = byId('tab-' + item.id);
    if (!button) continue;
    button.setAttribute('aria-selected', String(item.id === day.id));
    button.tabIndex = item.id === day.id ? 0 : -1;
    button.querySelector('small').textContent = doneByDay(item.id) + '/' + item.items.length;
  }
  byId('session-count').textContent = done + '/' + day.items.length;
  byId('session-count').setAttribute('aria-label', done + ' di ' + day.items.length + ' movimenti completati');
  const activeLog = 'log:' + getCycle(state.records, day.id) + ':' + day.id + ':';
  byId('day-reset').disabled = !daily.get(day.id).some(info => info.legacy)
    && ![...state.records.values()].some(record => record.data && record.id.startsWith(activeLog));
  byId('week-summary').innerHTML = (fixedDays.length
    ? `<p class="weekly-count"><strong>${fixedDone}/${fixedDays.length}</strong> giorni fissi completati</p>
      <progress max="${fixedDays.length}" value="${fixedDone}" aria-label="Giorni fissi completati"></progress>` : '')
    + extra.map(item => `<div class="week-row"><span>${escape(item.title)} · facoltativo</span>
      <strong>${doneByDay(item.id)}/${item.items.length}</strong></div>`).join('');
  const muscleCounts = new Map();
  for (const info of daily.get(day.id)) {
    const { slot, count, complete } = info;
    const muscle = muscleCounts.get(slot.group) ?? { sets: 0, slots: 0, done: 0 };
    muscleCounts.set(slot.group, { sets: muscle.sets + count, slots: muscle.slots + 1, done: muscle.done + Number(complete) });
  }
  byId('muscle-summary').innerHTML = [...muscleCounts].map(([group, muscle]) =>
    `<div class="muscle-row"><span>${escape(group)}</span><strong title="${muscle.done}/${muscle.slots} movimenti completati">${muscle.sets} serie</strong></div>`).join('');
  for (const info of daily.get(day.id)) {
    const card = document.querySelector('[data-slot="' + info.slot.id + '"]');
    if (!card) continue;
    card.classList.toggle('is-done', info.complete);
    card.querySelector('.move-icon').innerHTML = icon(info.complete ? 'check' : 'dumbbell');
    card.querySelector('.move-count').textContent = info.legacy ? 'Spunta 3.0' : info.done + '/' + info.count + ' fatte';
    const rowFields = card.querySelectorAll('.set-row');
    info.rows.forEach((row, index) => {
      if (!rowFields[index]) return;
      rowFields[index].classList.toggle('complete', row.done);
      for (const field of rowFields[index].querySelectorAll('[data-field]')) {
        const name = field.dataset.field;
        if (document.activeElement !== field) field.value = fieldText(row, name);
        field.disabled = !row[name + 'Enabled'];
        const proposed = name === 'weight' ? row.suggestedWeight : row.suggestedReps;
        field.classList.toggle('suggested', proposed);
        field.title = proposed ? 'Valore proposto' : '';
      }
    });
    const save = card.querySelector('[data-save-series]');
    if (save) {
      const count = info.rows.filter(row => row.changed).length;
      save.textContent = saveSeriesLabel(count);
      save.disabled = !count;
    }
    const remove = card.querySelector('[data-count="-1"]');
    if (remove) remove.disabled = info.count <= 1 || Boolean(info.rows.at(-1)?.done);
    const undo = card.querySelector('[data-undo-series]');
    if (undo) undo.hidden = !info.done;
  }
}

export function renderRoutine(state) {
  const { days, title } = state.routine;
  const day = days.find(item => item.id === state.day);
  byId('routine-title').textContent = title;
  byId('workout-layout').hidden = !day;
  byId('routine-empty').hidden = Boolean(day);
  byId('week-reset').hidden = !day;
  byId('routine-edit').hidden = !day && state.needsSignIn;
  byId('routine-edit-label').textContent = day ? 'Modifica scheda' : 'Crea scheda';
  byId('routine-auth').hidden = !state.needsSignIn;
  byId('routine-empty-text').textContent = state.needsSignIn
    ? 'Accedi con Google per creare la tua scheda personale.'
    : 'Aggiungi il primo allenamento o importa una scheda da Excel.';
  if (!day) {
    byId('routine-description').textContent = '';
    byId('days').replaceChildren();
    byId('items').replaceChildren();
    return;
  }
  const workout = day.items.map(slot => slotInfo(state, slot));
  const optional = days.filter(item => item.optional).length;
  const fixed = days.length - optional;
  byId('routine-description').textContent = [
    fixed ? fixed + (fixed === 1 ? ' allenamento fisso' : ' allenamenti fissi') : '',
    optional ? optional + (optional === 1 ? ' facoltativo' : ' facoltativi') : '',
  ].filter(Boolean).join(' e ') + '.';
  byId('days').innerHTML = days.map(item =>
    `<button id="tab-${item.id}" class="day-tab ${item.optional ? 'optional' : ''}" role="tab" data-day="${item.id}" aria-controls="session"
      aria-label="${escape(item.title)}${item.optional ? ' (facoltativo)' : ''}">
      <span class="day-tab-top"><strong>${escape(item.short)}</strong><small></small></span>
      <span class="subtitle">${escape(item.subtitle)}</span>
    </button>`).join('');
  byId('session').setAttribute('aria-labelledby', 'tab-' + day.id);
  byId('session-heading').innerHTML = `${day.optional ? '<div class="day-label optional">Facoltativo</div>' : ''}
    <h2>${escape(day.title)}</h2><p>${workout.reduce((sum, info) => sum + info.count, 0)} serie totali${day.id === 'D' && day.optional ? ' · Intensità moderata' : ''}</p>`;
  byId('items').innerHTML = workout.map(info => renderMovement(state, info)).join('');
  refreshRoutineStatus(state);
}

export function renderCatalog(state) {
  const query = byId('catalog-search').value.trim().toLocaleLowerCase('it');
  const group = byId('catalog-group').value;
  const favorites = byId('catalog-favs').checked;
  const results = [...state.exercises.values()].filter(exercise =>
    (!group || movements[exercise.movement][0] === group) && (!favorites || isFavorite(state, exercise.id))
    && (exercise.name + ' ' + exercise.equipment).toLocaleLowerCase('it').includes(query))
    .sort((a, b) => Number(isFavorite(state, b.id)) - Number(isFavorite(state, a.id)) || compareText(a.name, b.name));
  byId('catalog-list').innerHTML = results.length ? results.map(exercise => {
    const [muscle, move] = movements[exercise.movement];
    const details = [muscle, ...(muscle === move ? [] : [move]), exercise.equipment, modes[exercise.mode].label,
      ...(exercise.id.startsWith('custom-') ? ['Personalizzato'] : [])].filter(Boolean).join(' · ');
    return `<article class="catalog-row"><div><h2>${escape(exercise.name)}</h2><p>${escape(details)}</p></div>
      ${favoriteButton(state, exercise)}</article>`;
  }).join('') : '<p class="empty">Nessun esercizio corrisponde ai filtri.</p>';
}

let chartData = [];
function drawTrend() {
  const canvas = byId('trend-chart');
  if (!canvas || !chartData.length) return;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const css = getComputedStyle(document.documentElement);
  const left = 39, right = width - 18, top = 14, bottom = height - 31;
  const high = Math.max(...chartData.map(point => point.value));
  const low = Math.min(...chartData.map(point => point.value));
  const spread = high - low || Math.max(1, high * .1);
  const max = high + spread * .1;
  const min = Math.max(0, low - spread * .15);
  const x = index => left + (right - left) * index / (chartData.length - 1);
  const y = value => bottom - (bottom - top) * (value - min) / (max - min);
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 3; i++) {
    const value = min + (max - min) * i / 3;
    const position = y(value);
    ctx.strokeStyle = css.getPropertyValue('--line');
    ctx.beginPath(); ctx.moveTo(left, position); ctx.lineTo(right, position); ctx.stroke();
    ctx.fillStyle = css.getPropertyValue('--muted');
    ctx.fillText(integer.format(value), 0, position, left - 5);
  }
  const accent = css.getPropertyValue('--accent');
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  chartData.forEach(({ value }, i) => i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value)));
  ctx.stroke();
  ctx.fillStyle = accent;
  chartData.forEach(({ value }, i) => {
    ctx.beginPath(); ctx.arc(x(i), y(value), 3.4, 0, 2 * Math.PI); ctx.fill();
  });
  ctx.fillStyle = css.getPropertyValue('--muted');
  ctx.textBaseline = 'top';
  ctx.fillText(shortDate.format(chartData[0].at), left, bottom + 7);
  ctx.textAlign = 'right';
  ctx.fillText(shortDate.format(chartData.at(-1).at), right, bottom + 7);
}

export function renderProgress(state) {
  const groupField = byId('progress-group');
  const exerciseField = byId('progress-exercise');
  const modeField = byId('progress-mode');
  const list = new Map(state.exercises);
  for (const { id, data } of state.records.values()) {
    if (!id.startsWith('log:') || !data) continue;
    const exercise = id.split(':')[4];
    if (!list.has(exercise)) list.set(exercise, { id: exercise, name: data.name });
  }
  const group = groupField.value;
  const options = [...list.values()].filter(item => !group || movements[item.movement]?.[0] === group)
    .sort((a, b) => compareText(a.name, b.name));
  if (!options.some(item => item.id === state.progressId)) state.progressId = '';
  exerciseField.innerHTML = option('', 'Scegli un esercizio') + options.map(item =>
    option(item.id, item.name, item.id === state.progressId)).join('');
  const sessions = state.progressId ? history(state.records, state.progressId) : [];
  const allModes = [...new Set(sessions.map(session => session.mode))];
  const mode = allModes.includes(state.progressMode) ? state.progressMode : allModes[0];
  modeField.innerHTML = allModes.map(id => option(id, modes[id].label, id === mode)).join('');
  byId('progress-mode-label').hidden = allModes.length < 2;
  const root = byId('progress-content');
  if (!sessions.length) {
    chartData = [];
    root.innerHTML = '<div class="panel empty">' + (state.progressId ? 'Completa una serie per iniziare lo storico.'
      : 'Seleziona un esercizio per consultare lo storico.') + '</div>';
    return;
  }
  const sameMode = sessions.filter(session => session.mode === mode);
  const selected = sameMode.map(session => ({ ...session, ...metrics(session) }));
  const isBody = mode === 'bodyweight';
  const assisted = mode === 'assisted';
  const unit = isBody ? 'rip.' : modes[mode].unit;
  const measure = session => isBody ? session.reps : session.load;
  const best = (assisted ? Math.min : Math.max)(...selected.map(measure));
  const first = measure(selected.at(-1));
  const last = measure(selected[0]);
  const variation = first === 0 || selected.length < 2 ? null : ((last - first) / first) * (assisted ? -100 : 100);
  const comparableReps = !isBody ? selected.map(session => {
    const sameWeight = session.sets.filter(set => set.weight === last);
    return sameWeight.length ? Math.max(...sameWeight.map(set => set.reps)) : null;
  }).filter(value => value !== null) : [];
  const latestReps = comparableReps[0];
  const priorBest = comparableReps.length > 1 ? Math.max(...comparableReps.slice(1)) : null;
  const formatChange = value => (value > 0 ? '+' : '') + integer.format(value) + '%';
  const stat = (title, value, units = '') =>
    `<section class="panel stat"><h2>${title}</h2><p>${value}${units ? ' <small>' + units + '</small>' : ''}</p></section>`;
  const cards = stat(isBody ? 'Record di ripetizioni' : assisted ? 'Minore assistenza' : 'Carico massimo', integer.format(best), unit)
    + stat('Variazione dalla prima sessione', variation === null ? '—' : formatChange(variation))
    + (!isBody ? stat('Ripetizioni a ' + integer.format(last) + ' ' + unit, String(latestReps),
      priorBest === null ? 'rip.' : '(record precedente ' + priorBest + ')') : '')
    + (selected[0].volume !== null ? stat('Volume ultima sessione', integer.format(selected[0].volume), 'kg') : '')
    + (selected[0].estimate !== null ? stat('1RM stimato ultima sessione', integer.format(selected[0].estimate), unit) : '');
  chartData = selected.slice(0, 20).reverse().map(session => ({ at: session.at, value: measure(session) }));
  root.innerHTML = `<div class="stats">${cards}</div>
    ${chartData.length > 1 ? `<section class="panel trend"><h2>${isBody ? 'Ripetizioni per sessione' : assisted ? 'Assistenza minima per sessione' : 'Carico massimo per sessione'}</h2>
      <canvas id="trend-chart" role="img" aria-label="Grafico delle ultime ${chartData.length} sessioni. I valori sono elencati nello storico."></canvas>
      <p class="annotation">${unit} · Ultime ${chartData.length} sessioni</p></section>` : ''}
    <section class="panel"><h2>Storico</h2>${selected.map(session =>
      `<article class="history-entry"><div><h3>${date.format(session.at)} · ${escape(workoutTitle(session.day, state.routine, session.workout))}</h3>
        <p>${integer.format(measure(session))} ${unit} · ${session.sets.length} serie</p></div>
        <ul>${session.sets.map(set => `<li>${seriesText(set)}</li>`).join('')}</ul></article>`).join('')}</section>`;
  drawTrend();
}
