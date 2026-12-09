import { MAX_SETS, modes, movements, slots } from './plan.js';
import { readRoutine, routineKey, validDayId, validSlotId } from './routine.js';

export const initialCycle = 'prima';
export const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isId = value => typeof value === 'string' && idPattern.test(value);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const uuidValid = value => typeof value === 'string' && uuid.test(value);
const cycleId = value => value === initialCycle || uuidValid(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (value, names) => object(value) && Object.keys(value).length === names.length
  && names.every(name => Object.hasOwn(value, name));
const weightValid = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 2000;
const repsValid = value => Number.isInteger(value) && value > 0 && value <= 999;
const slotKey = (day, slot) => day + ':' + slot;
const timestamp = value => Number.isSafeInteger(value) && value > 0 && value <= 8640000000000000;
const isMode = value => typeof value === 'string' && Object.hasOwn(modes, value);

export const keys = {
  week: 'week',
  day: day => 'day:' + day,
  selected: slot => 'select:' + slot,
  row: (slot, exercise, index) => ['row', slot, exercise, index].join(':'),
  count: (slot, exercise) => ['count', slot, exercise].join(':'),
  log: (cycle, slot, exercise, index) => ['log', cycle, slot, exercise, index].join(':'),
  favorite: id => 'fav:' + id,
  custom: id => 'custom:' + id,
  legacy: (cycle, slot) => ['legacy', cycle, slot].join(':'),
};

export function validExercise(exercise) {
  return fields(exercise, ['id', 'name', 'movement', 'mode', 'equipment']) && isId(exercise.id) && typeof exercise.name === 'string'
    && exercise.name.trim().length > 0 && exercise.name.length <= 100
    && typeof exercise.movement === 'string' && Object.hasOwn(movements, exercise.movement) && isMode(exercise.mode)
    && typeof exercise.equipment === 'string' && exercise.equipment.length <= 64;
}

export function validRecord(record) {
  if (!object(record) || typeof record.id !== 'string' || record.id.length > 200
      || !timestamp(record.clock) || !uuidValid(record.writer)) return false;
  const { id, data } = record;
  const [kind, ...parts] = id.split(':');
  if (id === routineKey) return Boolean(readRoutine(data));
  if (kind === 'week') return !parts.length && cycleId(data);
  if (kind === 'day') return parts.length === 1 && validDayId(parts[0])
    && fields(data, ['week', 'cycle']) && cycleId(data.week) && cycleId(data.cycle);
  if (kind === 'fav') return parts.length === 1 && idPattern.test(parts[0]) && typeof data === 'boolean';
  if (kind === 'custom') return parts.length === 1 && /^custom-/.test(parts[0])
    && validExercise(data) && data.id === parts[0];
  const [cycle, day, slot, exercise, index] = kind === 'log' || kind === 'legacy' ? parts : [null, ...parts];
  if (!validSlotId(day, slot)) return false;
  if (kind === 'select') return parts.length === 2 && isId(data);
  if (kind === 'legacy') return parts.length === 3 && slots.has(slotKey(day, slot)) && cycleId(cycle) && data === true;
  if (!isId(exercise)) return false;
  if (kind === 'count') return parts.length === 3 && Number.isInteger(data) && data >= 1 && data <= MAX_SETS;
  if (!/^\d+$/.test(index) || Number(index) >= MAX_SETS || String(Number(index)) !== index) return false;
  if (kind === 'row') return parts.length === 4 && object(data)
    && Object.keys(data).every(key => ['weight', 'reps', 'weightSet', 'repsSet'].includes(key))
    && ['weightSet', 'repsSet'].every(key => !Object.hasOwn(data, key) || typeof data[key] === 'boolean')
    && (data.weight === null || weightValid(data.weight)) && (data.reps === null || repsValid(data.reps));
  if (kind !== 'log' || parts.length !== 5 || !cycleId(cycle)) return false;
  return data === null || (object(data)
    && Object.keys(data).every(key => ['at', 'mode', 'name', 'reps', 'weight', 'workout'].includes(key))
    && (!Object.hasOwn(data, 'workout') || (typeof data.workout === 'string' && data.workout.trim().length > 0 && data.workout.length <= 60))
    && timestamp(data.at) && isMode(data.mode)
    && typeof data.name === 'string' && data.name.trim().length > 0 && data.name.length <= 100
    && repsValid(data.reps) && (data.mode === 'bodyweight' ? data.weight === null : weightValid(data.weight)));
}

export function isNewer(incoming, current) {
  return !current || incoming.clock > current.clock
    || (incoming.clock === current.clock && incoming.writer > current.writer);
}

export function getCycle(records, day) {
  const week = records.get(keys.week)?.data ?? initialCycle;
  const reset = records.get(keys.day(day))?.data;
  return reset?.week === week ? reset.cycle : week;
}

export function completeRow(row, exercise, at) {
  const weight = exercise.mode === 'bodyweight' ? null : row?.weight;
  if (!repsValid(row?.reps) || (exercise.mode !== 'bodyweight' && !weightValid(weight))) return null;
  return { weight, reps: row.reps, at, mode: exercise.mode, name: exercise.name };
}

export function history(records, exerciseId, excluded) {
  const sessions = new Map();
  for (const { id, data } of records.values()) {
    if (!data || !id.startsWith('log:')) continue;
    const [, cycle, day, slot, exercise, index] = id.split(':');
    if (exercise !== exerciseId || (cycle + ':' + day + ':' + slot) === excluded) continue;
    // A resumed workout can span calendar days. Group it by workout, not by date.
    const sessionId = [cycle, day, slot, data.mode].join(':');
    if (!sessions.has(sessionId)) sessions.set(sessionId, { at: data.at, day, sets: [], mode: data.mode, workout: data.workout });
    const session = sessions.get(sessionId);
    if (data.workout && (!session.workout || data.at >= session.at)) session.workout = data.workout;
    session.at = Math.max(session.at, data.at);
    session.sets.push({ ...data, index: Number(index) });
  }
  for (const session of sessions.values()) session.sets.sort((a, b) => a.index - b.index);
  return [...sessions.values()].sort((a, b) => b.at - a.at);
}

export function metrics(session) {
  const { mode, sets } = session;
  const modeInfo = modes[mode];
  const reps = sets.reduce((sum, set) => sum + set.reps, 0);
  const weights = sets.map(set => set.weight);
  const load = mode === 'bodyweight' ? null : (mode === 'assisted' ? Math.min(...weights) : Math.max(...weights));
  const volume = modeInfo.factor ? sets.reduce((sum, set) => sum + set.reps * set.weight * modeInfo.factor, 0) : null;
  const estimates = mode === 'total' || mode === 'dumbbell'
    ? sets.filter(set => set.reps <= 10 && set.weight > 0)
      .map(set => set.weight * (set.reps === 1 ? 1 : 1 + set.reps / 30)) : [];
  return { load, reps, volume, estimate: estimates.length ? Math.max(...estimates) : null };
}
