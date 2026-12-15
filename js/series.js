import { completeRow } from './records.js';

function manual(row, field) {
  return row?.[field + 'Set'] ?? (row?.[field] != null);
}

export function seriesRows(rows, exercise, logs = []) {
  const bodyweight = exercise?.mode === 'bodyweight';
  const first = rows[0];
  let enabled = Boolean(exercise);
  let nextReps = first?.reps ?? null;
  return rows.map((row, i) => {
    const saved = logs[i];
    const weight = bodyweight ? null : manual(row, 'weight') ? row.weight : saved?.weight ?? first?.weight;
    const reps = manual(row, 'reps') ? row.reps : saved?.reps ?? nextReps;
    const repsEnabled = enabled && (bodyweight || weight != null);
    const ready = repsEnabled && reps != null;
    const result = {
      weight: weight ?? null, reps: reps ?? null, weightEnabled: enabled, repsEnabled, ready,
      suggestedWeight: i > 0 && !saved && !manual(row, 'weight') && weight != null,
      suggestedReps: i > 0 && !saved && !manual(row, 'reps') && reps != null,
      done: Boolean(saved), changed: ready && (!saved || saved.weight !== (weight ?? null) || saved.reps !== reps || saved.mode !== exercise.mode),
    };
    enabled = ready;
    nextReps = reps > 1 ? reps - 1 : null;
    return result;
  });
}

export function editSeries(rows, exercise, logs, index, field, value) {
  if (!seriesRows(rows, exercise, logs)[index][field + 'Enabled']) return [];
  const row = rows[index] ?? { weight: null, reps: null };
  const flag = field + 'Set';
  if (row[field] === value && (index === 0 || row[flag])) return [];
  const edits = [[index, { ...row, [field]: value, [flag]: true }]];
  if (index !== 0 || value === null) return edits;

  // Keep the carried-over values until the first series is changed for this field.
  for (let i = 1; i < rows.length; i++) {
    if (!logs[i] && manual(rows[i], field)) edits.push([i, { ...rows[i], [field]: null, [flag]: false }]);
  }
  return edits;
}

export function seriesToSave(rows, exercise, logs, at, workout) {
  return seriesRows(rows, exercise, logs).flatMap((row, i) => {
    if (!row.changed) return [];
    const saved = logs[i];
    const log = completeRow(row, exercise, saved?.at ?? at);
    return [[i, { ...log, workout: saved?.workout ?? workout }]];
  });
}
