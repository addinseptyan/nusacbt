import test from 'node:test';
import assert from 'node:assert/strict';
import { cardSearchParams, compareCardEntries, parseCardFilters } from '../../src/lib/participant-card-filter.mjs';
import { cardRequestIsSameOrigin } from '../../src/lib/participant-card-origin.mjs';

function parse(query) { return parseCardFilters(new URLSearchParams(query)); }

test('filter kartu mendukung multi kelas, urutan, dan pengelompokan; periode internal tidak muncul pada tautan halaman', () => {
  const empty = parse('');
  assert.equal(empty.ok, true);
  assert.equal(empty.filters.periodId, null);
  assert.deepEqual(empty.filters.classIds, []);
  assert.equal(empty.filters.sort, 'nama_az');
  assert.equal(empty.filters.groupBy, 'individu');
  assert.equal(empty.page, 1);

  const result = parse('periode=12&kelas=34&siswa=%20Roni%20&halaman=2');
  assert.equal(result.ok, true);
  assert.deepEqual(result.filters.classIds, ['34']);
  assert.equal(result.filters.student, 'Roni');
  assert.equal(result.page, 2);
  assert.equal(cardSearchParams(result.filters, result.page).has('periode'), false);
  assert.deepEqual(parseCardFilters(cardSearchParams(result.filters, result.page, true)), result);
  assert.equal(parse('kelas=34&siswa=Roni').ok, true);

  const multi = parse('kelas=10&kelas=25&kelas=10&urut=kelas_za&kelompok=kelas');
  assert.equal(multi.ok, true);
  assert.deepEqual(multi.filters.classIds, ['10', '25']);
  assert.equal(multi.filters.sort, 'kelas_za');
  assert.equal(multi.filters.groupBy, 'kelas');
  assert.equal(cardSearchParams(multi.filters).toString(), 'kelas=10&kelas=25&urut=kelas_za&kelompok=kelas');
  assert.deepEqual(parseCardFilters(cardSearchParams(multi.filters, 1, false)), multi);
});

test('duplikasi non-kelas, ID, batas kelas, filter tes/kategori lama, kontrol dan halaman salah ditolak', () => {
  const overLimit = Array.from({ length: 101 }, (_, i) => `kelas=${i + 1}`).join('&');
  for (const query of [
    'periode=1&periode=2', 'siswa=a&siswa=b', 'urut=nama_az&urut=nama_za', 'kelompok=individu&kelompok=kelas',
    'periode=0', 'periode=01', 'periode=9223372036854775808',
    'kelas=-1', 'kelas=10&kelas=-1', 'kelas=10&kelas=', overLimit,
    'urut=acak', 'kelompok=semua', 'tes=1', 'kategori=regular',
    'halaman=0', 'halaman=1000000', 'siswa=%00', `siswa=${'x'.repeat(101)}`,
  ]) assert.equal(parse(query).ok, false, query);
  assert.equal(parse('periode=9223372036854775807&halaman=999999').ok, true);
});

test('compareCardEntries mengurutkan per abjad dan pengelompokan kelas secara konsisten', () => {
  const sample = [
    { studentName: 'Budi', classLabel: 'X TKR', nisn: '0002' },
    { studentName: 'Ani', classLabel: 'X TKR', nisn: '0003' },
    { studentName: 'Citra', classLabel: 'X AK', nisn: '0001' },
  ];
  assert.deepEqual([...sample].sort((a, b) => compareCardEntries(a, b, 'nama_az', 'individu')).map((x) => x.studentName), ['Ani', 'Budi', 'Citra']);
  assert.deepEqual([...sample].sort((a, b) => compareCardEntries(a, b, 'nama_za', 'individu')).map((x) => x.studentName), ['Citra', 'Budi', 'Ani']);
  assert.deepEqual([...sample].sort((a, b) => compareCardEntries(a, b, 'nama_az', 'kelas')).map((x) => `${x.classLabel}:${x.studentName}`), ['X AK:Citra', 'X TKR:Ani', 'X TKR:Budi']);
  assert.deepEqual([...sample].sort((a, b) => compareCardEntries(a, b, 'nama_za', 'kelas')).map((x) => `${x.classLabel}:${x.studentName}`), ['X AK:Citra', 'X TKR:Budi', 'X TKR:Ani']);
  assert.deepEqual([...sample].sort((a, b) => compareCardEntries(a, b, 'kelas_za', 'individu')).map((x) => `${x.classLabel}:${x.studentName}`), ['X TKR:Ani', 'X TKR:Budi', 'X AK:Citra']);
});

test('endpoint hanya menerima JSON dan header khusus dari origin yang sama', () => {
  const base = { host: 'school.example:3000', origin: 'http://school.example:3000', 'content-type': 'application/json', 'x-nusacbt-cards': '1' };
  const check = (changes = {}) => cardRequestIsSameOrigin(new Headers({ ...base, ...changes }));
  assert.equal(check(), true);
  assert.equal(check({ 'content-type': 'application/json; charset=utf-8', 'sec-fetch-site': 'same-origin' }), true);
  for (const changes of [
    { origin: 'http://evil.example:3000' }, { origin: 'null' }, { origin: '' }, { origin: 'http://school.example:3000/path' },
    { host: 'school.example:3000,evil.example' }, { 'content-type': 'text/plain' }, { 'x-nusacbt-cards': '0' },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' },
    { 'x-forwarded-host': 'evil.example' }, { 'x-forwarded-proto': 'https' },
  ]) assert.equal(check(changes), false, JSON.stringify(changes));
  assert.equal(cardRequestIsSameOrigin(new Headers({ ...base, host: 'internal:3100', origin: 'https://school.example',
    'x-forwarded-host': 'school.example', 'x-forwarded-proto': 'https' })), true);
  assert.equal(cardRequestIsSameOrigin(new Headers({ ...base, host: 'internal:3100', origin: 'https://school.example',
    'x-forwarded-host': 'school.example,evil.example', 'x-forwarded-proto': 'https' })), false);
});
