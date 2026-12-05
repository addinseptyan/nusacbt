import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import sharp from "sharp";
import { buildCustomZip } from "../helpers/custom-zip.mjs";
import { MAX_DOCX_BYTES, MAX_DOCX_TOTAL_IMAGE_BYTES, readQuestionDocx, readQuestionDocxDrafts } from "../../src/lib/question-docx.mjs";
import { buildQuestionDocx } from "../../src/lib/question-docx-export.mjs";

const fixture = readFileSync(new URL("../../public/templates/template-soal-nusacbt.docx", import.meta.url));
function alterArchive(change) {
  const entries = unzipSync(fixture);
  change(entries);
  return Buffer.from(zipSync(entries));
}
function alterDocument(change) {
  return alterArchive((entries) => {
    entries["word/document.xml"] = strToU8(change(strFromU8(entries["word/document.xml"])));
  });
}
function afterFirstPrompt(xml, content) {
  const text = "مَا لَوْنُ السَّمَاءِ؟";
  const start = xml.indexOf(text);
  assert.notEqual(start, -1, "first prompt in template exists");
  const end = xml.indexOf("</w:p>", start);
  assert.notEqual(end, -1, "first prompt paragraph closes");
  return `${xml.slice(0, end + "</w:p>".length)}${content}${xml.slice(end + "</w:p>".length)}`;
}
function removeFirstAnswerRow(xml) {
  const marker = xml.indexOf("<w:t>JAWABAN</w:t>");
  assert.notEqual(marker, -1, "first answer row exists");
  const start = xml.lastIndexOf("<w:tr", marker);
  const end = xml.indexOf("</w:tr>", marker) + "</w:tr>".length;
  assert.ok(start >= 0 && end > start, "first answer row is complete");
  return `${xml.slice(0, start)}${xml.slice(end)}`;
}
function alterFirstAnswerKey(xml, value) {
  const marker = xml.indexOf("<w:t>JAWABAN</w:t>");
  const rowEnd = xml.indexOf("</w:tr>", marker);
  const key = xml.indexOf("<w:t>1</w:t>", marker);
  assert.ok(key > marker && key < rowEnd, "first answer key exists in the row");
  return `${xml.slice(0, key)}<w:t>${value}</w:t>${xml.slice(key + "<w:t>1</w:t>".length)}`;
}
function wordParagraph(text, { style, numId, level = 0 } = {}) {
  let properties = "";
  if (style) properties = `<w:pStyle w:val="${style}"/>`;
  if (numId !== undefined) properties += `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${numId}"/></w:numPr>`;
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
}

test("template fiktif: Arab, tabel dalam sel, OMML akar/pecahan dan gambar", async () => {
  const questions = await readQuestionDocx(fixture);
  assert.equal(questions.length, 4);
  assert.equal(questions[0].prompt.text, "السُّؤَالُ: مَا لَوْنُ السَّمَاءِ؟");
  assert.equal(questions[0].prompt.rich.content[0].attrs.dir, "rtl");
  assert.equal(questions[1].prompt.rich.content[1].type, "table");
  assert.match(questions[1].prompt.text, /Hari\tKegiatan/);
  assert.match(questions[2].prompt.text, /\(√\(32\)\+2√\(18\)\)\/\(√\(8\)\)/);
  assert.equal(questions[2].options[3].text, "(5)/(2)√(2)");
  assert.ok(questions.every((q) => q.options.length === 5 && q.correctOption === "A"));
  assert.equal(questions[3].prompt.image.mime, "image/png");
  assert.ok(questions[3].prompt.image.data.length > 0);
});

test("pratinjau toleran mempertahankan semua draf yang dikenali tanpa melemahkan importir ketat", async () => {
  const drafts = await readQuestionDocxDrafts(fixture);
  assert.equal(drafts.length, 4);
  assert.equal(drafts[0].prompt.text, "السُّؤَالُ: مَا لَوْنُ السَّمَاءِ؟");
  assert.equal(drafts[0].options.length, 5);
  assert.equal(drafts[0].correctIndex, 0);
  assert.deepEqual(drafts[0].issues, []);
  assert.equal(drafts[3].prompt.image.mime, "image/png");

  const missingChoice = alterDocument((xml) => removeFirstAnswerRow(xml));
  const incomplete = await readQuestionDocxDrafts(missingChoice);
  assert.equal(incomplete.length, 4);
  assert.equal(incomplete[0].options.length, 4);
  assert.equal(incomplete[0].correctIndex, null);
  await assert.rejects(readQuestionDocx(missingChoice), /harus ada lima jawaban/);

  const invalidKey = alterDocument((xml) => alterFirstAnswerKey(xml, "X"));
  const invalidKeyDrafts = await readQuestionDocxDrafts(invalidKey);
  assert.equal(invalidKeyDrafts[0].correctIndex, null);
  await assert.rejects(readQuestionDocx(invalidKey), /Kolom Jawaban harus 0 atau 1/);
});

test("gambar DOCX yang melewati batas per-bagian menjadi catatan soal tanpa menggagalkan pratinjau", async () => {
  const oversizedImage = alterArchive((entries) => {
    const mediaPath = Object.keys(entries).find((name) => name.startsWith("word/media/"));
    assert.ok(mediaPath, "template has a referenced media file");
    entries[mediaPath] = Buffer.alloc(11 * 1024 * 1024);
  });
  const drafts = await readQuestionDocxDrafts(oversizedImage);
  assert.equal(drafts.length, 4);
  assert.ok(drafts[3].issues.some((issue) => issue.field === "prompt" && /lebih dari 1 MiB/.test(issue.message)));
  await assert.rejects(readQuestionDocx(oversizedImage), /lebih dari 1 MiB/);
});

test("format isi yang tidak didukung menjadi catatan per-soal; kerusakan struktur file tetap fatal", async () => {
  const unrenderableCell = alterDocument((xml) => afterFirstPrompt(xml, "<w:object/>"));
  const drafts = await readQuestionDocxDrafts(unrenderableCell);
  assert.equal(drafts.length, 4);
  assert.equal(drafts[0].prompt.text, "السُّؤَالُ: مَا لَوْنُ السَّمَاءِ؟");
  assert.ok(drafts[0].issues.some((issue) => issue.field === "prompt"));
  await assert.rejects(readQuestionDocx(unrenderableCell), /Isi sel Word mengandung elemen/);

  const wrongHeader = alterDocument((xml) => xml.replace("<w:t>No</w:t>", "<w:t>Nomor</w:t>"));
  await assert.rejects(readQuestionDocxDrafts(wrongHeader), /kolom No, Jenis, Isi, Jawaban/);
  await assert.rejects(readQuestionDocxDrafts(Buffer.from("bukan zip")), /bukan .docx/);
});

test("daftar otomatis Word berpoin dan bernomor dipertahankan sebagai rich text", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      wordParagraph("Poin pertama", { numId: 1 }) +
      wordParagraph("Poin kedua", { numId: 1 }) +
      wordParagraph("Langkah pertama", { numId: 5 }) +
      wordParagraph("Langkah kedua", { numId: 5 }),
    ));
    const numbering = strFromU8(entries["word/numbering.xml"]);
    entries["word/numbering.xml"] = strToU8(numbering.replace(
      '<w:num w:numId="5"><w:abstractNumId w:val="7"/></w:num>',
      '<w:num w:numId="5"><w:abstractNumId w:val="7"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/></w:lvlOverride></w:num>',
    ));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(prompt.rich.content.slice(1).map((block) => block.type), ["bulletList", "orderedList"]);
  assert.deepEqual(prompt.rich.content[1].content.map((item) => item.content[0].content[0].text), ["Poin pertama", "Poin kedua"]);
  assert.deepEqual(prompt.rich.content[2].content.map((item) => item.content[0].content[0].text), ["Langkah pertama", "Langkah kedua"]);
  assert.equal(prompt.rich.content[2].attrs.start, 4);
  assert.match(prompt.text, /Poin pertama\nPoin kedua\nLangkah pertama\nLangkah kedua/);
});

test("daftar otomatis Word di dalam tabel isi soal tetap menjadi rich text", async () => {
  const table = `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Kolom biasa</w:t></w:r></w:p></w:tc><w:tc>${wordParagraph("Butir pada tabel", { numId: 1 })}</w:tc></w:tr></w:tbl>`;
  const altered = alterDocument((xml) => afterFirstPrompt(xml, table));
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  const richTable = prompt.rich.content[1];
  assert.equal(richTable.type, "table");
  assert.equal(richTable.content[0].content[1].content[1].type, "bulletList");
  assert.equal(richTable.content[0].content[1].content[1].content[0].content[0].content[0].text, "Butir pada tabel");
  assert.match(prompt.text, /Kolom biasa\t\nButir pada tabel/);
});

test("daftar otomatis Word bersarang dan daftar berbasis style terdeteksi", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      wordParagraph("Induk", { numId: 90 }) +
      wordParagraph("Anak bernomor", { numId: 90, level: 1 }) +
      wordParagraph("Butir dari style", { style: "ListBullet" }),
    ));
    const numbering = strFromU8(entries["word/numbering.xml"]);
    const definitions = '<w:abstractNum w:abstractNumId="90"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%2."/></w:lvl></w:abstractNum><w:num w:numId="90"><w:abstractNumId w:val="90"/></w:num>';
    entries["word/numbering.xml"] = strToU8(numbering.replace("</w:numbering>", `${definitions}</w:numbering>`));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  const rootList = prompt.rich.content[1];
  assert.equal(rootList.type, "bulletList");
  assert.equal(rootList.content[0].content[1].type, "orderedList");
  assert.equal(rootList.content[0].content[1].content[0].content[0].content[0].text, "Anak bernomor");
  assert.equal(prompt.rich.content[2].type, "bulletList");
  assert.equal(prompt.rich.content[2].content[0].content[0].content[0].text, "Butir dari style");
});

test("format daftar otomatis Word yang tidak dapat direpresentasikan ditolak terang-terangan", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml, wordParagraph("Jangan buang saya", { numId: 5 })));
    const numbering = strFromU8(entries["word/numbering.xml"]);
    entries["word/numbering.xml"] = strToU8(numbering.replace(/(<w:abstractNum w:abstractNumId="7">[\s\S]*?<w:numFmt w:val=")decimal("\/>)/, "$1lowerRoman$2"));
  });
  await assert.rejects(readQuestionDocx(altered), /format daftar.*belum didukung/i);
});

test("error validasi menyebut nomor soal, bukan hanya nomor baris Word", async () => {
  const invalidKey = alterDocument((xml) => xml.replaceAll("<w:t>1</w:t>", "<w:t>0</w:t>"));
  await assert.rejects(readQuestionDocx(invalidKey), (error) => {
    assert.match(error.message, /^Soal ke-1:.*tepat satu jawaban/);
    assert.doesNotMatch(error.message, /Baris\s+\d+/i);
    return true;
  });

  const invalidAnswerRow = alterDocument((xml) => {
    const start = xml.indexOf("<w:t>JAWABAN</w:t>");
    const key = xml.indexOf("<w:t>1</w:t>", start);
    assert.ok(start >= 0 && key > start, "first answer row and key exist in fixture");
    return `${xml.slice(0, key)}<w:t>2</w:t>${xml.slice(key + "<w:t>1</w:t>".length)}`;
  });
  await assert.rejects(readQuestionDocx(invalidAnswerRow), (error) => {
    assert.match(error.message, /^Soal ke-1 \(pilihan A\): Kolom Jawaban harus 0 atau 1\.$/);
    assert.doesNotMatch(error.message, /Baris\s+\d+/i);
    return true;
  });
});

test("rumus OMML yang tidak didukung ditolak, bukan dibuang diam-diam", async () => {
  const altered = alterDocument((xml) => xml.replace("<m:f>", "<m:f><m:phant/>"));
  await assert.rejects(readQuestionDocx(altered), /Rumus Equation Word/);
});

test("format tabel utama dan dokumen rusak ditolak", async () => {
  const wrongHeader = alterDocument((xml) => xml.replace("<w:t>Jenis</w:t>", "<w:t>Salah</w:t>"));
  await assert.rejects(readQuestionDocx(wrongHeader), /kolom No, Jenis, Isi, Jawaban/);
  await assert.rejects(readQuestionDocx(Buffer.from("bukan zip")), /bukan .docx/);
  await assert.rejects(readQuestionDocx(Buffer.alloc(MAX_DOCX_BYTES + 1)), /6 MiB/);
});

test("baris terselubung dan objek di kolom metadata ditolak, tidak dilewati", async () => {
  const wrappedRow = alterDocument((xml) => xml.replace("</w:tr>", "</w:tr><w:sdt><w:sdtContent><w:tr/></w:sdtContent></w:sdt>"));
  await assert.rejects(readQuestionDocx(wrappedRow), /Tabel Word mengandung baris/);
  const hiddenMath = alterDocument((xml) => xml.replace("<w:t>SOAL</w:t>", '<w:t>SOAL</w:t><m:oMath><m:r><m:t>42</m:t></m:r></m:oMath>'));
  await assert.rejects(readQuestionDocx(hiddenMath), /kolom No, Jenis, atau Jawaban/i);
  const listMetadata = alterDocument((xml) => xml.replace(
    "<w:p><w:r><w:t>SOAL</w:t></w:r></w:p>",
    wordParagraph("SOAL", { numId: 1 }),
  ));
  await assert.rejects(readQuestionDocx(listMetadata), /kolom No, Jenis, atau Jawaban hanya boleh berisi teks biasa/i);
  const secondTable = alterDocument((xml) => xml.replace("</w:body>", "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Soal tambahan</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>"));
  await assert.rejects(readQuestionDocx(secondTable), /tepat satu tabel utama/);
});

test("CRC dan batas ukuran setelah dekompresi ditegakkan", async () => {
  const entries = unzipSync(fixture);
  const uncompressed = Buffer.from(zipSync(entries, { level: 0 }));
  const offset = uncompressed.indexOf(Buffer.from("<Types xmlns="));
  assert.ok(offset > 0);
  uncompressed[offset + 1] ^= 1;
  await assert.rejects(readQuestionDocx(uncompressed), /rusak/);
  entries["word/untrusted.bin"] = new Uint8Array(33 * 1024 * 1024);
  const bomb = Buffer.from(zipSync(entries));
  assert.ok(bomb.length < MAX_DOCX_BYTES);
  await assert.rejects(readQuestionDocx(bomb), /terlalu besar/);
});

test("menolak DTD, makro, jalur ZIP tidak aman, dan gambar yang rusak", async () => {
  const dtd = alterDocument((xml) => xml.replace("?>", '?>\n<!DOCTYPE x [<!ENTITY secret "unsafe">]>'));
  await assert.rejects(readQuestionDocx(dtd), /XML dokumen Word/);
  const macros = unzipSync(fixture); macros["word/vbaProject.bin"] = strToU8("fake");
  await assert.rejects(readQuestionDocx(Buffer.from(zipSync(macros))), /makro/);
  const traversal = unzipSync(fixture); traversal["../escape.txt"] = strToU8("fake");
  await assert.rejects(readQuestionDocx(Buffer.from(zipSync(traversal))));
  const badImage = unzipSync(fixture); const image = Object.keys(badImage).find((x) => x.startsWith("word/media/"));
  badImage[image] = strToU8("not a png or jpeg");
  await assert.rejects(readQuestionDocx(Buffer.from(zipSync(badImage))), /Gambar Word/);
});

test("total gambar menghitung setiap pemakaian ulang dan menolak perluasan pratinjau yang berlebihan", async () => {
  const entries = unzipSync(fixture);
  const xml = strFromU8(entries["word/document.xml"]);
  const root = xml.match(/<w:document\b[^>]*>/)?.[0];
  const drawing = xml.match(/<w:r><w:drawing>.*?<\/w:drawing><\/w:r>/s)?.[0];
  const media = Object.keys(entries).find((name) => name.startsWith("word/media/"));
  assert.ok(root && drawing && media);
  // One realistic, incompressible PNG is referenced many times in document.xml.
  // The DOCX stays small, while naive expansion would duplicate it for every slot.
  entries[media] = await sharp(randomBytes(512 * 512 * 3), { raw: { width: 512, height: 512, channels: 3 } }).png().toBuffer();
  const text = (value) => `<w:r><w:t>${value}</w:t></w:r>`;
  const cell = (content) => `<w:tc><w:p>${content}</w:p></w:tc>`;
  const row = (number, kind, content, answer) => `<w:tr>${[text(number), text(kind), content, text(answer)].map(cell).join("")}</w:tr>`;
  const makeDocument = (count) => {
    let table = row("No", "Jenis", text("Isi"), "Jawaban");
    for (let question = 0; question < count; question++) {
      table += row(String(question + 1), "SOAL", text("Soal fiktif") + drawing, "");
      for (let option = 0; option < 5; option++) table += row("", "JAWABAN", text(`Pilihan ${option + 1}`) + drawing, option ? "0" : "1");
    }
    const copy = { ...entries, "word/document.xml": strToU8(`${root}<w:body><w:tbl>${table}</w:tbl></w:body></w:document>`) };
    return Buffer.from(zipSync(copy));
  };
  const accepted = await readQuestionDocx(makeDocument(3));
  const firstImage = accepted[0].prompt.image.data;
  assert.ok(firstImage.length * 18 <= MAX_DOCX_TOTAL_IMAGE_BYTES);
  assert.ok(firstImage.length * 24 > MAX_DOCX_TOTAL_IMAGE_BYTES);
  assert.equal(accepted[2].options[4].image.data, firstImage); // Cached decode, each occurrence still counts.
  await assert.rejects(readQuestionDocx(makeDocument(4)), /Total gambar.*16 MiB/);
});

test("entri gambar STORED dengan flag Data Descriptor (0x0808) dan crc32=0 di Central Directory tetap terbaca dan tervalidasi", async () => {
  const pngBytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 30, g: 120, b: 200 } } }).png().toBuffer();
  const jpegBytes = await sharp({ create: { width: 48, height: 32, channels: 3, background: { r: 210, g: 90, b: 40 } } }).jpeg().toBuffer();
  const baseDocx = await buildQuestionDocx([
    {
      promptText: "Soal gambar PNG",
      promptImage: pngBytes,
      promptImageMime: "image/png",
      options: [{ text: "A" }, { text: "B" }, { text: "C" }, { text: "D" }, { text: "E" }],
      correctOption: "A",
    },
    {
      promptText: "Soal gambar JPEG",
      promptImage: jpegBytes,
      promptImageMime: "image/jpeg",
      options: [{ text: "A" }, { text: "B" }, { text: "C" }, { text: "D" }, { text: "E" }],
      correctOption: "B",
    },
  ]);
  const baseEntries = Object.entries(unzipSync(baseDocx));

  // Pola 1: sama seperti file pelapor (XML m=8 fl=0x0808 dengan CRC valid, gambar m=0 fl=0x0808 dengan crc32=0 di CD & DD)
  const omittedCrcZip = buildCustomZip(
    baseEntries.map(([name, data]) => {
      const isMedia = name.startsWith("word/media/");
      return {
        name,
        data,
        method: isMedia ? 0 : 8,
        flags: 0x0808,
        ...(isMedia ? { centralCrc: 0, localCrc: 0, dataDescriptor: { crc: 0, signed: true } } : {}),
      };
    }),
  );
  const parsedOmitted = await readQuestionDocx(omittedCrcZip);
  assert.equal(parsedOmitted.length, 2);
  assert.equal(parsedOmitted[0].prompt.image.mime, "image/png");
  assert.equal(parsedOmitted[1].prompt.image.mime, "image/jpeg");

  // Pola 2: Central Directory crc32=0 namun Data Descriptor 12-byte tanpa signature membawa CRC asli
  const ddCrcZip = buildCustomZip(
    baseEntries.map(([name, data]) => {
      const isMedia = name.startsWith("word/media/");
      return {
        name,
        data,
        method: isMedia ? 0 : 8,
        flags: 0x0808,
        ...(isMedia ? { centralCrc: 0, localCrc: 0, dataDescriptor: { crc: crc32(data) >>> 0, signed: false } } : {}),
      };
    }),
  );
  const parsedDd = await readQuestionDocx(ddCrcZip);
  assert.equal(parsedDd.length, 2);

  // Jika Data Descriptor membawa CRC asli tetapi byte gambar rusak, impor tetap ditolak
  const badDdZip = buildCustomZip(
    baseEntries.map(([name, data]) => {
      const isMedia = name.startsWith("word/media/");
      if (!isMedia) return { name, data, method: 8, flags: 0x0808 };
      const realCrc = crc32(data) >>> 0;
      const mutated = Buffer.from(data);
      mutated[mutated.length - 1] ^= 1;
      return {
        name,
        data: mutated,
        method: 0,
        flags: 0x0808,
        centralCrc: 0,
        localCrc: 0,
        dataDescriptor: { crc: realCrc, signed: true },
      };
    }),
  );
  await assert.rejects(readQuestionDocx(badDdZip), /rusak/);

  // Entri DEFLATED tanpa Data Descriptor dengan crc32=0 di CD & LFH tetap ditolak
  const deflatedZeroCrc = buildCustomZip(
    baseEntries.map(([name, data]) => ({
      name,
      data,
      method: 8,
      flags: 0x0800,
      ...(name === "word/document.xml" ? { centralCrc: 0, localCrc: 0 } : {}),
    })),
  );
  await assert.rejects(readQuestionDocx(deflatedZeroCrc), /rusak/);

  // Central Directory crc32=0 namun Local File Header membawa CRC asli tetap diverifikasi
  const localHeaderFallbackBad = buildCustomZip(
    baseEntries.map(([name, data]) => {
      if (name !== "word/document.xml") return { name, data, method: 8, flags: 0x0800 };
      return {
        name,
        data: Buffer.from(strFromU8(data).replace("Soal gambar PNG", "Soal gambar XNG")),
        method: 8,
        flags: 0x0800,
        centralCrc: 0,
        localCrc: crc32(data) >>> 0,
        localSizesZero: false,
      };
    }),
  );
  await assert.rejects(readQuestionDocx(localHeaderFallbackBad), /rusak/);
});

test("penanda daftar yang diketik manual tidak digandakan dan paragraf kosong bernomor di akhir dibuang", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      wordParagraph("- Stay Hydrated: Drink water.", { numId: 93 }) +
      wordParagraph("1. Blend all ingredients.", { numId: 94 }) +
      wordParagraph("", { numId: 94 }),
    ));
    const numbering = strFromU8(entries["word/numbering.xml"]);
    const definitions = '<w:abstractNum w:abstractNumId="93"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="94"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="93"><w:abstractNumId w:val="93"/></w:num><w:num w:numId="94"><w:abstractNumId w:val="94"/></w:num>';
    entries["word/numbering.xml"] = strToU8(numbering.replace("</w:numbering>", `${definitions}</w:numbering>`));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(prompt.rich.content.map((block) => block.type), ["paragraph", "bulletList", "orderedList"]);
  const [bullets, ordered] = prompt.rich.content.slice(1);
  assert.equal(bullets.content.length, 1);
  assert.equal(bullets.content[0].content[0].content[0].text, "Stay Hydrated: Drink water.");
  assert.equal(ordered.content.length, 1);
  assert.equal(ordered.content[0].content[0].content[0].text, "Blend all ingredients.");
  assert.doesNotMatch(prompt.text, /- Stay|1\. Blend/);
});

test("paragraf daftar kosong di tengah atau sebelum paragraf biasa tidak menjadi butir kosong", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      wordParagraph("Stay Hydrated: Drink water.", { numId: 93 }) +
      wordParagraph("", { numId: 93 }) +
      wordParagraph("Which habit supports memory?") +
      wordParagraph("Wash the spinach.", { numId: 94 }) +
      wordParagraph("", { numId: 94 }) +
      wordParagraph("What is the correct order?"),
    ));
    const numbering = strFromU8(entries["word/numbering.xml"]);
    const definitions = '<w:abstractNum w:abstractNumId="93"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="94"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="93"><w:abstractNumId w:val="93"/></w:num><w:num w:numId="94"><w:abstractNumId w:val="94"/></w:num>';
    entries["word/numbering.xml"] = strToU8(numbering.replace("</w:numbering>", `${definitions}</w:numbering>`));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(prompt.rich.content.map((block) => block.type), ["paragraph", "bulletList", "paragraph", "orderedList", "paragraph"]);
  const bullets = prompt.rich.content[1];
  assert.equal(bullets.content.length, 1, "no empty bullet item");
  assert.equal(bullets.content[0].content[0].content[0].text, "Stay Hydrated: Drink water.");
  const ordered = prompt.rich.content[3];
  assert.equal(ordered.content.length, 1, "no empty numbered item");
  assert.equal(ordered.content[0].content[0].content[0].text, "Wash the spinach.");
});

function textMarks(node, out = []) {
  if (node.type === "text") out.push({ text: node.text, marks: (node.marks || []).map((mark) => mark.type) });
  for (const child of node.content || []) textMarks(child, out);
  return out;
}
function marksOfText(prompt, text) {
  const matches = textMarks(prompt.rich).filter((item) => item.text === text);
  assert.equal(matches.length, 1, `teks "${text}" muncul tepat sekali di isi soal`);
  return matches[0].marks;
}

test("format bold dan italic dari style paragraf dan style karakter Word ikut dibaca", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      '<w:p><w:pPr><w:pStyle w:val="JudulSoal"/></w:pPr><w:r><w:t>Judul tebal dari style</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:rStyle w:val="Miring"/></w:rPr><w:t>Miring dari style karakter</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="JudulSoal"/></w:pPr><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>Tidak tebal karena dinonaktifkan langsung</w:t></w:r></w:p>',
    ));
    const styles = strFromU8(entries["word/styles.xml"]);
    entries["word/styles.xml"] = strToU8(styles.replace("</w:styles>",
      '<w:style w:type="paragraph" w:styleId="JudulSoal"><w:name w:val="Judul Soal"/><w:rPr><w:b/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Miring"><w:name w:val="Miring"/><w:rPr><w:i/></w:rPr></w:style></w:styles>'));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "Judul tebal dari style"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Miring dari style karakter"), ["italic"]);
  assert.deepEqual(marksOfText(prompt, "Tidak tebal karena dinonaktifkan langsung"), []);
});

test("bCs dan iCs hanya berlaku untuk teks kompleks seperti Arab, bukan untuk teks Latin", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      '<w:p><w:r><w:rPr><w:bCs/></w:rPr><w:t>Latin tanpa b</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:bCs/><w:iCs/></w:rPr><w:t>كِتَابٌ جَدِيدٌ</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>قَلَمٌ طَوِيلٌ</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:b/><w:i/></w:rPr><w:t>Latin tebal miring</w:t></w:r></w:p>',
    ));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "Latin tanpa b"), []);
  assert.deepEqual(marksOfText(prompt, "كِتَابٌ جَدِيدٌ"), ["bold", "italic"]);
  assert.deepEqual(marksOfText(prompt, "قَلَمٌ طَوِيلٌ"), []);
  assert.deepEqual(marksOfText(prompt, "Latin tebal miring"), ["bold", "italic"]);
});

test("run dengan teks Latin dan Arab campuran dipecah dan tiap bagian memakai format yang benar", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      '<w:p><w:r><w:rPr><w:b/><w:bCs/></w:rPr><w:t xml:space="preserve">Soal tebal ورقة بيضاء</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Teks campur ورقة كبيرة</w:t></w:r></w:p>',
    ));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "Soal tebal ورقة بيضاء"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Teks campur "), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "ورقة كبيرة"), []);
});

test("bold dari paragraf dan karakter saling meniadakan (toggle), format langsung tetap mutlak", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      '<w:p><w:pPr><w:pStyle w:val="JudulTebal"/></w:pPr><w:r><w:t>Paragraf tebal saja</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="JudulTebal"/></w:pPr><w:r><w:rPr><w:rStyle w:val="TebalKarakter"/></w:rPr><w:t>Paragraf dan karakter tebal</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="JudulTebal"/></w:pPr><w:r><w:rPr><w:rStyle w:val="TebalKarakter"/><w:b/></w:rPr><w:t>Langsung tebal</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:rStyle w:val="TebalKarakter"/></w:rPr><w:t>Karakter tebal saja</w:t></w:r></w:p>',
    ));
    const styles = strFromU8(entries["word/styles.xml"]);
    entries["word/styles.xml"] = strToU8(styles.replace("</w:styles>",
      '<w:style w:type="paragraph" w:styleId="JudulTebal"><w:name w:val="Judul Tebal"/><w:rPr><w:b/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="TebalKarakter"><w:name w:val="Tebal Karakter"/><w:rPr><w:b/></w:rPr></w:style></w:styles>'));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "Paragraf tebal saja"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Paragraf dan karakter tebal"), []);
  assert.deepEqual(marksOfText(prompt, "Langsung tebal"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Karakter tebal saja"), ["bold"]);
});

test("baris pertama tabel memakai bold dari style tabel saat tblLook menyalakannya, baik dari atribut maupun nilai hex", async () => {
  const styledTable = (label, look) => `<w:tbl><w:tblPr><w:tblStyle w:val="TabelTebal"/>${look}</w:tblPr>` +
    `<w:tr><w:tc><w:p><w:r><w:t>Kepala-${label}</w:t></w:r></w:p></w:tc></w:tr>` +
    `<w:tr><w:tc><w:p><w:r><w:t>Badan-${label}</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;
  const tables = styledTable("A", '<w:tblLook w:firstRow="1" w:val="0000"/>') +
    styledTable("B", '<w:tblLook w:val="0020"/>') +
    styledTable("C", '<w:tblLook w:firstRow="0" w:val="0020"/>');
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml, tables));
    const styles = strFromU8(entries["word/styles.xml"]);
    entries["word/styles.xml"] = strToU8(styles.replace("</w:styles>",
      '<w:style w:type="table" w:styleId="TabelTebal"><w:name w:val="Tabel Tebal"/><w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr></w:tblStylePr></w:style></w:styles>'));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "Kepala-A"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Badan-A"), []);
  assert.deepEqual(marksOfText(prompt, "Kepala-B"), ["bold"]);
  assert.deepEqual(marksOfText(prompt, "Kepala-C"), []);
});

test("karakter netral seperti ZWJ di tengah kata Arab tidak memecah segmen kompleks", async () => {
  const altered = alterArchive((entries) => {
    const xml = strFromU8(entries["word/document.xml"]);
    entries["word/document.xml"] = strToU8(afterFirstPrompt(xml,
      '<w:p><w:r><w:rPr><w:bCs/><w:iCs/></w:rPr><w:t>كِتَابٌ\u200Dجَدِيدٌ</w:t></w:r></w:p>',
    ));
  });
  const prompt = (await readQuestionDocx(altered))[0].prompt;
  assert.deepEqual(marksOfText(prompt, "كِتَابٌ\u200Dجَدِيدٌ"), ["bold", "italic"]);
});

function promptImageFixture(xmlTransform) {
  const entries = unzipSync(fixture);
  const xml = strFromU8(entries["word/document.xml"]);
  const drawing = xml.match(/<w:r><w:drawing>.*?<\/w:drawing><\/w:r>/s)?.[0];
  assert.ok(drawing, "template has a drawing");
  const start = xml.indexOf("لَوْنُ");
  assert.notEqual(start, -1, "first prompt in template exists");
  const paragraphStart = Math.max(xml.lastIndexOf("<w:p>", start), xml.lastIndexOf("<w:p ", start));
  entries["word/document.xml"] = strToU8(xmlTransform(xml, paragraphStart, drawing));
  return Buffer.from(zipSync(entries));
}

test("gambar soal mengikuti posisinya di DOCX: di atas teks (indeks 0) atau di antara dua teks (teks-gambar-teks)", async () => {
  const before = (await readQuestionDocx(fixture))[0].prompt.rich.content.length;
  const imageAbove = promptImageFixture((xml, at, drawing) => `${xml.slice(0, at)}<w:p>${drawing}</w:p>${xml.slice(at)}`);
  const above = (await readQuestionDocx(imageAbove))[0].prompt;
  assert.ok(above.image, "gambar terbaca");
  assert.equal(above.imageIndex, 0);
  assert.equal(above.rich.content.length, before, "paragraf yang hanya berisi gambar tidak menambah paragraf kosong");

  const sandwich = promptImageFixture((xml, at, drawing) => `${xml.slice(0, at)}<w:p><w:r><w:t>Teks awal</w:t></w:r></w:p><w:p>${drawing}</w:p>${xml.slice(at)}`);
  const middle = (await readQuestionDocx(sandwich))[0].prompt;
  assert.ok(middle.image, "gambar terbaca");
  assert.equal(middle.imageIndex, 1, "gambar berada setelah paragraf 'Teks awal' dan sebelum teks soal");
  assert.equal(middle.rich.content[0].content[0].text, "Teks awal");
  assert.equal(middle.rich.content.length, before + 1);
});
