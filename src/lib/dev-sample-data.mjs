import { randomInt } from "node:crypto";

import { examTokenKeyVerifier, digestSixDigitToken, encryptSixDigitToken, generateSixDigitToken, sameTokenVerifier } from "./exam-token-crypto.mjs";
import { encryptParticipantPassword, generateParticipantPassword, participantKeyVerifier, sameParticipantVerifier } from "./participant-password-crypto.mjs";
import { hashParticipantPassword } from "./password.mjs";

// Data contoh untuk Mode Dev. Hanya berjalan saat app_settings.app_mode = 'dev'.
// Semua baris dibuat dalam satu transaksi: gagal di tengah berarti tidak ada yang tersimpan.

export const SAMPLE_PARTICIPANT_COUNT = 120;
const QUESTIONS_PER_TEST = 10;
const LETTERS = ["A", "B", "C", "D", "E"];
const FIRST_NAMES = ["Ahmad", "Siti", "Budi", "Dewi", "Rizky", "Nurul", "Agus", "Rina", "Fajar", "Lestari", "Yoga", "Putri", "Dimas", "Ayu", "Hendra", "Sari", "Bagas", "Wulan", "Eko", "Intan", "Fikri", "Ratna", "Reza", "Melati", "Andi", "Kartika", "Rafi", "Fitri", "Galih", "Tika"];
const LAST_NAMES = ["Pratama", "Saputra", "Lestari", "Wijaya", "Hidayat", "Maulana", "Permana", "Kusuma", "Rahayu", "Susanto", "Utami", "Nugroho", "Santoso", "Anggraini", "Setiawan", "Firmansyah", "Wahyuni", "Hakim", "Ramadhan", "Purnama"];
const MAJORS = ["IPA", "IPS"];
const LEVELS = ["X", "XI", "XII"];

// Pembagian status (indeks peserta 0-based) agar dashboard memuat semua kategori:
// 0–19 sedang mengerjakan tes berlangsung A; 20–39 sedang mengerjakan tes berlangsung B;
// 40–99 sudah selesai; 100–119 belum mulai.
const RUNNING_SPLIT = 20;
const RUNNING_END = 40;
const FINISHED_END = 100;
const EARLY_FINISH_START = 40;
const EARLY_FINISH_END = 55;
const RETAKE_END = 45;
const LOGIN_DISABLED = new Set([115, 116]);
const SUSPENDED = new Set([117, 118]);

function pad(value, width) {
  return String(value).padStart(width, "0");
}

function sampleName(index) {
  return `${FIRST_NAMES[index % FIRST_NAMES.length]} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]}`;
}

function minutes(value) {
  return value * 60_000;
}

function between(min, max) {
  return min + randomInt(max - min + 1);
}

async function assertDevMode(client) {
  const row = await client.query("SELECT app_mode FROM app_settings WHERE id = 1");
  if (row.rows[0]?.app_mode !== "dev") {
    throw new Error("Data contoh hanya dapat dibuat saat Mode Dev aktif.");
  }
}

async function assertNoSampleData(client) {
  const existing = await client.query(
    "SELECT 1 FROM participant_identities WHERE participant_number LIKE 'CTH-%' LIMIT 1",
  );
  if (existing.rowCount) {
    throw new Error("Data contoh sudah ada. Reset database mode dev terlebih dahulu, lalu isi ulang.");
  }
  const nisn = await client.query("SELECT 1 FROM school_students WHERE nisn = '9900000001' LIMIT 1");
  if (nisn.rowCount) {
    throw new Error("NISN contoh sudah dipakai data lain. Reset database mode dev terlebih dahulu.");
  }
}

async function ensureKeyBindings(client, participantKey, tokenKey) {
  const participantVerifier = participantKeyVerifier(participantKey);
  await client.query(
    "INSERT INTO participant_password_key_binding(id, verifier) VALUES(1, $1) ON CONFLICT(id) DO NOTHING",
    [participantVerifier],
  );
  const pBinding = await client.query("SELECT verifier FROM participant_password_key_binding WHERE id = 1 FOR SHARE");
  if (!pBinding.rows[0] || !sameParticipantVerifier(pBinding.rows[0].verifier, participantVerifier)) {
    throw new Error("Kunci sandi peserta berbeda dari binding database.");
  }

  const tokenVerifier = examTokenKeyVerifier(tokenKey);
  const hasEncryptedTokens = await client.query("SELECT EXISTS(SELECT 1 FROM exam_access_tokens WHERE code_version = 2) AS present");
  await client.query(
    `INSERT INTO exam_token_key_binding(id, verifier)
     SELECT 1, $1::bytea WHERE NOT EXISTS (SELECT 1 FROM exam_access_tokens WHERE code_version = 2)
     ON CONFLICT (id) DO NOTHING`,
    [tokenVerifier],
  );
  const tBinding = await client.query("SELECT verifier FROM exam_token_key_binding WHERE id = 1 FOR SHARE");
  if (!tBinding.rows[0]) {
    if (hasEncryptedTokens.rows[0].present) throw new Error("Binding kunci token hilang sementara token terenkripsi masih ada.");
    throw new Error("Binding kunci token belum dapat dibuat.");
  }
  if (!sameTokenVerifier(tBinding.rows[0].verifier, tokenVerifier)) {
    throw new Error("Kunci token berbeda dari binding database.");
  }
}

async function ensureAcademicYearAndPeriod(client) {
  const setting = await client.query("SELECT active_year_id::text AS id FROM academic_year_settings WHERE id = 1 FOR UPDATE");
  if (setting.rowCount !== 1) throw new Error("Pengaturan tahun ajaran tidak ditemukan.");
  let yearId = setting.rows[0].id;
  if (!yearId) {
    yearId = (await client.query("INSERT INTO academic_years(name) VALUES('Tahun Ajaran Contoh') RETURNING id::text AS id")).rows[0].id;
    await client.query("UPDATE academic_year_settings SET active_year_id = $1, revision = revision + 1 WHERE id = 1", [yearId]);
  }
  const active = await client.query("SELECT id::text AS id, name FROM exam_periods WHERE is_active = true LIMIT 1 FOR UPDATE");
  let period = active.rows[0];
  if (!period) {
    period = (await client.query(
      `INSERT INTO exam_periods(name, start_date, end_date, academic_year_id, is_active)
       VALUES('Periode Contoh', '2026-07-01', '2027-06-30', $1, true) RETURNING id::text AS id, name`,
      [yearId],
    )).rows[0];
  }
  await client.query(
    "UPDATE participant_login_settings SET period_id = $1 WHERE id = 1 AND period_id IS NULL",
    [period.id],
  );
  return period;
}

// Satu sesi untuk seluruh peserta contoh. Pelaksanaan reguler unik per (tes, sesi).
const SAMPLE_SESSION_NUMBER = 1;
async function ensureSessionPlan(client, periodId, adminId) {
  await client.query("INSERT INTO exam_session_plans(period_id, updated_by) VALUES($1::bigint, $2::bigint) ON CONFLICT (period_id) DO NOTHING", [periodId, adminId]);
  await client.query(
    "INSERT INTO exam_session_groups(period_id, session_number, capacity) VALUES($1::bigint, $2, 200) ON CONFLICT (period_id, session_number) DO NOTHING",
    [periodId, SAMPLE_SESSION_NUMBER],
  );
}

async function ensureMajorsAndClasses(client) {
  const classes = [];
  for (const major of MAJORS) {
    let majorId = (await client.query("SELECT id::text AS id FROM school_majors WHERE lower(name) = lower($1) LIMIT 1", [major])).rows[0]?.id;
    if (!majorId) majorId = (await client.query("INSERT INTO school_majors(name) VALUES($1) RETURNING id::text AS id", [major])).rows[0].id;
    for (const level of LEVELS) {
      await client.query("INSERT INTO school_classes(level, major_id) VALUES($1, $2) ON CONFLICT (level, major_id) DO NOTHING", [level, majorId]);
      const row = await client.query("SELECT id::text AS id FROM school_classes WHERE level = $1 AND major_id = $2", [level, majorId]);
      classes.push({ id: row.rows[0].id, name: `${level} ${major}` });
    }
  }
  return classes;
}

async function ensureQuestions(client) {
  let topic = (await client.query("SELECT id::text AS id FROM question_topics WHERE lower(name) = lower('Contoh Soal Dev') LIMIT 1")).rows[0];
  if (!topic) topic = (await client.query("INSERT INTO question_topics(name) VALUES('Contoh Soal Dev') RETURNING id::text AS id")).rows[0];
  const questions = [];
  for (let n = 1; n <= QUESTIONS_PER_TEST * 3; n += 1) {
    const correct = LETTERS[(n - 1) % LETTERS.length];
    const row = await client.query(
      `INSERT INTO question_bank(topic_id, prompt_text, option_a_text, option_b_text, option_c_text, option_d_text, option_e_text, correct_option)
       VALUES($1, $2, 'Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D', 'Pilihan E', $3) RETURNING id::text AS id`,
      [topic.id, `Contoh soal ${n}: pilih jawaban yang paling tepat.`, correct],
    );
    questions.push({ id: row.rows[0].id, correct });
  }
  // Salin ke snapshot seperti alur ujian sungguhan (tanpa gambar).
  const snapshots = await client.query(
    `INSERT INTO exam_question_snapshots(source_question_id, source_revision, source_updated_at, prompt_text, prompt_rich, has_prompt_image, prompt_image_index, options, correct_option)
     SELECT q.id, q.xmin::text, q.updated_at, q.prompt_text, q.prompt_rich, false, NULL,
       jsonb_build_object(
         'A', jsonb_build_object('text', q.option_a_text, 'rich', q.option_a_rich, 'hasImage', false),
         'B', jsonb_build_object('text', q.option_b_text, 'rich', q.option_b_rich, 'hasImage', false),
         'C', jsonb_build_object('text', q.option_c_text, 'rich', q.option_c_rich, 'hasImage', false),
         'D', jsonb_build_object('text', q.option_d_text, 'rich', q.option_d_rich, 'hasImage', false),
         'E', jsonb_build_object('text', q.option_e_text, 'rich', q.option_e_rich, 'hasImage', false)),
       q.correct_option
     FROM question_bank q WHERE q.id = ANY($1::bigint[])
     RETURNING id::text AS id, source_question_id::text AS question`,
    [questions.map((q) => q.id)],
  );
  const snapshotByQuestion = new Map(snapshots.rows.map((row) => [row.question, row.id]));
  return questions.map((q) => ({ ...q, snapshotId: snapshotByQuestion.get(q.id) }));
}

async function insertAttempt(client, attempt) {
  const row = await client.query(
    `INSERT INTO exam_attempts(run_id, exam_test_id, period_id, kind, participant_identity_id, student_id, student_name_snapshot,
       participant_number_snapshot, class_name_snapshot, test_name_snapshot, run_label_snapshot, time_zone_snapshot, deadline, question_count,
       started_at, completed_at, completion_reason, correct_count, answered_count)
     VALUES($1, $2, $3, 'regular', $4, $5, $6, $7, $8, $9, $10, 'WIB', $11, $12, $13, $14, $15, $16, $17)
     RETURNING id::text AS id`,
    [attempt.runId, attempt.testId, attempt.periodId, attempt.identityId, attempt.studentId, attempt.studentName,
      attempt.number, attempt.className, attempt.testName, attempt.runLabel, attempt.deadline, QUESTIONS_PER_TEST,
      attempt.startedAt, attempt.completedAt, attempt.completedAt ? attempt.reason : null,
      attempt.completedAt ? attempt.correct : null, attempt.completedAt ? attempt.answered : null],
  );
  return row.rows[0].id;
}

async function insertAttemptQuestions(client, attemptId, rows) {
  for (const [index, item] of rows.entries()) {
    await client.query(
      `INSERT INTO exam_attempt_questions(attempt_id, position, snapshot_id, option_order, answer, answer_revision, answered_at, is_doubtful, doubt_revision)
       VALUES($1, $2, $3, 'ABCDE', $4, $5, $6, $7, $8)`,
      [attemptId, index + 1, item.snapshotId, item.answer, item.answer ? 1 : 0, item.answeredAt, item.doubtful, item.doubtful ? 1 : 0],
    );
  }
}

// Membuat jawaban acak untuk satu percobaan. `limitAt` membatasi waktu jawaban agar tidak melewati waktu sekarang/selesai.
function buildAnswers(questions, startedAt, limitAt, answerRate) {
  return questions.map((question, index) => {
    const answered = randomInt(100) < answerRate;
    const at = new Date(Math.min(startedAt.getTime() + (index + 1) * 20_000, limitAt.getTime()));
    return {
      snapshotId: question.snapshotId,
      correct: question.correct,
      answer: answered ? LETTERS[randomInt(LETTERS.length)] : null,
      answeredAt: answered ? at : null,
      doubtful: randomInt(100) < 12,
    };
  });
}

export async function seedDevSampleData(client, { adminId, participantKey, tokenKey }) {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(2026111729)");
    await assertDevMode(client);
    const admin = await client.query("SELECT id::text AS id FROM admin_users WHERE id = $1::bigint AND is_active FOR SHARE", [adminId]);
    if (!admin.rowCount) throw new Error("Admin pembuat data contoh tidak aktif.");
    await assertNoSampleData(client);
    await ensureKeyBindings(client, participantKey, tokenKey);

    const period = await ensureAcademicYearAndPeriod(client);
    await ensureSessionPlan(client, period.id, adminId);
    const classes = await ensureMajorsAndClasses(client);
    const questions = await ensureQuestions(client);
    const now = (await client.query("SELECT clock_timestamp() AS now")).rows[0].now;

    // Peserta, penempatan kelas, akun, dan sandi.
    const participants = [];
    for (let index = 0; index < SAMPLE_PARTICIPANT_COUNT; index += 1) {
      const name = sampleName(index);
      const nisn = `9900${pad(index + 1, 6)}`;
      const student = (await client.query("INSERT INTO school_students(name, nisn) VALUES($1, $2) RETURNING id::text AS id", [name, nisn])).rows[0];
      const klass = classes[index % classes.length];
      const placement = (await client.query(
        `INSERT INTO student_class_placements(student_id, period_id, class_id, class_name_snapshot)
         VALUES($1, $2, $3, $4) RETURNING id::text AS id`,
        [student.id, period.id, klass.id, klass.name],
      )).rows[0];
      await client.query(
        "INSERT INTO exam_session_assignments(period_id, student_id, session_number, placement_id) VALUES($1::bigint, $2::bigint, $3, $4::bigint)",
        [period.id, student.id, SAMPLE_SESSION_NUMBER, placement.id],
      );
      const number = `CTH-${pad(index + 1, 4)}`;
      const username = `cth${pad(index + 1, 4)}`;
      const loggedIn = index < FINISHED_END && !LOGIN_DISABLED.has(index) && !SUSPENDED.has(index);
      const lastLoginAt = loggedIn ? new Date(now.getTime() - minutes(between(60, 9 * 24 * 60))) : null;
      const identity = (await client.query(
        `INSERT INTO participant_identities(student_id, period_id, participant_number, username, login_enabled, last_login_at, suspension_reason)
         VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING id::text AS id`,
        [student.id, period.id, number, username, !LOGIN_DISABLED.has(index) && !SUSPENDED.has(index), lastLoginAt,
          SUSPENDED.has(index) ? "Data contoh: menunggu verifikasi berkas" : null],
      )).rows[0];
      const password = generateParticipantPassword();
      const hash = await hashParticipantPassword(password);
      const encrypted = encryptParticipantPassword(password, participantKey, { identityId: identity.id, periodId: period.id });
      await client.query(
        "INSERT INTO participant_passwords(participant_identity_id, password_hash, nonce, ciphertext, authentication_tag) VALUES($1, $2, $3, $4, $5)",
        [identity.id, hash, encrypted.nonce, encrypted.ciphertext, encrypted.authenticationTag],
      );
      participants.push({ index, studentId: student.id, placementId: placement.id, identityId: identity.id, name, number, className: klass.name });
    }

    // Empat tes: dua berlangsung bersamaan, satu selesai, dan satu mendatang.
    const testSpecs = [
      { name: "Contoh Matematika Berlangsung", label: "Sesi contoh berlangsung", start: new Date(now.getTime() - minutes(20)), duration: 90, offset: 0 },
      { name: "Contoh IPS Berlangsung", label: "Sesi contoh berlangsung 2", start: new Date(now.getTime() - minutes(15)), duration: 60, offset: 5 },
      { name: "Contoh Bahasa Indonesia Selesai", label: "Sesi contoh selesai", start: new Date(now.getTime() - minutes(24 * 60)), duration: 60, offset: 10 },
      { name: "Contoh IPA Mendatang", label: "Sesi contoh mendatang", start: new Date(now.getTime() + minutes(2 * 24 * 60)), duration: 60, offset: 20 },
    ];
    const tests = [];
    for (const spec of testSpecs) {
      const test = (await client.query(
        `INSERT INTO exam_tests(period_id, name, starts_at, time_zone, duration_minutes)
         VALUES($1, $2, $3, 'WIB', $4) RETURNING id::text AS id`,
        [period.id, spec.name, spec.start, spec.duration],
      )).rows[0];
      const run = (await client.query(
        `INSERT INTO exam_schedule_runs(exam_test_id, period_id, kind, session_number, label, starts_at, time_zone, duration_minutes, created_by, published_at, published_by)
         VALUES($1, $2, 'regular', $3, $4, $5, 'WIB', $6, $7::bigint, $8, $7::bigint) RETURNING id::text AS id`,
        [test.id, period.id, SAMPLE_SESSION_NUMBER, spec.label, spec.start, spec.duration, adminId, now],
      )).rows[0];
      for (const participant of participants) {
        await client.query(
          `INSERT INTO exam_schedule_participants(run_id, exam_test_id, period_id, kind, student_id, placement_id)
           VALUES($1, $2, $3, 'regular', $4, $5)`,
          [run.id, test.id, period.id, participant.studentId, participant.placementId],
        );
      }
      const testQuestions = questions.slice(spec.offset, spec.offset + QUESTIONS_PER_TEST);
      for (const [position, question] of testQuestions.entries()) {
        await client.query(
          "INSERT INTO exam_test_questions(exam_test_id, question_id, position) VALUES($1, $2, $3)",
          [test.id, question.id, position + 1],
        );
      }
      tests.push({ ...spec, id: test.id, runId: run.id, questions: testQuestions });
    }

    const [running, runningTwo, finished] = tests;
    const deadlineOf = (test) => new Date(test.start.getTime() + minutes(test.duration));
    const attemptCommon = (test, participant) => ({
      runId: test.runId, testId: test.id, periodId: period.id, identityId: participant.identityId, studentId: participant.studentId,
      studentName: participant.name, number: participant.number, className: participant.className,
      testName: test.name, runLabel: test.label, deadline: deadlineOf(test),
    });

    let attemptCount = 0;
    for (const participant of participants) {
      const k = participant.index;
      // Tes berlangsung: sebagian sedang mengerjakan, sebagian selesai lebih awal.
      if (k < RUNNING_END) {
        const test = k < RUNNING_SPLIT ? running : runningTwo;
        const startedAt = new Date(now.getTime() - minutes(between(2, 12)));
        const answers = buildAnswers(test.questions, startedAt, new Date(now.getTime() - 10_000), between(0, 100));
        const id = await insertAttempt(client, { ...attemptCommon(test, participant), startedAt, completedAt: null, reason: null, correct: null, answered: null });
        await insertAttemptQuestions(client, id, answers);
        attemptCount += 1;
      } else if (k >= EARLY_FINISH_START && k < EARLY_FINISH_END) {
        const startedAt = new Date(running.start.getTime() + minutes(between(0, 5)));
        const completedAt = new Date(Math.min(startedAt.getTime() + minutes(between(5, 10)), now.getTime() - 60_000));
        const answers = buildAnswers(running.questions, startedAt, completedAt, 90);
        const correct = answers.filter((a) => a.answer && a.answer === a.correct).length;
        const answered = answers.filter((a) => a.answer).length;
        const id = await insertAttempt(client, { ...attemptCommon(running, participant), startedAt, completedAt, reason: "submitted", correct, answered });
        await insertAttemptQuestions(client, id, answers);
        attemptCount += 1;
        participant.earlyAttemptId = id;
      }
      // Tes selesai: mayoritas sudah mengumpulkan, sebagian waktunya habis.
      if (k < FINISHED_END) {
        const startedAt = new Date(finished.start.getTime() + minutes(between(0, 15)));
        const expired = k % 17 === 0;
        const deadline = deadlineOf(finished);
        const completedAt = expired ? deadline : new Date(startedAt.getTime() + minutes(between(10, 30)));
        const answers = buildAnswers(finished.questions, startedAt, completedAt, expired ? 60 : 92);
        const correct = answers.filter((a) => a.answer && a.answer === a.correct).length;
        const answered = answers.filter((a) => a.answer).length;
        const id = await insertAttempt(client, { ...attemptCommon(finished, participant), startedAt, completedAt, reason: expired ? "time_expired" : "submitted", correct, answered });
        await insertAttemptQuestions(client, id, answers);
        attemptCount += 1;
        participant.finishedAttemptId = id;
      }
    }

    // Fitur pengulangan: lima peserta yang selesai awal boleh mengulang tes berlangsung.
    let retakeCount = 0;
    for (const participant of participants) {
      if (participant.index >= EARLY_FINISH_START && participant.index < RETAKE_END && participant.earlyAttemptId) {
        await client.query(
          `INSERT INTO exam_retake_permissions(run_id, participant_identity_id, previous_attempt_id, granted_by)
           VALUES($1, $2, $3, $4::bigint)`,
          [running.runId, participant.identityId, participant.earlyAttemptId, adminId],
        );
        retakeCount += 1;
      }
    }

    // Token aktif untuk tes berlangsung (scope test) agar menu Token menampilkan contoh.
    const code = generateSixDigitToken();
    const hash = digestSixDigitToken(code, tokenKey);
    const tokenId = (await client.query("SELECT nextval(pg_get_serial_sequence('exam_access_tokens', 'id'))::text AS id")).rows[0].id;
    const encrypted = encryptSixDigitToken(code, tokenKey, { id: tokenId, scope: "test" });
    const issuedAt = new Date(now.getTime() - minutes(5));
    await client.query(
      `INSERT INTO exam_access_tokens(id, scope, exam_test_id, test_name_snapshot, token_hash, duration_minutes,
         issued_at, expires_at, created_by_admin_id, code_version, code_nonce, code_ciphertext, code_tag)
       OVERRIDING SYSTEM VALUE
       VALUES($1::bigint, 'test', $2::bigint, $3, $4, 60, $5, $6, $7::bigint, 2, $8, $9, $10)`,
      [tokenId, running.id, running.name, hash, issuedAt, new Date(issuedAt.getTime() + minutes(60)), adminId,
        encrypted.nonce, encrypted.ciphertext, encrypted.tag],
    );

    await client.query("COMMIT");
    return {
      participants: participants.length,
      classes: classes.length,
      tests: tests.length,
      attempts: attemptCount,
      retakes: retakeCount,
      token: true,
      period: period.name,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
