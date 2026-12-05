# Panduan Import Soal Word

Panduan ini berlaku untuk NusaCBT 1.1.11. Import Soal Word membaca tabel `.docx`, menampilkan semua draf yang dapat dikenali, lalu meminta admin memeriksa dan menyunting sebelum soal ditambahkan.

## Format dokumen

Gunakan satu tabel utama dengan empat kolom berurutan:

| No | Jenis | Isi | Jawaban |
| --- | --- | --- | --- |
| 1 | SOAL | Teks soal | kosong |
|  | JAWABAN | Pilihan A | 1 atau 0 |
|  | JAWABAN | Pilihan B | 1 atau 0 |
|  | JAWABAN | Pilihan C | 1 atau 0 |
|  | JAWABAN | Pilihan D | 1 atau 0 |
|  | JAWABAN | Pilihan E | 1 atau 0 |

Setiap soal yang dipertahankan perlu memiliki isi soal dan tepat lima pilihan A–E. Tepat satu pilihan diberi nilai `1`; pilihan lain diberi nilai `0`. Pilihan dapat berisi teks, gambar yang didukung, atau keduanya.

## Alur tinjau

1. Pilih topik atau mata pelajaran, unggah file `.docx`, lalu pilih **Periksa pratinjau**.
2. Pratinjau menampilkan seluruh draf soal yang bisa dikenali beserta ringkasan **Total Soal Terdeteksi**, **Valid**, **Perlu Perhatian**, dan **Dikecualikan**. Kartu soal yang belum siap diberi garis merah beserta alasannya.
3. Klik teks soal atau pilihan untuk mengedit. Teks kembali tampil saat Anda keluar dari kolom edit (klik di luar, Tab, atau Esc). Klik huruf A–E pada pilihan untuk menjadikannya kunci jawaban; kunci lama otomatis lepas. Klik huruf kunci yang sama lagi untuk membatalkan. Soal yang sudah diubah diberi badge **Edited**; badge hilang jika isinya dikembalikan ke isi awal.
4. Jika jumlah pilihan tidak tepat lima, hapus pilihan berlebih atau isi pilihan kosong sampai tersisa lima. Pilihan tambahan yang dibuat saat tinjau menjadi teks biasa.
5. Catatan format dari Word ditampilkan pada kartu soal. Baca dan cocokkan hasilnya, lalu centang **Sudah ditinjau** bila isinya benar. Catatan tetap terlihat sebagai rekam tinjau.
6. Jika sebuah draf tidak ingin dimasukkan, pilih ikon tempat sampah (**Keluarkan**). Draf tetap terlihat dan dapat dikembalikan dengan **Sertakan**, tetapi tidak ikut disimpan.
7. Tombol **Import** aktif hanya jika setidaknya satu soal dipertahankan dan setiap soal tersebut memiliki isi teks/gambar, tepat lima pilihan yang masing-masing berisi teks/gambar, serta satu kunci A–E.
8. Bar di bagian bawah pratinjau berisi tombol **Batal** dan **Import**. Bar ini tetap terlihat saat Anda menggulir sampai soal terakhir. Periksa dialog konfirmasi, kemudian simpan. Soal lama tidak ditimpa.

Teks yang tidak diubah mempertahankan rich text Word yang berhasil dibaca. Jika teks pada bagian diubah, bagian tersebut disimpan sebagai teks biasa; gambar sumber yang terbaca tetap dipertahankan. Gambar tampil setelah teks, tidak di posisi persis dari Word.

## Batas dan berkas yang perlu diperbaiki

- Maksimal 6 MiB per file dan 100 soal per file.
- Tabel di dalam isi soal, Arab, dan sebagian rumus dapat dibaca; tata letak Word mungkin berbeda pada pratinjau.
- Gambar PNG/JPEG yang didukung dibatasi maksimal 1 MiB per bagian sebelum dan sesudah pemrosesan; total gambar hasil pemrosesan maksimal 16 MiB per file, termasuk pemakaian berulang.
- Jika sebagian isi soal dapat dikenali tetapi format sel tidak didukung, draf tetap ditampilkan dengan catatan agar diperiksa. Isi yang bisa dipulihkan ditampilkan sebagai teks.
- File tetap ditolak pada tingkat file bila arsip `.docx` rusak/tidak aman, header atau tabel utama tidak dikenali, atau struktur tabel utama tidak dapat diproses dengan aman. Tidak ada soal yang disimpan jika validasi soal yang dipertahankan belum lolos.
