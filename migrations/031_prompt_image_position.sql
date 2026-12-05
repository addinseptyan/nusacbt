-- Posisi gambar soal mengikuti DOCX asli: jumlah blok isi soal yang tampil sebelum gambar (NULL = di bawah seluruh teks).
ALTER TABLE question_bank
  ADD COLUMN prompt_image_index smallint NULL,
  ADD CONSTRAINT question_bank_prompt_image_index_check CHECK (
    prompt_image_index IS NULL OR (prompt_image IS NOT NULL AND prompt_image_index >= 0 AND prompt_image_index <= 2000)
  );

ALTER TABLE exam_question_snapshots
  ADD COLUMN prompt_image_index smallint NULL,
  ADD CONSTRAINT exam_question_snapshots_prompt_image_index_check CHECK (
    prompt_image_index IS NULL OR (has_prompt_image AND prompt_image_index >= 0 AND prompt_image_index <= 2000)
  );
