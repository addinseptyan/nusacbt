-- Penangguhan akun peserta: alasan opsional saat login dinonaktifkan. Alasan hanya ada
-- selama akun ditangguhkan (login_enabled = false) dan diisi 1-200 karakter bila ada.
ALTER TABLE participant_identities
  ADD COLUMN suspension_reason text,
  ADD CONSTRAINT participant_identities_suspension_reason_check
    CHECK (suspension_reason IS NULL OR (login_enabled = false AND char_length(suspension_reason) BETWEEN 1 AND 200));
