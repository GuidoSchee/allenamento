import { days, MAX_SETS, movements, slots } from './plan.js';

export const MAX_DAYS = 10;
export const MAX_MOVEMENTS = 18;
export const routineKey = 'routine';
const defaultTitle = 'La tua routine';
const starter = {
  title: defaultTitle,
  days: days.map(day => ({
    id: day.id, title: day.title, optional: Boolean(day.optional),
    items: day.items.map(({ id, sets }) => ({ id, sets })),
  })),
};
const defaultDays = new Map(days.map(day => [day.id, day]));
const validTitle = value => typeof value === 'string' && value.trim().length > 0
  && value.length <= 60 && !/[\u0000-\u001f]/.test(value);
const hasFields = (value, names) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));

export const validDayId = id => typeof id === 'string' && (defaultDays.has(id) || /^giorno-[a-f0-9]{32}$/.test(id));
export const validSlotId = (day, slot) => validDayId(day) && typeof slot === 'string'
  && (slots.has(day + ':' + slot) || /^mov-[a-f0-9]{32}$/.test(slot));
export const newDayId = () => 'giorno-' + crypto.randomUUID().replaceAll('-', '');
export const newMovementId = day => day + ':mov-' + crypto.randomUUID().replaceAll('-', '');
export const starterRoutine = () => structuredClone(starter);
export const emptyRoutine = () => ({ title: defaultTitle, days: [] });

export function usesStarterSlot(id) {
  const [kind, ...parts] = id.split(':');
  if (!['legacy', 'log', 'row', 'select', 'count'].includes(kind)) return false;
  const [day, slot] = ['log', 'legacy'].includes(kind) ? parts.slice(1) : parts;
  return slots.has(day + ':' + slot);
}

function validRoutine(value) {
  if (!hasFields(value, ['title', 'days']) || !validTitle(value.title)
      || !Array.isArray(value.days) || !value.days.length || value.days.length > MAX_DAYS) return false;
  const dayIds = new Set();
  for (const day of value.days) {
    if (!hasFields(day, ['id', 'title', 'optional', 'items']) || !validDayId(day.id) || !validTitle(day.title)
        || dayIds.has(day.id) || typeof day.optional !== 'boolean'
        || !Array.isArray(day.items) || !day.items.length || day.items.length > MAX_MOVEMENTS) return false;
    dayIds.add(day.id);
    const itemIds = new Set();
    for (const item of day.items) {
      if (typeof item?.id !== 'string' || itemIds.has(item.id)
          || !Number.isInteger(item.sets) || item.sets < 1 || item.sets > MAX_SETS) return false;
      const [parent, slot, extra] = item.id.split(':');
      if (extra !== undefined || parent !== day.id || !validSlotId(parent, slot)) return false;
      if (slots.has(item.id)) {
        if (!hasFields(item, ['id', 'sets'])) return false;
      } else if (!hasFields(item, ['id', 'sets', 'movement']) || typeof item.movement !== 'string'
          || !Object.hasOwn(movements, item.movement)) return false;
      itemIds.add(item.id);
    }
  }
  return true;
}

export function readRoutine(raw) {
  if (typeof raw !== 'string' || raw.length > 26000) return null;
  try {
    const value = JSON.parse(raw);
    return validRoutine(value) ? value : null;
  } catch {
    return null;
  }
}

export function resolveMovement(item) {
  const original = slots.get(item.id);
  if (original) return { ...original, sets: item.sets };
  const [group, title] = movements[item.movement];
  return { ...item, title, group, compatible: [item.movement] };
}

export function resolveRoutine(raw, fallback = emptyRoutine()) {
  const { title, days: list } = readRoutine(raw) ?? fallback;
  return {
    title,
    days: list.map(day => {
      const title = day.title.trim();
      const [, short = title, rest] = /^(.+?)(?:\s*,\s*|\s+e\s+)(\S.*)$/i.exec(title) ?? [];
      const subtitle = rest ? rest[0].toLocaleUpperCase('it') + rest.slice(1) : day.optional ? 'Facoltativo' : '';
      return { ...day, short, subtitle, items: day.items.map(resolveMovement) };
    }),
  };
}

export function workoutTitle(id, routine, snapshot) {
  return snapshot ?? routine?.days.find(day => day.id === id)?.title
    ?? defaultDays.get(id)?.title ?? 'Allenamento personalizzato';
}
