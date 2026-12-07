function formatNumber(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** Teks yang tampil di Excel untuk satu sel; dipakai untuk pratinjau di layar. */
export function previewCellText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? formatNumber(value) : '';
  if (typeof value === 'object' && 'score' in value && Number.isFinite(value.score)) return formatNumber(value.score);
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') return value.text;
  return '';
}

/** Ringkasan tiap sheet: judul kolom, beberapa baris pertama sebagai teks, dan jumlah baris total. */
export function previewSheets(sheets, limit = 10) {
  return sheets.map((sheet) => ({
    name: sheet.name,
    columns: sheet.columns.map((column) => column.title),
    rows: sheet.rows.slice(0, limit).map((row) => row.map(previewCellText)),
    totalRows: sheet.rows.length,
  }));
}
