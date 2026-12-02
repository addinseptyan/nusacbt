# Keamanan dan kesiapan operasional

Dokumen ini merangkum prasyarat keamanan yang perlu diperiksa sebelum NusaCBT dipakai di jaringan sekolah. **Jangan gunakan data siswa asli atau menjalankan ujian sungguhan hanya berdasarkan keberhasilan instalasi.** HTTPS, konfigurasi jaringan, backup, dan pemulihan harus disiapkan serta diuji pada lingkungan sasaran terlebih dahulu.

## Kesiapan dan batas pengujian

- NusaCBT dirancang untuk server lokal yang diakses melalui LAN; akses saat internet mati hanya mungkin jika server, aplikasi, database, sertifikat, dan perangkat sudah siap di jaringan tersebut.
- Paket Windows dan fitur aplikasi tersedia untuk diuji, tetapi kesiapan Windows di sekolah, operasi tanpa internet, keamanan, dan kapasitas jaringan/server sekolah belum dibuktikan oleh dokumentasi ini.
- Sasaran awal 30 peserta bersamaan adalah **target uji**, bukan jaminan kapasitas. Simulasi otomatis tidak setara dengan uji 30 perangkat nyata. Uji beban dan alur pemulihan pada server serta jaringan yang akan dipakai.
- Gunakan data fiktif sampai peninjauan keamanan, uji penerimaan, prosedur dukungan, backup, dan pemulihan selesai. Lihat [kebutuhan dan cakupan proyek](kebutuhan-awal.md) untuk batas dan keputusan yang masih perlu ditinjau.

## Jaringan dan HTTPS

- `npm run dev` dan HTTP hanya untuk pengujian lokal terisolasi tanpa data asli. HTTP dapat mengekspos kata sandi dan cookie kepada pihak yang dapat menyadap jaringan.
- Pada `NODE_ENV=production`, cookie sesi `Secure` aktif secara default. Sajikan aplikasi melalui HTTPS dengan sertifikat yang dipercaya seluruh perangkat. NusaCBT tidak menyediakan sertifikat atau reverse proxy. HTTPS untuk LAN tidak membutuhkan internet, tetapi sertifikat dan kepercayaan perangkat tetap harus disiapkan.
- Jangan menonaktifkan `Secure` untuk operasional. `NUSACBT_COOKIE_SECURE=false` hanya boleh untuk tes HTTP terisolasi.
- Tempatkan PostgreSQL di jaringan server dan batasi agar hanya komputer aplikasi yang dapat terhubung; jangan buka port database langsung ke perangkat peserta. Konfigurasikan firewall, akun layanan, sistem operasi, pembaruan, dan akses admin sesuai kebijakan sekolah.
- Jika memakai reverse proxy, batasi aksesnya dan pastikan proxy tepercaya menimpa header `Host` dan `X-Forwarded-*` yang dikirim klien. Jangan mencatat isi permintaan atau respons yang bisa memuat kata sandi peserta, token, atau data pribadi.

## File kunci rahasia

NusaCBT memakai dua file kunci berbeda. Keduanya harus berada **di luar folder aplikasi/repository dan database**, hanya dapat dibaca akun layanan serta pengelola yang berwenang, dan dicadangkan terpisah secara aman. Jangan memasukkan file atau isi kunci ke Git, chat, log, arsip backup database, atau perangkat bersama.

### Kunci sandi peserta

Sebelum membuat sandi peserta, siapkan file kunci acak 32 byte pada mesin server. Di PowerShell, contoh:

```powershell
New-Item -ItemType Directory -Force -Path 'C:\ProgramData\NusaCBT\keys'
npm run participant:key:create -- 'C:\ProgramData\NusaCBT\keys\participant.key'
```

Perintah menolak menimpa file yang sudah ada dan tidak menampilkan isi kunci. Atur ACL NTFS folder/file agar hanya akun layanan dan admin yang berwenang dapat membacanya. Tambahkan **path**, bukan isi kunci, ke `.env.local`:

```dotenv
NUSACBT_PARTICIPANT_KEY_FILE=C:/ProgramData/NusaCBT/keys/participant.key
```

Gunakan file yang sama untuk semua proses aplikasi yang berbagi database. Database mengikat kunci saat penyimpanan sandi pertama. Jika database sudah pernah menyimpan sandi atau memiliki pengikat, pulihkan dan gunakan kunci lama yang cocok—jangan buat pengganti. Kehilangan kunci membuat salinan sandi terenkripsi tidak dapat dibuka; rotasi atau pemulihan setelah kehilangan permanen belum tersedia.

Kata sandi peserta diverifikasi dengan hash scrypt dan salinan terpisah dienkripsi AES-256-GCM agar dapat ditampilkan oleh admin berwenang. Sandi baru/reset saat ini harus tepat **8 huruf kapital A–Z**; utamakan generator acak bawaan, batasi hak untuk melihat sandi, dan jangan mengirim sandi melalui kanal yang tidak aman. Penampilan, pembuatan, reset, dan beberapa tindakan akun dicatat tanpa nilai sandi, tetapi catatan di database bukan log kebal-ubah bagi pemilik database.

### Kunci token ujian

Kode token enam digit disimpan dalam bentuk terenkripsi dan memerlukan kunci tersendiri—**jangan memakai kunci sandi peserta yang sama**. Buat sekali, misalnya:

```powershell
npm run token:key:create -- 'C:\ProgramData\NusaCBT\keys\exam-token.key'
```

Perintah menolak menimpa file lama. Tambahkan path berikut ke `.env.local`, sesuaikan dengan lokasi sebenarnya, lalu mulai ulang aplikasi:

```dotenv
NUSACBT_EXAM_TOKEN_KEY_FILE=C:/ProgramData/NusaCBT/keys/exam-token.key
```

Semua proses aplikasi untuk database yang sama harus menggunakan kunci token yang sama. Database mengikat kunci saat token enam digit pertama dibuat. Kunci salah ditolak; kehilangan kunci membuat kode lama tidak dapat ditampilkan. Rotasi/pemulihan kunci yang hilang belum tersedia. Jika kunci tidak ada, token aktif masih dapat dicabut melalui aplikasi.

Token enam digit mudah ditebak dibanding sandi panjang. Bagikan hanya kepada peserta yang berhak, melalui kanal aman, dan jangan menampilkan atau memotret token untuk publik. Pembatas aplikasi bukan perlindungan lengkap dari serangan jaringan.

## Kata sandi, akses, dan audit

- Kata sandi admin disimpan sebagai hash scrypt; kata sandi tidak dapat dipulihkan dari database. Akun admin dikunci sementara setelah lima kegagalan login.
- Cookie sesi memakai `HttpOnly` dan `SameSite=Strict`; pada production, `Secure` aktif secara default. Ini tidak menggantikan HTTPS, pembatasan akses server, maupun pengamanan perangkat.
- Login peserta dibatasi lima kegagalan untuk periode/username selama 15 menit serta 180 permintaan login berformat valid per menit secara global. Pembatas global bukan batas per IP dan tidak cukup untuk mitigasi semua serangan atau trafik terdistribusi.
- Berikan peran/hak akses admin seperlunya dan lindungi akun superadmin. Tindakan penting tertentu dicatat, tetapi audit aplikasi/database tidak kebal-ubah bagi pengelola database dan belum merupakan audit keamanan menyeluruh.

## Backup dan pemulihan

- Gunakan menu **Tool → Backup Database** secara terjadwal dan simpan arsip di lokasi terbatas. Arsip database tidak menyertakan `.env.local` maupun file kunci; cadangkan kunci sandi dan token secara **terpisah**, dengan kontrol akses yang sama ketatnya.
- Simpan lebih dari satu salinan di media/lokasi terlindungi sesuai kebijakan sekolah, dan uji pemulihan secara berkala pada database uji. Pastikan file kunci yang cocok tersedia; backup database tanpa kunci yang cocok tidak cukup untuk membuka kembali sandi peserta atau kode token yang terenkripsi.
- Pemulihan mengganti isi database. Aplikasi memeriksa versi skema dan pengikat kunci, dan menolak pemulihan bila masih ada pengerjaan ujian aktif yang belum selesai. Rencanakan masa pemeliharaan, pastikan file yang benar, dan uji prosedur sebelum menyentuh data sekolah.
- Jangan menghapus atau mengganti file kunci, menghapus pengikat kunci di database, mengosongkan database, atau menjalankan kode versi lama pada skema yang sudah dimigrasi sebagai cara pemulihan. Siapkan rollback bersama backup yang telah diuji dan versi aplikasi yang cocok.

## Sebelum ujian sekolah

1. Gunakan data simulasi untuk memeriksa akun, jadwal, token, alur peserta, laporan, dan pembatas akses.
2. Uji HTTPS dari setiap jenis perangkat peserta/admin; pastikan PostgreSQL tidak dapat diakses langsung dari perangkat peserta.
3. Uji beban pada server/jaringan sasaran dan lakukan uji putus sambungan serta pemulihan backup.
4. Verifikasi bahwa file kunci dan backup cocok, hak akses dibatasi, dan petugas tahu prosedur dukungan serta penghentian layanan.
5. Jangan lanjutkan dengan data asli bila keamanan jaringan, pemulihan, atau kapasitas belum lulus uji.
