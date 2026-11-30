// A small CSV reader for the table view

export interface CsvTable {
  rows: string[][];
  // More rows were left unread.
  truncated: boolean;
  delimiter: string;
  /** The widest row (so the table can be drawn square) */
  columns: number;
}

export const MAX_CSV_ROWS = 1000;
const MAX_CSV_COLUMNS = 60;
const DELIMITERS = [',', ';', '\t', '|'];

export function guessDelimiter(text: string): string {
  const sample = text
    .split(/\r?\n/)
    .slice(0, 8)
    .filter((l) => l.trim() !== '');
  let best = ',';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = sample.map((l) => countOutsideQuotes(l, d));
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const steady = counts.filter((c) => c === first).length;
    const score = steady * 100 + first;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

function countOutsideQuotes(line: string, d: string): number {
  let inQuotes = false;
  let n = 0;
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === d && !inQuotes) n += 1;
  }
  return n;
}

export function parseCsv(text: string, maxRows: number = MAX_CSV_ROWS): CsvTable {
  const delimiter = guessDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let truncated = false;
  let widest = 0;
  const pushCell = (): void => {
    if (row.length < MAX_CSV_COLUMNS) row.push(cell);
    cell = '';
  };
  const pushRow = (): boolean => {
    pushCell();
    if (row.length === 1 && row[0] === '') {
      row = [];
      return true;
    }
    widest = Math.max(widest, row.length);
    rows.push(row);
    row = [];
    return rows.length < maxRows;
  };
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushCell();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      if (!pushRow()) {
        truncated = i + 1 < source.length && source.slice(i + 1).trim() !== '';
        return { rows, truncated, delimiter, columns: widest };
      }
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) pushRow();
  return { rows, truncated, delimiter, columns: widest };
}

export function numericColumns(table: CsvTable): boolean[] {
  const out: boolean[] = [];
  for (let c = 0; c < table.columns; c++) {
    const cells = table.rows
      .slice(1, 60)
      .map((r) => (r[c] ?? '').trim())
      .filter((v) => v !== '');
    out.push(cells.length > 0 && cells.every((v) => /^[-+]?[\d.,]+%?$|^[$€£]\s?[\d.,]+$/.test(v)));
  }
  return out;
}
