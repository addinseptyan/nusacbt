-- Kontrol akun peserta: aktif/nonaktif login per identitas, waktu login terakhir,
-- dan tindakan admin (nonaktifkan, aktifkan, reset login) yang dicatat di riwayat
-- akun. Sandi, pengikat kunci, dan data penempatan tidak diubah.
-- Akun yang sudah ada tetap aktif dan belum punya waktu login terakhir.
ALTER TABLE participant_identities
  ADD COLUMN login_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN last_login_at timestamptz;

ALTER TABLE participant_password_audit DROP CONSTRAINT participant_password_audit_event_check;
ALTER TABLE participant_password_audit ADD CONSTRAINT participant_password_audit_event_check
  CHECK (event IN ('create_manual', 'create_auto', 'reset_manual', 'reset_auto', 'reveal', 'unlock_login',
    'enable_login', 'disable_login', 'reset_login'));
