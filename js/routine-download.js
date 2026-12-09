import { routineMovementLabel } from './excel.js';
import { movements } from './plan.js';
import { resolveMovement } from './routine.js';

const sheetPart = number => '/xl/worksheets/sheet' + number + '.xml';

function editSheet(archive, number) {
  const entry = XLSX.CFB.find(archive, sheetPart(number));
  if (!entry) throw new Error('Il modello Excel è incompleto.');
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(entry.content), 'application/xml');
  const namespace = xml.documentElement.namespaceURI;
  const grid = xml.getElementsByTagNameNS(namespace, 'sheetData')[0];
  if (!grid) throw new Error('Il modello Excel è incompleto.');
  const rows = new Map(Array.from(grid.children, row => [Number(row.getAttribute('r')), row]));
  const cells = new Map(Array.from(grid.getElementsByTagNameNS(namespace, 'c'), cell => [cell.getAttribute('r'), cell]));
  const element = name => xml.createElementNS(namespace, name);

  function write(ref, value, cachedFormula = false) {
    let cell = cells.get(ref);
    if (!cell) {
      const address = XLSX.utils.decode_cell(ref);
      const row = rows.get(address.r + 1);
      if (!row) throw new Error('Il modello Excel è incompleto.');
      cell = element('c');
      cell.setAttribute('r', ref);
      const next = Array.from(row.children).find(old => XLSX.utils.decode_cell(old.getAttribute('r')).c > address.c);
      row.insertBefore(cell, next ?? null);
      cells.set(ref, cell);
    }
    const formula = cachedFormula ? cell.getElementsByTagNameNS(namespace, 'f')[0] : null;
    if (cachedFormula && !formula) throw new Error('Manca una formula nel modello Excel.');
    cell.replaceChildren(...(formula ? [formula] : []));
    if (typeof value === 'number' || formula) {
      if (formula && typeof value === 'string') cell.setAttribute('t', 'str');
      else cell.removeAttribute('t');
      const body = element('v');
      body.textContent = String(value);
      cell.append(body);
    } else {
      cell.setAttribute('t', 'inlineStr');
      const inline = element('is');
      const body = element('t');
      body.textContent = value;
      inline.append(body);
      cell.append(inline);
    }
  }

  return {
    write,
    finish() {
      entry.content = new TextEncoder().encode(new XMLSerializer().serializeToString(xml));
      entry.size = entry.content.length;
    },
  };
}

export function fillRoutineWorkbook(buffer, plan) {
  const archive = XLSX.CFB.read(new Uint8Array(buffer), { type: 'array' });
  const [cover, days, items, catalog] = [1, 2, 3, 4].map(number => editSheet(archive, number));
  cover.write('C5', plan.title);
  let moveRow = 6;
  plan.days.forEach((day, i) => {
    const row = 6 + i;
    const code = 'G' + (i + 1);
    days.write('C' + row, day.title);
    days.write('D' + row, day.optional ? 'Sì' : 'No');
    days.write('F' + row, day.id);
    days.write('E' + row, day.id.length === 1 ? day.id : String.fromCharCode(65 + i), true);
    days.write('G' + row, i + 1, true);
    catalog.write('F' + row, code, true);
    const sequence = new Map();
    day.items.forEach(item => {
      const movement = resolveMovement(item).compatible[0];
      const label = routineMovementLabel(...movements[movement]);
      const n = (sequence.get(movement) ?? 0) + 1;
      sequence.set(movement, n);
      items.write('B' + moveRow, code);
      items.write('C' + moveRow, label);
      items.write('D' + moveRow, item.sets);
      items.write('E' + moveRow, item.id.length <= 30 ? item.id : [code, movement, n].join('-'), true);
      items.write('F' + moveRow, item.id);
      items.write('G' + moveRow, code);
      items.write('H' + moveRow, label);
      moveRow++;
    });
  });
  for (const sheet of [cover, days, items, catalog]) sheet.finish();
  const output = XLSX.CFB.write(archive, { type: 'array', fileType: 'zip', compression: true });
  return Array.isArray(output) ? Uint8Array.from(output) : output;
}

export async function prepareRoutineDownload(plan) {
  const result = await fetch('./modello-scheda.xlsx');
  if (!result.ok) throw new Error('Modello Excel non disponibile.');
  const buffer = await result.arrayBuffer();
  const existing = plan.days.length > 0;
  const name = existing ? 'FlexRep-scheda.xlsx' : 'modello-scheda.xlsx';
  return { buffer: existing ? fillRoutineWorkbook(buffer, plan) : buffer, name };
}
