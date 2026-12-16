import { randomInt } from "node:crypto";
import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./helpers";
import { cleanupTopics, createQuestion, createTopic, suffix, testDatabase } from "./question-helpers";
import { selectOption } from "./native-controls";

// Semua data fiktif dan testDatabase() menolak DB lain.
test("peserta pelaksanaan dikelompokkan per kelas dengan pilih semua per kelas", async ({ page }) => {
  test.setTimeout(120_000);
  const client = testDatabase(); await client.connect(); const tag = suffix(); const topics: string[] = [];
  let periodId: string | undefined; let examId: string | undefined;
  const classA = `TKR ${tag}`, classB = `RPL ${tag}`;
  const labelA = `XII ${classA}`, labelB = `XII ${classB}`;
  const nameA1 = `Siswa A1 ${tag}`, nameA2 = `Siswa A2 ${tag}`, nameB1 = `Siswa B1 ${tag}`;
  const nisn = () => String(randomInt(1_000_000_000)).padStart(10, "0");
  try {
    periodId = (await client.query<{ id: string }>("INSERT INTO exam_periods(name,start_date,end_date) VALUES($1,'2026-01-01','2026-12-31') RETURNING id::text AS id", [`Periode Kelas ${tag}`])).rows[0].id;
    const student = async (klassId: string, label: string, name: string) => {
      const sid = (await client.query<{ id: string }>("INSERT INTO school_students(name,nisn) VALUES($1,$2) RETURNING id::text AS id", [name, nisn()])).rows[0].id;
      await client.query("INSERT INTO student_class_placements(student_id,period_id,class_id,class_name_snapshot) VALUES($1,$2,$3,$4)", [sid, periodId, klassId, label]);
      return sid;
    };
    const majorA = (await client.query<{ id: string }>("INSERT INTO school_majors(name) VALUES($1) RETURNING id::text AS id", [classA])).rows[0].id;
    const majorB = (await client.query<{ id: string }>("INSERT INTO school_majors(name) VALUES($1) RETURNING id::text AS id", [classB])).rows[0].id;
    const kA = (await client.query<{ id: string }>("INSERT INTO school_classes(level,major_id) VALUES('XII',$1) RETURNING id::text AS id", [majorA])).rows[0].id;
    const kB = (await client.query<{ id: string }>("INSERT INTO school_classes(level,major_id) VALUES('XII',$1) RETURNING id::text AS id", [majorB])).rows[0].id;
    const sA1 = await student(kA, labelA, nameA1), sA2 = await student(kA, labelA, nameA2), sB1 = await student(kB, labelB, nameB1);
    // Nisn disimpan di DB; nilai di UI diambil dari DB agar label checkbox cocok.
    const nisnOf = async (id: string) => (await client.query<{ nisn: string }>("SELECT nisn FROM school_students WHERE id=$1", [id])).rows[0].nisn;
    const [nA1, nA2, nB1] = [await nisnOf(sA1), await nisnOf(sA2), await nisnOf(sB1)];

    topics.push(await createTopic(client, `Soal kelas ${tag}`));
    const q = await createQuestion(client, topics[0], `Soal kelas ${tag}`);
    examId = (await client.query<{ id: string }>("INSERT INTO exam_tests(period_id,name,starts_at,time_zone,duration_minutes,shuffle_questions,shuffle_options) VALUES($1,$2,'2026-11-17T01:30:00Z','WIB',60,false,false) RETURNING id::text AS id", [periodId, `Tes Kelas ${tag}`])).rows[0].id;
    await client.query("INSERT INTO exam_test_questions(exam_test_id,question_id,position) VALUES($1,$2,1)", [examId, q.id]);

    await loginAsAdmin(page);
    await page.goto(`/data-tes/daftar/${examId}`);
    await page.getByRole("button", { name: "Tambah pelaksanaan" }).click();
    const form = page.getByRole("dialog", { name: "Tambah pelaksanaan" });
    await expect(form).toBeVisible();
    await selectOption(form.getByLabel("Jenis pelaksanaan"), "makeup");
    await form.getByLabel("Nama pelaksanaan").fill(`Susulan kelas ${tag}`);
    await form.getByLabel("Tanggal dan waktu mulai").fill("2040-07-01T07:30");

    const list = form.getByRole("list", { name: "Pilih peserta pelaksanaan" });
    await expect(list).toBeVisible();
    const boxA = form.getByRole("checkbox", { name: `Pilih semua siswa kelas ${labelA}`, exact: true });
    const boxB = form.getByRole("checkbox", { name: `Pilih semua siswa kelas ${labelB}`, exact: true });
    const studentA1 = form.getByRole("checkbox", { name: `Peserta ${nameA1} ${nA1}`, exact: true });
    const studentA2 = form.getByRole("checkbox", { name: `Peserta ${nameA2} ${nA2}`, exact: true });
    const studentB1 = form.getByRole("checkbox", { name: `Peserta ${nameB1} ${nB1}`, exact: true });

    // Kelas tampil sebagai kelompok terbuka dengan semua siswanya.
    await expect(boxA).not.toBeChecked();
    await expect(studentA1).toBeVisible(); await expect(studentA2).toBeVisible(); await expect(studentB1).toBeVisible();

    // Pilih semua siswa satu kelas, kelas lain tidak ikut.
    await boxA.check();
    await expect(studentA1).toBeChecked(); await expect(studentA2).toBeChecked();
    await expect(studentB1).not.toBeChecked(); await expect(boxB).not.toBeChecked();
    await expect(form.getByText(`2 dari 2 siswa dipilih`)).toBeVisible();

    // Pilihan perorangan tetap bisa diubah; kotak kelas menjadi sebagian.
    await studentA2.uncheck();
    await expect(boxA).toBeChecked({ indeterminate: true });
    await expect(form.getByText(`1 dari 2 siswa dipilih`)).toBeVisible();

    // Kelompok bisa ditutup dan dibuka lagi tanpa mengubah pilihan.
    await form.getByRole("button", { name: `Tutup daftar siswa kelas ${labelA}`, exact: true }).click();
    await expect(studentA1).toHaveCount(0);
    await expect(boxA).toBeVisible();
    await form.getByRole("button", { name: `Buka daftar siswa kelas ${labelA}`, exact: true }).click();
    await expect(studentA1).toBeChecked(); await expect(studentA2).not.toBeChecked();

    // Pilih semua kelas B lalu batalkan lagi untuk seluruh kelas.
    await boxB.check();
    await expect(studentB1).toBeChecked();
    await boxB.uncheck();
    await expect(studentB1).not.toBeChecked();

    // Pilihan yang disimpan: hanya siswa A1.
    await form.getByRole("button", { name: "Simpan draf" }).click();
    await expect(form).toBeHidden();
    const saved = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM exam_schedule_participants p JOIN exam_schedule_runs r ON r.id=p.run_id WHERE r.exam_test_id=$1::bigint`, [examId],
    );
    expect(saved.rows[0].n).toBe("1");
    const who = await client.query<{ student_id: string }>(
      `SELECT p.student_id::text AS student_id FROM exam_schedule_participants p JOIN exam_schedule_runs r ON r.id=p.run_id WHERE r.exam_test_id=$1::bigint`, [examId],
    );
    expect(who.rows[0].student_id).toBe(sA1);
  } finally {
    if (examId) {
      await client.query("DELETE FROM exam_schedule_participants WHERE run_id IN (SELECT id FROM exam_schedule_runs WHERE exam_test_id=$1::bigint)", [examId]);
      await client.query("DELETE FROM exam_schedule_runs WHERE exam_test_id=$1::bigint", [examId]);
      await client.query("DELETE FROM exam_test_questions WHERE exam_test_id=$1::bigint", [examId]);
      await client.query("DELETE FROM exam_tests WHERE id=$1::bigint", [examId]);
    }
    await cleanupTopics(client, topics);
    if (periodId) {
      await client.query("DELETE FROM student_class_placements WHERE period_id=$1", [periodId]);
      await client.query("DELETE FROM school_students WHERE name LIKE $1", [`% ${tag}`]);
      await client.query("DELETE FROM school_classes WHERE major_id IN (SELECT id FROM school_majors WHERE name IN ($1,$2))", [classA, classB]);
      await client.query("DELETE FROM school_majors WHERE name IN ($1,$2)", [classA, classB]);
      await client.query("DELETE FROM exam_periods WHERE id=$1", [periodId]);
    }
    await client.end();
  }
});
