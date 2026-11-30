/* CSV in and out. Files out are UTF-8 with a byte-order mark (so spreadsheets read Tamil and
   the rupee sign correctly), CRLF line ends, every cell quoted, and any cell that a
   spreadsheet would run as a formula switched off with a leading apostrophe. */

export const BOM = '﻿';

/** One cell, quoted, with spreadsheet formulas switched off (=, +, -, @, tab, CR, |). */
export function csvCell(x: unknown): string {
  let s = String(x ?? '');
  if (/^[=+\-@\t\r|]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function csvFile(head: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return BOM + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export interface ParsedCsv { rows: string[][]; unclosed: boolean; delimiter: string }

function delimiterOf(lines: string[]): string {
  let best = ',';
  let bestN = 0;
  for (const d of [',', ';', '\t', '|']) {
    const n = Math.max(0, ...lines.map((l) => l.split(d).length - 1));
    if (n > bestN) { best = d; bestN = n; }
  }
  return best;
}

/** Parse CSV text as spreadsheets write it. Blank lines are dropped. `unclosed` is true when a quote
    mark was opened and never closed, so the rest of the file ran into one cell. */
export function parseCsv(input: string): ParsedCsv {
  const text = String(input).replace(/^﻿/, '');
  const delimiter = delimiterOf(text.split(/\r?\n/).slice(0, 12));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell.trim() === '') { q = true; cell = ''; }
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return { rows, unclosed: q, delimiter };
}

/** Strip the byte-order mark and split back into cells (for tests and for reading our own files). */
export function readOwnCsv(text: string): string[][] {
  return parseCsv(text).rows;
}
