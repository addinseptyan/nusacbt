import { validDataId } from './class-validation.mjs';

// Periode adalah konteks internal untuk memeriksa pratinjau usang, bukan
// pilihan pada halaman. Halaman selalu mengisi periode login aktif dari server.
const FIELDS = ['periode', 'kelas', 'siswa', 'urut', 'kelompok', 'halaman'];
const SINGLE_FIELDS = ['periode', 'siswa', 'urut', 'kelompok', 'halaman'];
const MAX_CLASS_FILTERS = 100;
export const CARD_SORTS = ['nama_az', 'nama_za', 'kelas_az', 'kelas_za'];
export const CARD_GROUPS = ['individu', 'kelas'];

/** @param {URLSearchParams} params
 * @returns {{ok:true, filters:import('./participant-card-filter.mjs').CardFilters, page:number}|{ok:false,error:string}} */
export function parseCardFilters(params) {
  if (!(params instanceof URLSearchParams)) return { ok: false, error: 'Filter kartu tidak valid.' };
  for (const name of params.keys()) if (!FIELDS.includes(name)) return { ok: false, error: `Filter ${name} tidak tersedia pada kartu.` };
  for (const name of SINGLE_FIELDS) if (params.getAll(name).length > 1) return { ok: false, error: `Filter ${name} dikirim lebih dari sekali.` };
  const get = (name) => params.get(name) ?? '';
  const periodId = get('periode') ? validDataId(get('periode')) : null;
  if (get('periode') && !periodId) return { ok: false, error: 'Periode atau kelas tidak valid.' };

  const rawClasses = params.getAll('kelas');
  if (rawClasses.length > MAX_CLASS_FILTERS) return { ok: false, error: `Maksimal ${MAX_CLASS_FILTERS} kelas dapat difilter sekaligus.` };
  const classIds = [];
  const seenClasses = new Set();
  for (const raw of rawClasses) {
    if (!raw) {
      if (rawClasses.length > 1) return { ok: false, error: 'Periode atau kelas tidak valid.' };
      continue;
    }
    const id = validDataId(raw);
    if (!id) return { ok: false, error: 'Periode atau kelas tidak valid.' };
    if (!seenClasses.has(id)) {
      seenClasses.add(id);
      classIds.push(id);
    }
  }

  const student = get('siswa').trim() || null;
  if (student && (!student.isWellFormed() || Array.from(student).length > 100 || /[\u0000-\u001f\u007f-\u009f]/.test(student))) {
    return { ok: false, error: 'Pencarian terlalu panjang atau mengandung karakter kontrol.' };
  }
  const sort = get('urut') || 'nama_az';
  if (!CARD_SORTS.includes(sort)) return { ok: false, error: 'Urutan daftar peserta tidak valid.' };
  const groupBy = get('kelompok') || 'individu';
  if (!CARD_GROUPS.includes(groupBy)) return { ok: false, error: 'Pengelompokan daftar peserta tidak valid.' };

  const rawPage = get('halaman');
  if (rawPage && !/^[1-9]\d{0,5}$/.test(rawPage)) return { ok: false, error: 'Nomor halaman tidak valid.' };
  return {
    ok: true,
    filters: {
      periodId,
      classIds,
      student,
      sort: /** @type {import('./participant-card-filter.mjs').CardSort} */ (sort),
      groupBy: /** @type {import('./participant-card-filter.mjs').CardGroupBy} */ (groupBy),
    },
    page: rawPage ? Number(rawPage) : 1,
  };
}

/** @param {import('./participant-card-filter.mjs').CardFilters} filters @param {number} [page] @param {boolean} [includePeriod] */
export function cardSearchParams(filters, page = 1, includePeriod = false) {
  const params = new URLSearchParams();
  if (includePeriod && filters.periodId) params.set('periode', filters.periodId);
  for (const classId of filters.classIds) params.append('kelas', classId);
  if (filters.student) params.set('siswa', filters.student);
  if (filters.sort && filters.sort !== 'nama_az') params.set('urut', filters.sort);
  if (filters.groupBy && filters.groupBy !== 'individu') params.set('kelompok', filters.groupBy);
  if (page > 1) params.set('halaman', String(page));
  return params;
}

/**
 * @param {{ studentName: string, classLabel: string, nisn: string }} a
 * @param {{ studentName: string, classLabel: string, nisn: string }} b
 * @param {import('./participant-card-filter.mjs').CardSort} [sort]
 * @param {import('./participant-card-filter.mjs').CardGroupBy} [groupBy]
 */
export function compareCardEntries(a, b, sort = 'nama_az', groupBy = 'individu') {
  const cmpText = (x, y) => x.localeCompare(y, 'id', { sensitivity: 'base' }) || x.localeCompare(y);
  if (groupBy === 'kelas') {
    const classDir = sort === 'kelas_za' ? -1 : 1;
    const byClass = cmpText(a.classLabel, b.classLabel) * classDir;
    if (byClass !== 0) return byClass;
    const nameDir = sort === 'nama_za' ? -1 : 1;
    return (cmpText(a.studentName, b.studentName) * nameDir) || a.nisn.localeCompare(b.nisn);
  }
  if (sort === 'kelas_az' || sort === 'kelas_za') {
    const classDir = sort === 'kelas_za' ? -1 : 1;
    const byClass = cmpText(a.classLabel, b.classLabel) * classDir;
    if (byClass !== 0) return byClass;
    return cmpText(a.studentName, b.studentName) || a.nisn.localeCompare(b.nisn);
  }
  const nameDir = sort === 'nama_za' ? -1 : 1;
  return (cmpText(a.studentName, b.studentName) * nameDir) || a.nisn.localeCompare(b.nisn);
}
