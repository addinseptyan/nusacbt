# NusaCBT

**Ujian sekolah lebih teratur—dari persiapan peserta sampai laporan nilai.**

NusaCBT adalah aplikasi ujian berbasis web yang dijalankan di server sekolah. Admin mengelola peserta, soal, jadwal, dan hasil ujian dalam satu tempat; peserta mengakses ujian melalui browser di jaringan sekolah.

## Pratinjau antarmuka

Kedua gambar berikut adalah tangkapan layar dari aplikasi NusaCBT yang berjalan. Nama, nomor peserta, soal, dan jadwal yang terlihat merupakan **data simulasi**.

<p align="center">
  <img src="docs/images/nusacbt-dashboard.png" alt="Dashboard admin NusaCBT" width="100%">
</p>
<p align="center"><em>Dashboard admin: ringkasan peserta, bank soal, tes, dan monitoring.</em></p>

<p align="center">
  <img src="docs/images/nusacbt-participant-exam.png" alt="Tampilan peserta saat mengerjakan ujian NusaCBT" width="100%">
</p>
<p align="center"><em>Pengerjaan tes peserta: sisa waktu, pilihan jawaban, progres, navigasi soal, dan status penyimpanan.</em></p>

**Unduh v1.1.5:** [Installer Windows 64-bit](https://github.com/addinseptyan/nusacbt/releases/download/v1.1.5/NusaCBT-Setup-v1.1.5-win64.exe) · [Paket portable](https://github.com/addinseptyan/nusacbt/releases/download/v1.1.5/NusaCBT-v1.1.5-win64-portable.zip) · [Checksum SHA-256](https://github.com/addinseptyan/nusacbt/releases/download/v1.1.5/SHA256SUMS.txt) · [Semua rilis](https://github.com/addinseptyan/nusacbt/releases)

## Yang bisa dilakukan

- **Mengelola peserta:** tahun ajaran, kelas, akun, sandi, dan kartu peserta.
- **Menyiapkan soal:** bank soal dengan gambar serta impor/ekspor dokumen Word (`.docx`).
- **Mengatur ujian:** jadwal, kelompok peserta, token akses, dan pelaksanaan ujian.
- **Memantau hasil:** pengerjaan, nilai, nilai akhir, rekap, dan ekspor Excel.
- **Mengelola akses dan data:** peran admin, hak akses, serta backup dan pemulihan database.

## Cara kerja singkat

1. Pasang NusaCBT Server dan hubungkan ke PostgreSQL.
2. Admin menyiapkan tahun ajaran, peserta, soal, dan jadwal ujian.
3. Peserta membuka tautan atau QR dari perangkat di jaringan sekolah, lalu masuk untuk mengerjakan.
4. Admin memantau pengerjaan dan melihat atau mengunduh hasil.

## Memulai

Untuk instalasi Windows, unduh **Installer Windows 64-bit** di atas dan ikuti langkah pada launcher. Untuk konfigurasi PostgreSQL, migrasi database, dan pembuatan akun admin pertama, ikuti [Panduan penyiapan database](docs/penyiapan-database.md).

### Persyaratan dasar

- **Server:** Windows 64-bit untuk paket launcher; PostgreSQL dengan encoding UTF-8.
- **Perangkat peserta/admin:** browser modern dengan JavaScript, terhubung ke server melalui jaringan sekolah.
- NusaCBT dirancang untuk digunakan di jaringan lokal. Pastikan server, database, firewall, dan koneksi jaringan sudah diuji sebelum ujian.

> **Sebelum digunakan dengan data sekolah:** mulai dengan data simulasi, siapkan HTTPS untuk jaringan, dan cadangkan database beserta file kunci secara terpisah. Dokumentasi penyiapan saat ini berfokus pada lingkungan pengembangan/pengujian; lakukan uji operasional dan keamanan di lingkungan sekolah terlebih dahulu.

## Dokumentasi

- [Panduan penyiapan PostgreSQL dan akun admin](docs/penyiapan-database.md)
- [Panduan Import Soal Word](docs/import-soal-word.md)
- [Keamanan dan kesiapan operasional](docs/keamanan-operasional.md)
- [Kebutuhan dan cakupan proyek](docs/kebutuhan-awal.md)
- [Panduan kontribusi](CONTRIBUTING.md)

<details>
<summary><strong>Menjalankan dari source (untuk pengembang)</strong></summary>

Persiapkan Node.js 22 atau lebih baru (Node.js 26 LTS disarankan), npm, dan PostgreSQL UTF-8. Buat `.env.local` dari `.env.example`, lalu isi konfigurasi database. Setelah itu:

```powershell
npm ci
npm run db:migrate
npm run admin:create -- adminsekolah
npm run dev
```

Detail konfigurasi, keamanan, kunci, dan pemeliharaan database ada di [panduan penyiapan](docs/penyiapan-database.md).

</details>
