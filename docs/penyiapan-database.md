# Penyiapan PostgreSQL dan login admin

Panduan ini untuk lingkungan pengembangan Windows. Jangan gunakan versi ini untuk ujian sungguhan atau data siswa asli.

## 1. Buat database khusus

Pastikan layanan PostgreSQL berjalan di komputer yang juga menjalankan NusaCBT. Buka PowerShell, lalu jalankan:

```powershell
psql -h 127.0.0.1 -U postgres
```

Masukkan kata sandi PostgreSQL saat diminta; jangan kirim ke chat atau masukkan ke Git. Di prompt `psql`, jalankan satu per satu:

```sql
CREATE USER nusacbt_app;
\password nusacbt_app
CREATE DATABASE nusacbt OWNER nusacbt_app ENCODING 'UTF8' TEMPLATE template0;
\q
```

Perintah `\password` meminta kata sandi untuk user database secara tersembunyi. Ini **bukan** kata sandi login admin aplikasi. Jika user atau database tersebut sudah ada, jangan menimpa atau menghapusnya; gunakan nama database/user khusus lain dan sesuaikan pengaturan di bawah.

**Database harus memakai UTF8.** Sebelum migrasi, periksa target yang sesungguhnya, misalnya `psql -h 127.0.0.1 -U nusacbt_app -d nusacbt -c "SHOW server_encoding;"`. Hasilnya harus `UTF8`. Migrator menolak `SQL_ASCII` atau encoding lain sebelum membuat tabel riwayat atau menjalankan migrasi, karena teks Arab, emoji, dan simbol dapat diproses keliru. Jika hasilnya bukan `UTF8`, berhenti dan minta panduan pemindahan data yang aman; jangan mengubah encoding di tempat atau membuat ulang database berisi data. Untuk data yang sudah ada, backup beserta pengujian pemulihan tetap diperlukan.

## 2. Siapkan konfigurasi lokal

Di PowerShell pada folder clone NusaCBT, bila `.env.local` belum ada:

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

Atur `PGDATABASE` dan `PGUSER` sesuai database/user yang dibuat, dan isi `PGPASSWORD` dengan kata sandi user database. `PGHOST=127.0.0.1` hanya benar jika PostgreSQL berada di komputer yang sama dengan aplikasi. `PGPORT` biasanya `5432` tetapi sesuaikan bila instalasi berbeda.

Bungkus nilai yang mengandung karakter khusus dengan tanda kutip; di file env Next.js, tulis tanda dolar sebagai `\$` agar tidak dianggap variabel. Jangan bagikan file `.env.local` atau commit ke Git. Berkas contoh tidak berisi kata sandi. Setelah mengubahnya, restart server aplikasi.

## 3. Migrasi dan akun admin

```powershell
npm ci
npm run db:migrate
npm run admin:create -- adminsekolah
npm run dev
```

Anda boleh mengganti `adminsekolah` dengan username pilihan: 3–64 karakter huruf/angka, titik, garis bawah, atau tanda hubung. Username disimpan dalam huruf kecil. Saat diminta, ketik kata sandi **admin aplikasi** dan konfirmasinya; input disamarkan. Panjang 12–128 karakter. Jangan tulis kata sandi sebagai argumen perintah atau kirim ke chat.

Sebelum migrasi pada database yang sudah berisi data, pastikan target benar, backup dapat dipulihkan, serta file kunci sandi/token yang cocok tersedia. `npm run db:migrate` menerapkan **semua migrasi tertunda** secara berurutan hingga versi repository saat ini (`030`); setiap file berjalan dalam transaksi terpisah, dan migrasi yang sudah tercatat dengan checksum sama dilewati. Saat memperbarui instalasi, pertahankan `.env.local` dan akun admin; jalankan `npm ci` bila dependensi berubah lalu `npm run db:migrate`. **Jangan membuat ulang database/admin atau menjalankan kode lama pada skema yang telah diperbarui.**

Migrasi siswa `004_students.sql` menambahkan tabel siswa dan riwayat penempatan; impor Excel memakai tabel tersebut tanpa migrasi baru. Migrasi `005_participant_identities.sql` menambahkan identitas; `006_participant_passwords.sql` menambahkan penyimpanan sandi dan audit tanpa membuat sandi secara otomatis. Migrasi `007_question_topics.sql` menambahkan kategori, `008_question_bank.sql` menambahkan soal dan gambar, `009_question_rich_content.sql` menambahkan enam kolom berformat opsional, dan `010_question_import_batches.sql` mencatat operasi impor Word. Migrasi `011`–`013` menambahkan rancangan tes dan token admin; `014_participant_login.sql` menambahkan sesi dan pembatas login tanpa membuat akun atau mengganti sandi/kunci.

Perubahan migrasi yang perlu diperhatikan saat memperbarui database:

- `015_participant_password_and_active_period.sql` memperluas batas ciphertext dan menambahkan pengaturan periode login yang awalnya kosong saat migrasi 015 pertama kali diterapkan. Admin harus memilih periode login; perubahan periode mengakhiri sesi peserta. Data, sandi, dan kunci tidak di-reset. `016_participant_login_unlock.sql` memperluas nilai peristiwa audit tanpa mengubah periode, sesi, sandi, kunci, atau pembatas login.
- `017_exam_sessions_and_schedules.sql` menambahkan kelompok dan jadwal pelaksanaan; jadwal rancangan lama tidak tampil untuk peserta sampai pelaksanaan diatur dan dirilis. `018_exam_attempts.sql` menambahkan snapshot soal, pengerjaan, jawaban, serta pembatas token tanpa membuat pengerjaan atau nilai otomatis. `019_exam_work_controls.sql` menambahkan tanda ragu (awal tidak dicentang) dan pengumpulan manual global (awal 5 menit terakhir). `020_exam_score_visibility.sql` menambahkan visibilitas per tes (awal tersembunyi).
- **`021_exam_score_category_visibility.sql` mengganti visibilitas aktif menjadi global per kategori dan membuka ketiga kategori secara default, termasuk nilai lama yang sebelumnya tersembunyi.** Jika nilai tidak boleh langsung terbuka, batasi akses peserta selama pemeliharaan sampai admin mengatur ulang visibilitas. Kebijakan 020 tetap sebagai arsip, bukan kebijakan aplikasi baru.
- `022_exam_retake_permissions.sql` mengubah batas dari satu pengerjaan sepanjang waktu menjadi satu pengerjaan aktif, serta menambah izin dan pagar tindakan; pengerjaan, jawaban, snapshot, dan nilai lama dipertahankan. `023_exam_final_grades.sql` menambahkan penilaian akhir per tes/peserta (metode awal tertinggi), status penetapan dan jejak tindakan; nilai lama tidak otomatis ditetapkan.
- **`024_academic_years.sql` menambahkan tahun ajaran dan roster tahunan. Periode lama tidak otomatis dipetakan; migrasi mengosongkan periode login dan mengakhiri seluruh sesi peserta, tetapi tidak menghapus akun, sandi, penempatan, jadwal, pengerjaan, atau nilai.** Setelah upgrade, buat/aktifkan tahun ajaran, petakan periode lama secara eksplisit, lalu aktifkan periode login kembali.
- `025_app_settings.sql` menambahkan identitas aplikasi/sekolah dan pengaturan tampilan. `026_admin_users_rbac.sql` menambahkan profil/status admin, peran, 21 izin, dan audit; akun admin yang sudah ada dijaga aktif dan dinaikkan menjadi superadmin. Pengelolaan admin/peran dilakukan di **Pengaturan → Pengaturan User**.
- `027_database_backup_audit.sql` menambahkan catatan audit backup/pemulihan. `028_platform_revisions.sql` menambahkan mode aplikasi, tag topik, dan status aktif multi-periode. `029_revisi_platform_030.sql` menambahkan zona waktu default dan tag rancangan tes serta menghapus kolom lama untuk rentang timeline/kop surat; bila database lama menyimpan kop surat pada kolom tersebut, pastikan backup yang dapat dipulihkan sebelum migrasi. `030_global_token_auto_rotate.sql` menambahkan pengaturan rotasi token global otomatis yang awalnya nonaktif dengan durasi 15 menit.

Migrasi 021 dan 024 memerlukan perhatian operasional khusus. Hentikan semua proses aplikasi lama sebelum pembaruan, jangan jalankan versi lama setelah migrasi, dan lakukan rollback hanya dengan backup serta versi aplikasi yang cocok; pemulihan backup menghilangkan perubahan setelah waktu backup. File kunci sandi dan token harus tetap cocok dan dicadangkan terpisah. Rincian cara mengelola kunci, HTTPS, backup, dan keterbatasan kesiapan tersedia di [panduan keamanan dan kesiapan operasional](keamanan-operasional.md).

Buka `http://localhost:3000` pada komputer tersebut dan masuk sebagai admin. Jika PostgreSQL tidak dapat diakses, periksa layanan, port, user, kata sandi, dan nama database secara lokal. Jangan menyalin kredensial ke laporan error.

## 4. Keamanan jaringan

- `npm run dev` dan HTTP digunakan hanya untuk uji lokal terisolasi tanpa data asli. HTTP menampilkan password dan cookie kepada pihak yang dapat menyadap jaringan.
- Pada production cookie menggunakan `Secure` secara default. Siapkan HTTPS dengan sertifikat yang dipercaya setiap perangkat; proxy dan sertifikat tersebut belum disediakan proyek ini. HTTPS tidak memerlukan internet jika infrastruktur sertifikat dan jaringan lokal sudah tersedia. Proxy tepercaya harus menimpa header `Host`/`X-Forwarded-*` yang masuk dari klien agar tidak dapat dipalsukan.
- `NUSACBT_COOKIE_SECURE=false` mengizinkan pengujian HTTP, tetapi menurunkan keamanan. Jangan gunakan untuk operasional dengan data asli.
- Server PostgreSQL sebaiknya hanya menerima koneksi dari komputer aplikasi, bukan dibuka langsung untuk perangkat siswa. Simpan dan backup file rahasia secara terpisah dari repository.
- Akun admin terkunci 15 menit setelah lima percobaan gagal. Login peserta juga dibatasi lima kegagalan per periode/username selama 15 menit dan 180 permintaan berformat valid per menit secara global. Admin dapat membuka satu penguncian aktif lewat **Akun Peserta** dengan konfirmasi dan audit; pembatas global tetap berlaku dan dapat menghambat semua peserta. Audit tindakan sandi/buka kunci hanya mencatat keberhasilan dan belum kebal-ubah; audit keamanan menyeluruh, proteksi trafik/IP, pemulihan akun, dan pengujian operasional sekolah masih perlu dituntaskan.

## Pengujian browser

Tes browser mengubah sesi dan pembatas login serta membuat/menghapus akun, tahun ajaran, periode, jurusan, kelas, siswa, roster, penempatan, identitas, kategori, soal, rancangan, kelompok sesi, pelaksanaan, token, snapshot, pengerjaan, izin mengulang, nilai akhir, dan jawaban **fiktif**, sehingga wajib memakai database terpisah bernama `nusacbt_test`, bukan database sekolah. Siapkan user/database uji, atur `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, dan `PGDATABASE=nusacbt_test` pada lingkungan pengujian, lalu jalankan migrasi. Buat akun fiktif pertama dengan `npm run admin:create -- admin_tes`.

Di PowerShell yang sama, tetapkan `TEST_ADMIN_USERNAME=admin_tes`, `TEST_ADMIN_PASSWORD` dengan kata sandi **fiktif** akun tes, dan `NUSACBT_COOKIE_SECURE=false`. Buat dua file kunci **khusus uji yang berbeda** di luar proyek dengan `npm run participant:key:create -- <path-absolut-sandi-uji>` dan `npm run token:key:create -- <path-absolut-token-uji>`. Tetapkan path masing-masing sebagai `NUSACBT_PARTICIPANT_KEY_FILE` dan `NUSACBT_EXAM_TOKEN_KEY_FILE`. Jangan gunakan database atau kunci sekolah untuk tes; database uji mengikat masing-masing kunci pada penyimpanan pertama. Instal browser sekali dengan `npx playwright install chromium`, jalankan `npm run build`, lalu `npm run test:e2e -- --workers=1`. Tes memulai server production pada port 3100. Jangan menyimpan kata sandi asli di variabel test atau membagikan output yang mengandung rahasia. CI membuat database, akun, dan file kunci fiktifnya sendiri.

### Pengujian upgrade 014 → terbaru

Tes upgrade terpisah memerlukan **database kosong UTF8 yang baru**, bernama tepat `nusacbt_upgrade_015_test`. Siapkan database ini di server uji, bukan server/database sekolah. Tes **mengisi database tersebut** dengan migrasi dan data fiktif; tes menolak database dengan tabel yang sudah ada dan tidak membuat atau menghapus database. Siapkan variabel koneksi uji, instal Chromium dan jalankan `npm run build` terlebih dahulu. Di PowerShell atur `$env:PGDATABASE='nusacbt_upgrade_015_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_015_test'`, lalu jalankan `npm run test:upgrade`. Tes membuat file kunci fiktif sementara di luar proyek, memeriksa data sebelum/sesudah migrasi, dan mencoba aplikasi. Untuk mengulang, siapkan database uji kosong lagi; jangan mengosongkan database yang berisi data penting. CI membuat database uji ini secara terpisah. Migrator menerapkan semua versi sampai terbaru (`030`).

### Pengujian upgrade 015 → terbaru

Gunakan database **kosong UTF8 yang lain** bernama tepat `nusacbt_upgrade_016_test`, hanya pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_016_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_016_test'`, lalu jalankan `npm run test:upgrade-016`. Tes membuat fixture fiktif pada versi `015`, menjalankan migrator dua kali, memeriksa data dan sequence, sandi/sesi/periode/pembatas, serta constraint audit. Tes menolak database yang tidak kosong dan tidak membuat atau menghapus database. Untuk mengulang siapkan lagi database uji kosong; jangan kosongkan data sekolah.

### Pengujian upgrade 016 → terbaru

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_017_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_017_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_017_test'`, lalu jalankan `npm run test:upgrade-017`. Tes menyiapkan data fiktif sampai `016`, menjalankan migrator dua kali, membandingkan tabel dan sequence lama, memeriksa sandi/token serta menguji constraint baru dengan rollback. Tes lama tetap ada tetapi tidak otomatis dirilis. Tes mengisi database tersebut, menolak yang tidak kosong, serta tidak membuat atau menghapus database.

#### Uji upgrade dari migrasi 017

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_018_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_018_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_018_test'`, lalu jalankan `npm run test:upgrade-018`. Tes menyiapkan sesi, sandi, token, kelompok, soal dan jadwal dirilis fiktif pada versi `017`, menerapkan migrasi dua kali, membandingkan data dan sequence lama, serta memeriksa proteksi snapshot/relasi/nilai dengan rollback. Tidak ada pengerjaan otomatis. Tes mengisi database tersebut, menolak yang tidak kosong, serta tidak membuat atau menghapus database.

#### Uji upgrade dari migrasi 018 dengan pengerjaan

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_019_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_019_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_019_test'`, lalu jalankan `npm run test:upgrade-019`. Tes menyiapkan pengerjaan berjalan dan selesai, jawaban, gambar, sandi, sesi dan token fiktif pada versi `018`, memigrasikan dua kali dan membandingkan data/sequence lama. Tanda baru harus awalnya tidak dicentang dan pengaturan global 5 menit; constraint diperiksa dengan rollback. Tes menolak database yang tidak kosong serta tidak membuat atau menghapus database.

#### Uji upgrade dari migrasi 019 dengan nilai lama

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_020_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_020_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_020_test'`, lalu jalankan `npm run test:upgrade-020`. Tes menyiapkan pengerjaan berjalan dan selesai, jawaban, tanda ragu, pengaturan, gambar, sandi, sesi dan token fiktif pada versi `019`, memigrasikan dua kali serta membandingkan seluruh tabel dan sequence lama. Tabel per tes 020 awalnya kosong (kebijakan 021 terpisah akan membuka kategori); constraint, referensi, dan cascade 020 diuji dalam transaksi yang dibatalkan. Tes menolak database tidak kosong dan tidak membuat atau menghapus database.


#### Uji upgrade dari migrasi 020 ke kategori

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_021_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_021_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_021_test'`, lalu jalankan `npm run test:upgrade-021`. Fixture 020 mencakup pengaturan lama terbuka dan tertutup, pengerjaan berjalan dan selesai, jawaban, gambar, sesi, sandi dan token. Tes membandingkan seluruh tabel/sequence lama, memeriksa tiga default terbuka dan constraint baru, serta memastikan migrasi ulang tidak mereset kategori yang diubah. Tes mengisi database tersebut, menolak yang tidak kosong, dan tidak membuat atau menghapus database.


#### Uji upgrade dari migrasi 021 ke izin ulang

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_022_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_022_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_022_test'`, lalu jalankan `npm run test:upgrade-022`. Tes mengisi fixture 021 fiktif, menjalankan migrator dua kali, membandingkan tabel/sequence lama, dan menguji constraint izin, satu pengerjaan aktif, referensi serta pagar operasi dalam transaksi yang dibatalkan. Tes menolak database tidak kosong dan tidak membuat atau menghapus database. Untuk mengulang, siapkan database uji kosong lain; jangan kosongkan database sekolah.

#### Uji upgrade dari migrasi 022 ke nilai akhir

Gunakan database **kosong UTF8 terpisah** bernama tepat `nusacbt_upgrade_023_test` pada server uji. Atur `$env:PGDATABASE='nusacbt_upgrade_023_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_upgrade_023_test'`, lalu jalankan `npm run test:upgrade-023`. Tes mengisi fixture 022 fiktif, menjalankan migrator dua kali, membandingkan tabel/sequence lama, dan memeriksa pengaturan, status, dan jejak nilai akhir dalam transaksi yang dibatalkan. Tes menolak database tidak kosong dan tidak membuat atau menghapus database. Untuk mengulang, siapkan database uji kosong lain; jangan kosongkan database sekolah.

#### Uji upgrade dari migrasi 023 ke tahun ajaran

Jalankan pada database pengujian `nusacbt_test` (bukan database sekolah) dengan `$env:PGDATABASE='nusacbt_test'` dan `$env:NUSACBT_CONFIRM_TEST_DATABASE='nusacbt_test'`, lalu jalankan `npm run test:upgrade-024`. Tes membuat **skema sementara** di dalam `nusacbt_test` dalam satu transaksi yang dibatalkan (`ROLLBACK`) di akhir, mengisi fixture 023 fiktif, menerapkan `024_academic_years.sql`, memastikan tabel/sequence lama tidak berubah, memeriksa penonaktifan login dan sesi peserta serta periode yang belum dipetakan, lalu menguji constraint tabel tahun ajaran dan roster tanpa meninggalkan perubahan pada `nusacbt_test`.

#### Pengujian migrasi 025–030

Tes ini hanya memakai database uji khusus `nusacbt_test`, dengan `PGDATABASE=nusacbt_test` dan `NUSACBT_CONFIRM_TEST_DATABASE=nusacbt_test`. Setel koneksi PostgreSQL ke server uji, **bukan database sekolah**. Setiap tes membuat skema sementara dan fixture fiktif dalam transaksi yang dibatalkan; tes tidak menghapus database. Jalankan yang diperlukan:

```powershell
$env:PGDATABASE = 'nusacbt_test'
$env:NUSACBT_CONFIRM_TEST_DATABASE = 'nusacbt_test'
npm run test:upgrade-025
npm run test:upgrade-026
npm run test:upgrade-027
npm run test:upgrade-028
npm run test:upgrade-029
npm run test:upgrade-030
```

Jangan jalankan bila kedua variabel belum menunjuk tepat ke database uji yang benar. Detail setiap tes dan hasilnya tercetak di terminal.
