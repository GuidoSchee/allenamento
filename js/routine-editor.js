import { MAX_SETS, movements } from './plan.js';
import { MAX_DAYS, MAX_MOVEMENTS, newDayId, newMovementId, readRoutine, resolveMovement } from './routine.js';
import { byId, escape, icon } from './views.js';
import { downloadWorkbook, readRoutineWorkbook } from './excel.js';
import { prepareRoutineDownload } from './routine-download.js';

export function setupRoutineEditor({ current, save, saved }) {
  const dialog = byId('routine-editor');
  const form = byId('routine-form');
  const daysField = byId('edit-day-select');
  const titleField = byId('edit-routine-title');
  const dayField = byId('edit-day-title');
  const optionalField = byId('edit-day-optional');
  const addField = byId('edit-movement-select');
  const items = byId('edit-movements');
  const feedback = byId('routine-feedback');
  const fileInput = byId('edit-import-file');
  const download = byId('edit-download');
  const downloadLabel = byId('edit-download-label');
  let draft;
  let previous;
  let active;
  const dayInfo = () => draft.days.find(day => day.id === active);
  const move = (list, i, offset) => {
    const next = i + offset;
    if (i < 0 || next < 0 || next >= list.length) return;
    [list[i], list[next]] = [list[next], list[i]];
  };
  const button = (label, action, graphic, disabled) =>
    `<button type="button" class="icon-btn" data-edit-item="${action}" aria-label="${escape(label)}" title="${escape(label)}"${disabled ? ' disabled' : ''}>${icon(graphic)}</button>`;

  addField.innerHTML = '<option value="">Scegli un movimento</option>' + Object.entries(movements)
    .map(([id, [group, label]]) => `<option value="${id}">${escape(group === label ? group : group + ' · ' + label)}</option>`).join('');

  function render() {
    const day = dayInfo();
    const dayIndex = draft.days.indexOf(day);
    byId('edit-day-fields').hidden = !day;
    dayField.required = Boolean(day);
    daysField.innerHTML = draft.days.map(item =>
      `<option value="${item.id}">${escape(item.title || 'Allenamento senza nome')}</option>`).join('') || '<option>Nessun allenamento</option>';
    if (day) daysField.value = day.id;
    daysField.disabled = !day;
    titleField.value = draft.title;
    byId('edit-day-add').disabled = draft.days.length >= MAX_DAYS;
    byId('edit-day-up').disabled = !day || dayIndex === 0;
    byId('edit-day-down').disabled = !day || dayIndex === draft.days.length - 1;
    byId('edit-day-remove').disabled = draft.days.length < 2;
    if (!day) {
      dayField.value = '';
      optionalField.checked = false;
      items.replaceChildren();
      return;
    }
    dayField.value = day.title;
    optionalField.checked = day.optional;
    addField.disabled = day.items.length >= MAX_MOVEMENTS;
    byId('edit-movement-add').disabled = addField.disabled || !addField.value;
    items.innerHTML = day.items.map((item, index) => {
      const { group, title } = resolveMovement(item);
      return `<div class="edit-movement" data-edit-index="${index}">
        <div><strong>${escape(title)}</strong><small>${escape(group)}</small></div>
        <label>Serie<input type="number" min="1" max="${MAX_SETS}" value="${item.sets}" required data-edit-sets
          aria-label="${escape('Serie per ' + title + ', posizione ' + (index + 1))}"></label>
        <div class="edit-order">
          ${button('Sposta prima ' + title, 'up', 'up', !index)}
          ${button('Sposta dopo ' + title, 'down', 'down', index === day.items.length - 1)}
          ${button('Rimuovi ' + title, 'remove', 'close', false)}
        </div></div>`;
    }).join('') || '<p>Aggiungi almeno un movimento a questo allenamento.</p>';
  }

  byId('routine-edit').addEventListener('click', () => {
    const { raw, fallback } = current();
    previous = raw;
    draft = readRoutine(previous) ?? fallback;
    downloadLabel.textContent = draft.days.length ? 'Scarica la mia scheda Excel' : 'Scarica modello Excel';
    active = draft.days[0]?.id;
    feedback.textContent = '';
    addField.value = '';
    render();
    dialog.showModal();
  });
  titleField.addEventListener('input', () => { draft.title = titleField.value; });
  dayField.addEventListener('input', () => {
    dayInfo().title = dayField.value;
    daysField.selectedOptions[0].textContent = dayField.value || 'Allenamento senza nome';
  });
  optionalField.addEventListener('change', () => { dayInfo().optional = optionalField.checked; });
  daysField.addEventListener('change', () => {
    active = daysField.value;
    addField.value = '';
    render();
  });
  byId('edit-day-add').addEventListener('click', () => {
    if (draft.days.length >= MAX_DAYS) return;
    active = newDayId();
    draft.days.push({ id: active, title: 'Nuovo allenamento', optional: false, items: [] });
    render();
    dayField.focus();
    dayField.select();
  });
  byId('edit-day-remove').addEventListener('click', () => {
    if (draft.days.length < 2) return;
    const index = draft.days.indexOf(dayInfo());
    draft.days.splice(index, 1);
    active = draft.days[Math.min(index, draft.days.length - 1)].id;
    render();
    daysField.focus();
  });
  for (const [id, offset] of [['edit-day-up', -1], ['edit-day-down', 1]]) {
    byId(id).addEventListener('click', () => {
      move(draft.days, draft.days.indexOf(dayInfo()), offset);
      render();
      if (byId(id).disabled) daysField.focus();
    });
  }
  addField.addEventListener('change', () => { byId('edit-movement-add').disabled = !addField.value; });
  byId('edit-movement-add').addEventListener('click', () => {
    const day = dayInfo();
    if (!Object.hasOwn(movements, addField.value) || day.items.length >= MAX_MOVEMENTS) return;
    day.items.push({ id: newMovementId(day.id), movement: addField.value, sets: 3 });
    addField.value = '';
    render();
    if (!addField.disabled) addField.focus();
  });
  items.addEventListener('input', event => {
    const row = event.target.closest('[data-edit-index]');
    if (row && event.target.matches('[data-edit-sets]')) dayInfo().items[Number(row.dataset.editIndex)].sets = Number(event.target.value);
  });
  items.addEventListener('click', event => {
    const target = event.target.closest('[data-edit-item]');
    if (!target) return;
    const list = dayInfo().items;
    const index = Number(target.closest('[data-edit-index]').dataset.editIndex);
    const action = target.dataset.editItem;
    if (action === 'remove') list.splice(index, 1);
    else move(list, index, action === 'up' ? -1 : 1);
    render();
    const next = action === 'up' ? index - 1 : action === 'down' ? index + 1 : Math.min(index, list.length - 1);
    const control = items.querySelector('[data-edit-index="' + next + '"] [data-edit-item="' + action + '"]:not(:disabled)');
    (control ?? addField).focus();
  });
  byId('edit-import').addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });
  download.addEventListener('click', async () => {
    const { raw, fallback } = current();
    const openedDraft = draft;
    download.disabled = true;
    try {
      const { buffer, name } = await prepareRoutineDownload(readRoutine(raw) ?? fallback);
      if (dialog.open && draft === openedDraft) downloadWorkbook(buffer, name);
    } catch (error) {
      if (dialog.open) feedback.textContent = error.message;
    } finally {
      download.disabled = false;
    }
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const before = draft;
    try {
      if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 16 * 1024 * 1024) {
        throw new Error('Scegli un file .xlsx fino a 16 MB.');
      }
      const buffer = await file.arrayBuffer();
      if (!dialog.open || draft !== before || fileInput.files[0] !== file) return;
      draft = readRoutineWorkbook(buffer, before);
      active = draft.days[0].id;
      addField.value = '';
      render();
      feedback.textContent = 'Scheda Excel caricata. Controlla gli allenamenti e premi Salva scheda.';
    } catch (error) {
      if (dialog.open && draft === before) feedback.textContent = error.message;
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!draft.days.length) {
      feedback.textContent = 'Aggiungi un allenamento o importa un file Excel.';
      return;
    }
    draft.title = draft.title.trim();
    for (const day of draft.days) day.title = day.title.trim();
    const invalid = draft.days.find(day => !day.title || !day.items.length
      || day.items.some(item => !Number.isInteger(item.sets) || item.sets < 1 || item.sets > MAX_SETS));
    if (invalid) {
      active = invalid.id;
      render();
      feedback.textContent = 'Ogni allenamento richiede un nome e almeno un movimento con 1–20 serie.';
      return;
    }
    const next = JSON.stringify(draft);
    if (!readRoutine(next)) {
      feedback.textContent = 'Controlla il nome della scheda e i dati degli allenamenti.';
      return;
    }
    const submit = byId('routine-save');
    submit.disabled = true;
    feedback.textContent = '';
    const result = await save(previous, next);
    submit.disabled = false;
    if (!dialog.open) return;
    if (!result) {
      feedback.textContent = 'Scheda da salvare di nuovo. Se l’hai modificata su un altro dispositivo, riapri la finestra.';
      return;
    }
    dialog.close();
    saved();
  });
}
