-- Pustaka template unduhan (soal Word dan peserta Excel) dengan beberapa versi.
-- Hanya satu versi per jenis yang aktif; versi yang aktif dipakai tombol unduh.
-- Tabel ini tidak termasuk daftar reset dev, sehingga template ikut bertahan setelah reset.

ALTER TABLE admin_role_permissions DROP CONSTRAINT admin_role_permissions_permission_key_check;
ALTER TABLE admin_role_permissions ADD CONSTRAINT admin_role_permissions_permission_key_check CHECK (
  permission_key IN (
    'academic_years.manage', 'app_settings.manage', 'classes.manage', 'exam_controls.manage',
    'exams.manage', 'grading_overrides.manage', 'monitoring.view', 'participant_accounts.manage',
    'participant_cards.print', 'participant_passwords.manage', 'periods.manage', 'questions.export',
    'questions.import', 'questions.manage', 'reports.view', 'roles.manage', 'students.manage',
    'templates.manage', 'tokens.manage', 'tools.manage', 'topics.manage', 'users.manage'
  )
);

CREATE TABLE template_files (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('soal', 'peserta')),
  version_no integer NOT NULL CHECK (version_no > 0),
  file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 180),
  mime text NOT NULL CHECK (char_length(mime) BETWEEN 1 AND 120),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
  sha256 char(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 300),
  is_active boolean NOT NULL DEFAULT false,
  uploaded_by bigint REFERENCES admin_users(id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT template_files_kind_version_key UNIQUE (kind, version_no),
  CONSTRAINT template_files_size_matches CHECK (size_bytes = octet_length(content))
);

CREATE UNIQUE INDEX template_files_one_active_per_kind ON template_files (kind) WHERE is_active;
