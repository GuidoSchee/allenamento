// Slot IDs, order, and default set counts carry over from Allenamento 3.0.
export const movements = {
  'back-vertical': ['Dorso', 'Tirata verticale'],
  'back-horizontal': ['Dorso', 'Tirata orizzontale'],
  'back-isolation': ['Dorso', 'Isolamento'],
  rear: ['Deltoidi posteriori', 'Deltoidi posteriori'],
  'biceps-neutral': ['Bicipiti', 'Curl neutro o a presa inversa'],
  'biceps-supinated': ['Bicipiti', 'Curl supinato'],
  'quads-compound': ['Quadricipiti', 'Multiarticolare'],
  'quads-isolation': ['Quadricipiti', 'Isolamento'],
  hamstrings: ['Femorali', 'Flessione del ginocchio'],
  hip: ['Glutei e femorali', 'Estensione dell’anca'],
  calves: ['Polpacci', 'Estensione di caviglia'],
  'chest-horizontal': ['Petto', 'Spinta orizzontale'],
  'chest-incline': ['Petto', 'Spinta inclinata'],
  'chest-isolation': ['Petto', 'Isolamento'],
  'shoulders-press': ['Spalle', 'Spinta verticale'],
  'shoulders-lateral': ['Spalle', 'Deltoidi laterali'],
  'triceps-pushdown': ['Tricipiti', 'Estensione al fianco'],
  'triceps-overhead': ['Tricipiti', 'Estensione sopra la testa'],
  abs: ['Addominali', 'Flessione del busto o del bacino'],
};

const back = ['back-vertical', 'back-horizontal', 'back-isolation'];
const chest = ['chest-horizontal', 'chest-incline', 'chest-isolation'];
const legs = [
  ['quads-compound', 'Multiarticolare', 'Quadricipiti', ['quads-compound'], 3, 'quads'],
  ['quads-isolation', 'Isolamento', 'Quadricipiti', ['quads-isolation'], 3, 'quads'],
  ['hamstrings', 'Flessione del ginocchio', 'Femorali', ['hamstrings'], 3, 'posterior'],
  ['hip', 'Estensione dell’anca', 'Glutei e femorali', ['hip'], 3, 'posterior'],
  ['calves', 'Polpacci', 'Polpacci', ['calves'], 3, 'calves'],
];

export const days = [
  { id: 'A', title: 'Dorso e bicipiti', short: 'Dorso', subtitle: 'Bicipiti', items: [
    ['back-vertical', 'Tirata verticale', 'Dorso', ['back-vertical'], 3, 'back'],
    ['back-horizontal', 'Tirata orizzontale', 'Dorso', ['back-horizontal'], 3, 'back'],
    ['back-extra', 'Isolamento o altra tirata', 'Dorso', ['back-isolation', ...back.slice(0, 2)], 3, 'back'],
    ['rear', 'Deltoidi posteriori', 'Deltoidi posteriori', ['rear'], 3, 'rear'],
    ['biceps-1', 'Primo movimento', 'Bicipiti', ['biceps-supinated', 'biceps-neutral'], 3, 'biceps'],
    ['biceps-2', 'Secondo movimento', 'Bicipiti', ['biceps-neutral', 'biceps-supinated'], 3, 'biceps'],
  ] },
  { id: 'C', title: 'Gambe e richiamo upper', short: 'Gambe', subtitle: 'Richiamo upper', items: [
    ...legs,
    ['back', 'Richiamo', 'Dorso', back, 3, 'back'],
    ['chest', 'Richiamo', 'Petto', chest, 3, 'chest'],
  ] },
  { id: 'B', title: 'Petto, spalle e tricipiti', short: 'Petto', subtitle: 'Spalle e tricipiti', items: [
    ['chest-horizontal', 'Spinta orizzontale', 'Petto', ['chest-horizontal'], 3, 'chest'],
    ['chest-incline', 'Spinta inclinata', 'Petto', ['chest-incline'], 3, 'chest'],
    ['chest-isolation', 'Isolamento', 'Petto', ['chest-isolation'], 3, 'chest'],
    ['shoulders-press', 'Spinta verticale', 'Spalle', ['shoulders-press'], 3, 'shoulders'],
    ['shoulders-lateral', 'Deltoidi laterali', 'Spalle', ['shoulders-lateral'], 4, 'shoulders'],
    ['triceps-1', 'Primo movimento', 'Tricipiti', ['triceps-pushdown', 'triceps-overhead'], 3, 'triceps'],
    ['triceps-2', 'Secondo movimento', 'Tricipiti', ['triceps-overhead', 'triceps-pushdown'], 3, 'triceps'],
  ] },
  { id: 'D', title: 'Gambe e addominali', short: 'Gambe', subtitle: 'Addominali', optional: true, items: [
    ...legs.map(item => item[0] === 'hip' ? [item[0], item[1], 'Glutei', ...item.slice(3)] : item),
    ['abs', 'Addominali', 'Addominali', ['abs'], 3, 'abs'],
  ] },
].map(day => ({ ...day, items: day.items.map(([id, title, group, compatible, sets, legacy]) =>
  ({ id: day.id + ':' + id, title, group, compatible, sets, legacy: day.id + ':' + legacy })) }));

export const slots = new Map(days.flatMap(day => day.items).map(slot => [slot.id, slot]));
export const modes = {
  total: { label: 'Kg totali', unit: 'kg', factor: 1 },
  dumbbell: { label: 'Kg per manubrio', unit: 'kg/manubrio', factor: 2 },
  bodyweight: { label: 'Corpo libero', unit: '', factor: 0 },
  assisted: { label: 'Kg di assistenza', unit: 'kg assistiti', factor: 0 },
  added: { label: 'Kg aggiunti', unit: 'kg aggiunti', factor: 1 },
};

export const MAX_SETS = 20;
