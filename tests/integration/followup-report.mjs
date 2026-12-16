// Uji rekap susulan & remidi terhadap PostgreSQL asli.
// Seluruh data uji dibuat dalam satu transaksi dan dibatalkan (ROLLBACK) di akhir.
// Wajib database terisolasi nusacbt_test dan NUSACBT_CONFIRM_TEST_DATABASE=nusacbt_test.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import pg from "pg";
import { postgresConfig } from "../../src/lib/postgres-config.mjs";
import { buildFollowUpReport, visibleRows, applyFilters } from "../../src/lib/followup-report.mjs";
import { loadFollowUpRows } from "../../src/lib/followup-report-query.mjs";

if (process.env.PGDATABASE !== "nusacbt_test" || process.env.NUSACBT_CONFIRM_TEST_DATABASE !== "nusacbt_test") {
  throw new Error("Wajib database terisolasi nusacbt_test dan NUSACBT_CONFIRM_TEST_DATABASE=nusacbt_test.");
}

const client = new pg.Client(postgresConfig());
const tag = randomBytes(4).toString("hex");
let passed = 0;
const check = (name, fn) => {
  try { fn(); passed += 1; console.log("PASS", name); }
  catch (error) { console.log("FAIL", name, "\n   ", error.message.split("\n")[0]); process.exitCode = 1; }
};

async function one(sql, params) { return (await client.query(sql, params)).rows[0]; }

await client.connect();
await client.query("BEGIN");
try {
  const admin = await one(
    `INSERT INTO admin_users(username, password_hash, full_name, is_active) VALUES($1, 'uji-tidak-dipakai', 'Admin Uji', true)
     RETURNING id::text AS id`, [`uji${tag}`],
  );
  const period = await one(
    `INSERT INTO exam_periods(name, start_date, end_date, is_active) VALUES($1, '2031-01-01', '2031-06-30', false) RETURNING id::text AS id`,
    [`Periode Uji ${tag}`],
  );
  const pid = period.id;
  await client.query(`INSERT INTO exam_session_plans(period_id, updated_by) VALUES($1, $2)`, [pid, admin.id]);
  await client.query(`INSERT INTO exam_session_groups(period_id, session_number, capacity) VALUES($1, 1, 200), ($1, 2, 200)`, [pid]);
  const major = await one(`INSERT INTO school_majors(name) VALUES($1) RETURNING id::text AS id`, [`Jurusan Uji ${tag}`]);
  const klass = await one(`INSERT INTO school_classes(level, major_id) VALUES('X', $1) RETURNING id::text AS id`, [major.id]);
  const klass2 = await one(`INSERT INTO school_classes(level, major_id) VALUES('XI', $1) RETURNING id::text AS id`, [major.id]);

  const makeTest = async (name, method) => {
    const t = await one(
      `INSERT INTO exam_tests(period_id, name, starts_at, time_zone, duration_minutes) VALUES($1, $2, '2031-02-01T03:00:00Z', 'WIB', 60) RETURNING id::text AS id`,
      [pid, `${name} ${tag}`],
    );
    if (method) await client.query(`INSERT INTO exam_final_grade_settings(exam_test_id, method, revision) VALUES($1, $2, 1)`, [t.id, method]);
    return { id: t.id, name: `${name} ${tag}` };
  };
  const tA = await makeTest("Tes A", null); // metode tertinggi (default)
  const tB = await makeTest("Tes B", "average");

  let seq = 0;
  const makeStudent = async (label, classId, className) => {
    seq += 1;
    const nisn = `9${tag.replace(/[^0-9]/g, "").padEnd(3, "7").slice(0, 3)}${String(seq).padStart(6, "0")}`.slice(0, 10).padEnd(10, "0");
    const s = await one(`INSERT INTO school_students(name, nisn) VALUES($1, $2) RETURNING id::text AS id`, [`${label} ${tag}`, nisn]);
    const placement = await one(
      `INSERT INTO student_class_placements(student_id, period_id, class_id, class_name_snapshot) VALUES($1, $2, $3, $4) RETURNING id::text AS id`,
      [s.id, pid, classId, className],
    );
    const identity = await one(
      `INSERT INTO participant_identities(student_id, period_id, participant_number, username) VALUES($1, $2, $3, $4) RETURNING id::text AS id`,
      [s.id, pid, String(seq).padStart(3, "0"), `u${tag}${seq}`],
    );
    return { id: s.id, placement: placement.id, identity: identity.id, label };
  };
  const runs = {};
  const makeRun = async (test, kind, published, session) => {
    const r = await one(
      `INSERT INTO exam_schedule_runs(exam_test_id, period_id, kind, label, session_number, starts_at, time_zone, duration_minutes, created_by, published_at, published_by)
       VALUES($1, $2, $3, $4, $5, '2031-02-01T03:00:00Z', 'WIB', 60, $6, $7, $8) RETURNING id::text AS id`,
      [test.id, pid, kind, `${kind} ${test.name}`, session, admin.id, published ? new Date().toISOString() : null, published ? admin.id : null],
    );
    runs[`${test.name}:${kind}:${published}`] = r.id;
    return r.id;
  };
  const regA = await makeRun(tA, "regular", true, 1);
  const regB = await makeRun(tB, "regular", true, 1);
  const regDraftB = await makeRun(tB, "regular", false, 2); // draf: tidak boleh masuk rekap
  const makeA = await makeRun(tA, "makeup", true, null);
  void regDraftB;
  void makeA;

  const enroll = async (run, test, kind, s) => {
    await client.query(
      `INSERT INTO exam_schedule_participants(run_id, exam_test_id, period_id, kind, student_id, placement_id) VALUES($1, $2, $3, $4, $5, $6)`,
      [run, test.id, pid, kind, s.id, s.placement],
    );
  };
  const attempt = async (run, test, kind, s, correct, total, completed = true) => {
    await client.query(
      `INSERT INTO exam_attempts(run_id, exam_test_id, period_id, kind, participant_identity_id, student_id, student_name_snapshot,
         participant_number_snapshot, class_name_snapshot, test_name_snapshot, run_label_snapshot, time_zone_snapshot,
         started_at, deadline, question_count, completed_at, completion_reason, correct_count, answered_count)
       VALUES($1, $2, $3, $4, $5, $6, $7, '001', 'X', $8, 'lbl', 'WIB', now() - interval '2 hour', now() - interval '1 hour', $9,
         CASE WHEN $10::boolean THEN now() - interval '90 minute' END, CASE WHEN $10::boolean THEN 'submitted' END,
         CASE WHEN $10::boolean THEN $11::int END, CASE WHEN $10::boolean THEN $9::int END)`,
      [run, test.id, pid, kind, s.identity, s.id, s.label, test.name, total, completed, correct],
    );
  };
  const finalize = async (test, s) => {
    await client.query(
      `INSERT INTO exam_final_grade_state(exam_test_id, participant_identity_id, period_id, finalized_at, revision) VALUES($1, $2, $3, now(), 1)`,
      [test.id, s.identity, pid],
    );
  };

  const S1 = await makeStudent("Siswa Susulan", klass.id, "X BK");          // A: belum ikut reguler
  const S2 = await makeStudent("Siswa Nilai 80", klass.id, "X BK");         // A: 8/10 = 80, ditetapkan
  const S3 = await makeStudent("Siswa Remidi", klass2.id, "XI AK");         // A: 5/10 = 50, ditetapkan
  const S4 = await makeStudent("Siswa Belum", klass2.id, "XI AK");          // A: 5/10 = 50, belum ditetapkan
  const S5 = await makeStudent("Siswa Sudah Susulan", klass.id, "X BK");    // A: tidak ikut reguler, lalu susulan selesai
  const S6 = await makeStudent("Siswa Ganda", klass2.id, "XI AK");          // A: 5/10 ditetapkan; B: belum ikut reguler
  const S7 = await makeStudent("Siswa Draf", klass.id, "X BK");             // B: hanya di draf, tidak masuk rekap
  const S8 = await makeStudent("Siswa Rata", klass2.id, "XI AK");           // B (rata-rata): 7/10 = 70, ditetapkan

  await enroll(regA, tA, "regular", S1);
  await enroll(regA, tA, "regular", S2);
  await enroll(regA, tA, "regular", S3);
  await enroll(regA, tA, "regular", S4);
  await enroll(regA, tA, "regular", S5);
  await enroll(regA, tA, "regular", S6);
  await enroll(regB, tB, "regular", S6);
  await enroll(regB, tB, "regular", S8);
  await enroll(regDraftB, tB, "regular", S7);
  await enroll(makeA, tA, "makeup", S5);

  await attempt(regA, tA, "regular", S2, 8, 10);
  await attempt(regA, tA, "regular", S3, 5, 10);
  await attempt(regA, tA, "regular", S4, 5, 10);
  await attempt(regA, tA, "regular", S6, 5, 10);
  await attempt(makeA, tA, "makeup", S5, 9, 10);
  await attempt(regB, tB, "regular", S8, 7, 10);
  await finalize(tA, S2);
  await finalize(tA, S3);
  await finalize(tA, S6);
  await finalize(tB, S8);

  const { rows, tooMany } = await loadFollowUpRows(client, pid);
  assert.equal(tooMany, false);
  const pick = (student, test) => rows.find((r) => r.studentId === student.id && r.testId === test.id);
  const row = (student, test) => {
    const r = pick(student, test);
    assert.ok(r, `baris ${student.label} di ${test.name} tidak ditemukan`);
    return r;
  };

  check("draf tidak masuk: S7 tidak muncul di rekap", () => assert.equal(rows.some((r) => r.studentId === S7.id), false));
  check("S5 yang sudah susulan tercatat hasFollowUp", () => assert.equal(row(S5, tA).hasFollowUp, true));
  check("S2 tercatat sudah ikut reguler dan nilai final ditetapkan", () => {
    assert.equal(row(S2, tA).finishedRegular, true);
    assert.equal(row(S2, tA).finalized, true);
  });
  check("S4 tercatat belum ditetapkan", () => assert.equal(row(S4, tA).finalized, false));
  check("metode rata-rata dibaca dari pengaturan tes", () => assert.equal(row(S8, tB).method, "average"));

  const report75 = buildFollowUpReport(rows, 75);
  const keys = (list) => list.map((r) => `${r.name}|${r.testName}`).sort();
  check("susulan: S1 di Tes A dan S6 di Tes B (S5 tidak masuk)", () => {
    assert.deepEqual(keys(report75.susulan), [`${S1.label} ${tag}|${tA.name}`, `${S6.label} ${tag}|${tB.name}`].sort());
  });
  check("remidi KKM 75: S3 dan S6 di Tes A (50), S8 di Tes B (70); S2 (80) tidak", () => {
    assert.deepEqual(keys(report75.remidi), [`${S3.label} ${tag}|${tA.name}`, `${S6.label} ${tag}|${tA.name}`, `${S8.label} ${tag}|${tB.name}`].sort());
    const s6 = report75.remidi.find((r) => r.studentId === S6.id);
    assert.equal(s6.score, 50);
  });
  check("belum ditetapkan KKM 75: hanya S4 (tidak masuk remidi)", () => assert.equal(report75.belum, 1));

  const report85 = buildFollowUpReport(rows, 85);
  check("KKM 85: S2 (80) ikut remidi; S8 (70) juga", () => {
    const ids = report85.remidi.map((r) => r.studentId);
    assert.ok(ids.includes(S2.id));
    assert.ok(ids.includes(S8.id));
  });
  check("KKM 85: S4 tetap belum ditetapkan, bukan remidi", () => {
    assert.equal(report85.belum, 1);
    assert.equal(report85.remidi.some((r) => r.studentId === S4.id), false);
  });

  const reportNoKkm = buildFollowUpReport(rows, null);
  check("tanpa KKM: remidi kosong dan belum tidak dihitung (null)", () => {
    assert.deepEqual(reportNoKkm.remidi, []);
    assert.equal(reportNoKkm.belum, null);
    assert.equal(reportNoKkm.susulan.length, report75.susulan.length);
  });

  check("filter per kolom: Kelas XI AK hanya remidi S3, S6, dan S8 (kelas dari penempatan)", () => {
    const filtered = applyFilters(report75.remidi, [{ field: "class", value: "XI AK" }]);
    assert.equal(filtered.length, 3);
    assert.ok(filtered.every((r) => r.className === "XI AK"));
  });
  check("filter tes dan pencarian nama bekerja bersama (DAN antar kolom)", () => {
    const out = visibleRows(report75.susulan, [{ field: "test", value: tB.name }], "siswa ganda");
    assert.equal(out.length, 1);
    assert.equal(out[0].testName, tB.name);
  });

  console.log(`\nRESULT ${passed} PASS${process.exitCode ? " (ada FAIL)" : " — semua lulus"}`);
} finally {
  // FOLLOWUP_KEEP=1 hanya untuk database uji sekali pakai (E2E manual); default dibatalkan.
  await client.query(process.env.FOLLOWUP_KEEP === "1" ? "COMMIT" : "ROLLBACK");
  await client.end();
}
