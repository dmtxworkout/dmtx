type Cell = string | number | null;

// A cell that starts like a formula is one for Excel: a member's name must stay text.
const cell = (v: Cell) => {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const text = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** Saves the rows as a CSV file (with the mark Excel needs to read the accents). */
export function downloadCsv(name: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob(['\ufeff', rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
