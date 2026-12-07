const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_LENGTH = 100;

/**
 * Membersihkan nama file yang dimasukkan admin. Hasilnya tanpa ekstensi.
 * Karakter yang tidak aman untuk nama file diganti, ekstensi .xlsx ganda dibuang,
 * dan nama kosong atau tidak valid memakai fallback.
 */
export function sanitizeExportName(raw, fallback) {
  let name = typeof raw === 'string' ? raw : '';
  name = name.normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\.xlsx)+$/i, '')
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
  if ([...name].length > MAX_LENGTH) name = [...name].slice(0, MAX_LENGTH).join('').trim();
  if (!name || RESERVED.test(name)) name = fallback;
  return name;
}

export function xlsxFileName(name) {
  return `${name}.xlsx`;
}

/** Header Content-Disposition dengan nama ASCII dan nama UTF-8 lengkap (RFC 6266 / 5987). */
export function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
