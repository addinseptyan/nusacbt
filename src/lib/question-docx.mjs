import { posix } from "node:path";
import { fromBufferPromise } from "yauzl";

import { normalizeQuestionImage, QUESTION_IMAGE_MAX_BYTES } from "./question-image.mjs";
import { convertOmml, OMML_NS } from "./question-math.mjs";
import { richToPlain, sanitizeRichDocument } from "./question-rich.mjs";
import { validateQuestionContent, validateQuestionDraft } from "./question-validation.mjs";
import { parseQuestionXml, xmlAttr, xmlChild, xmlChildren, xmlText } from "./question-xml.mjs";
import { resolveExpectedZipCrc32, verifyZipEntryCrc32 } from "./zip-crc.mjs";

export const MAX_DOCX_BYTES = 6 * 1024 * 1024;
export const MAX_DOCX_QUESTIONS = 100;
// Count each placement, including repeated references to the same Word image:
// previews and database rows contain a separate copy for every placement.
export const MAX_DOCX_TOTAL_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 512;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
// Keep the whole decompressed archive bounded, but let an oversized media part
// reach per-question image validation so it can be reported in the preview.
const MAX_ENTRY_BYTES = MAX_EXPANDED_BYTES;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const V = "urn:schemas-microsoft-com:vml";
const MC = "http://schemas.openxmlformats.org/markup-compatibility/2006";
const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";

export class QuestionDocxError extends Error {}
function fail(message) { throw new QuestionDocxError(message); }
function is(node, local, ns = W) { return node?.local === local && node?.uri === ns; }
function child(node, local, ns = W) { return xmlChild(node, local, ns); }
function children(node, local, ns = W) { return xmlChildren(node, local, ns); }
function val(node) { return node ? xmlAttr(node, "val", W) : undefined; }
function isOn(node) { const value = val(node); return Boolean(node) && !["false", "0", "off", "none"].includes(value || ""); }
function xmlFrom(bytes) {
  if (!bytes) fail("Struktur Word tidak lengkap. Gunakan template NusaCBT.");
  try { return parseQuestionXml(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch { fail("XML dokumen Word tidak valid atau terlalu kompleks."); }
}

/** ZIP is read in memory only, with size, CRC, duplicates and path checks. */
async function readArchive(input) {
  if (!Buffer.isBuffer(input) || !input.length || input.length > MAX_DOCX_BYTES) fail("File Word harus lebih dari 0 dan maksimal 6 MiB.");
  let zip;
  try { zip = await fromBufferPromise(input, { strictFileNames: true, validateEntrySizes: true }); }
  catch { fail("File bukan .docx yang valid, rusak, atau dilindungi kata sandi."); }
  const contents = new Map();
  const names = new Set();
  let expanded = 0;
  try {
    if (zip.entryCount > MAX_ENTRIES) fail("Isi dokumen terlalu kompleks.");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      const lowered = name.toLowerCase();
      if (!name || name.length > 250 || name.includes("\0") || name.includes("\\") || name.startsWith("/") || name.split("/").some((x) => x === ".." || x === ".") || names.has(lowered) || entry.isEncrypted() || !entry.canDecodeFileData()) fail("Isi dokumen memiliki nama, enkripsi, atau entri ganda yang tidak didukung.");
      names.add(lowered);
      if (/^word\/(?:vbaproject\.bin|embeddings\/|activex\/)/i.test(name)) fail("Dokumen dengan makro atau objek tertanam tidak didukung.");
      if (entry.uncompressedSize > MAX_ENTRY_BYTES || expanded + entry.uncompressedSize > MAX_EXPANDED_BYTES) fail("Isi dokumen terlalu besar setelah dibuka.");
      const stream = await zip.openReadStreamPromise(entry);
      const chunks = [];
      let size = 0;
      for await (const chunk of stream) {
        const bytes = Buffer.from(chunk); size += bytes.length;
        if (size > entry.uncompressedSize || size > MAX_ENTRY_BYTES || expanded + size > MAX_EXPANDED_BYTES) { stream.destroy(); fail("Isi dokumen terlalu besar setelah dibuka."); }
        chunks.push(bytes);
      }
      if (size !== entry.uncompressedSize) fail("Isi dokumen tidak lengkap atau rusak.");
      const data = Buffer.concat(chunks, size);
      const expectedCrc = await resolveExpectedZipCrc32(zip, input, entry);
      if (!verifyZipEntryCrc32(data, expectedCrc)) fail("Isi dokumen tidak lengkap atau rusak.");
      expanded += size;
      contents.set(name, data);
    }
  } catch (error) {
    if (error instanceof QuestionDocxError) throw error;
    fail("File Word tidak dapat dibaca atau arsipnya rusak.");
  } finally { zip.close(); }
  return contents;
}

function imageRelationships(archive) {
  const result = new Map();
  const relBytes = archive.get("word/_rels/document.xml.rels");
  if (!relBytes) return result;
  const root = xmlFrom(relBytes);
  if (!is(root, "Relationships", PKG_REL)) fail("Relasi dokumen Word tidak valid.");
  for (const rel of children(root, "Relationship", PKG_REL)) {
    const id = xmlAttr(rel, "Id", "");
    const type = xmlAttr(rel, "Type", "") || "";
    const target = xmlAttr(rel, "Target", "");
    const mode = xmlAttr(rel, "TargetMode", "");
    if (!id || result.has(id)) fail("Relasi dokumen Word tidak valid atau ganda.");
    if (!type.endsWith("/image")) continue;
    if (mode && mode.toLowerCase() !== "internal") { result.set(id, null); continue; }
    if (!target || target.length > 200 || target.includes("\\") || /[:?#%\0]/.test(target) || target.split("/").some((x) => x === ".." || x === ".")) fail("Alamat gambar dalam Word tidak didukung.");
    const path = posix.normalize(target.startsWith("/") ? target.slice(1) : `word/${target}`);
    if (!path.startsWith("word/media/") || path.endsWith("/")) fail("Alamat gambar dalam Word tidak didukung.");
    result.set(id, path);
  }
  return result;
}

function descendants(node, predicate) {
  const result = [];
  const visit = (current) => {
    for (const item of current.children) {
      if (typeof item === "string") continue;
      if (predicate(item)) result.push(item);
      visit(item);
    }
  };
  visit(node);
  return result;
}
function simpleText(node) {
  return descendants(node, (part) => is(part, "t")).map(xmlText).join("").trim();
}
function hasAnyCellContent(node) {
  return descendants(node, (part) => (is(part, "t") && Boolean(xmlText(part).trim())) || is(part, "oMath", OMML_NS) || is(part, "oMathPara", OMML_NS) || is(part, "drawing") || is(part, "pict") || is(part, "object") || is(part, "tbl")).length > 0;
}
function cellSpan(cell) {
  const pr = child(cell, "tcPr");
  const raw = val(pr && child(pr, "gridSpan"));
  if (raw === undefined) return 1;
  if (!/^[1-9]\d?$/.test(raw) || Number(raw) > 12) fail("Penggabungan kolom tabel tidak didukung.");
  return Number(raw);
}
function mergeValue(cell) {
  const pr = child(cell, "tcPr");
  const merge = pr && child(pr, "vMerge");
  if (!merge) return null;
  const v = val(merge) || "continue";
  if (v !== "restart" && v !== "continue") fail("Penggabungan baris tabel tidak didukung.");
  return v;
}
function cellsOf(row) {
  const pr = child(row, "trPr");
  if (pr && ["gridBefore", "gridAfter"].some((kind) => Number(val(child(pr, kind)) || "0") !== 0)) fail("Susunan tabel Word tidak didukung.");
  // Do not filter out wrapped cells, tracked revisions, or unfamiliar row
  // objects: doing so could silently lose a question or part of a table.
  for (const item of row.children) {
    if (typeof item === "string") { if (item.trim()) fail("Susunan sel pada tabel Word tidak didukung."); continue; }
    if (item.uri !== W || !["trPr", "tblPrEx", "tc", "proofErr", "bookmarkStart", "bookmarkEnd"].includes(item.local)) fail("Isi tabel Word mengandung elemen yang belum didukung.");
  }
  return children(row, "tc");
}

function checkTableStructure(table) {
  for (const item of table.children) {
    if (typeof item === "string") { if (item.trim()) fail("Susunan tabel Word tidak didukung."); continue; }
    if (item.uri !== W || !["tblPr", "tblGrid", "tr", "proofErr", "bookmarkStart", "bookmarkEnd"].includes(item.local)) fail("Tabel Word mengandung baris atau elemen yang belum didukung.");
  }
}

// Metadata columns must be plain text, not hidden equations, pictures or
// nested tables that would otherwise be silently ignored by simpleText().
function metadataText(cell, resolveList) {
  let text = "";
  const visit = (node) => {
    if (is(node, "p") && resolveList?.(node)) fail("Kolom No, Jenis, atau Jawaban hanya boleh berisi teks biasa.");
    if (is(node, "t")) {
      if (node.children.some((item) => typeof item !== "string")) fail("Teks metadata Word tidak valid.");
      text += xmlText(node); return;
    }
    if (is(node, "tab") || is(node, "br") || is(node, "cr")) { text += " "; return; }
    if (node.uri === W && ["tcPr", "pPr", "rPr", "proofErr", "bookmarkStart", "bookmarkEnd", "commentRangeStart", "commentRangeEnd", "commentReference", "lastRenderedPageBreak", "noProof"].includes(node.local)) return;
    if (node.uri !== W || !["tc", "p", "r"].includes(node.local)) fail("Kolom No, Jenis, atau Jawaban hanya boleh berisi teks biasa.");
    for (const item of node.children) {
      if (typeof item === "string") { if (item.trim()) fail("Kolom No, Jenis, atau Jawaban tidak valid."); }
      else visit(item);
    }
  };
  visit(cell);
  return text.trim();
}
function unsignedWordNumber(raw, label, max = Number.MAX_SAFE_INTEGER) {
  if (typeof raw !== "string" || !/^\d{1,16}$/.test(raw)) fail(`${label} Word tidak valid.`);
  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number > max) fail(`${label} Word tidak valid.`);
  return number;
}
function numberAttribute(node, name, label, max = Number.MAX_SAFE_INTEGER) {
  return unsignedWordNumber(xmlAttr(node, name, W), label, max);
}
function numberValue(node, label, max = Number.MAX_SAFE_INTEGER) {
  return unsignedWordNumber(val(node), label, max);
}
function readNumberProperties(properties, label) {
  if (!properties) return null;
  const numPr = child(properties, "numPr");
  if (!numPr) return null;
  for (const item of numPr.children) {
    if (typeof item === "string") { if (item.trim()) fail(`${label} Word tidak valid.`); continue; }
    if (item.uri !== W || !["ilvl", "numId"].includes(item.local)) fail(`${label} Word mengandung properti daftar yang belum didukung.`);
  }
  const numId = child(numPr, "numId");
  const level = child(numPr, "ilvl");
  return {
    numId: numId ? numberValue(numId, `${label} numId`) : undefined,
    level: level ? numberValue(level, `${label} ilvl`, 8) : undefined,
  };
}
function readStyleNumbering(archive) {
  const styles = new Map();
  const bytes = archive.get("word/styles.xml");
  if (!bytes) return styles;
  const root = xmlFrom(bytes);
  if (!is(root, "styles")) fail("Daftar style Word tidak valid.");
  for (const style of children(root, "style")) {
    const styleId = xmlAttr(style, "styleId", W);
    if (!styleId || styles.has(styleId)) fail("Daftar style Word tidak valid atau memiliki ID ganda.");
    const type = val(child(style, "type"));
    const paragraphStyle = !type || type === "paragraph";
    const pPr = paragraphStyle ? child(style, "pPr") : null;
    styles.set(styleId, {
      basedOn: paragraphStyle ? val(child(style, "basedOn")) : undefined,
      numbering: readNumberProperties(pPr, "Style daftar"),
    });
  }
  return styles;
}
function readNumberingDefinitions(archive) {
  const numbering = { abstract: new Map(), nums: new Map() };
  const bytes = archive.get("word/numbering.xml");
  if (!bytes) return numbering;
  const root = xmlFrom(bytes);
  if (!is(root, "numbering")) fail("Definisi daftar otomatis Word tidak valid.");
  for (const definition of children(root, "abstractNum")) {
    const id = String(numberAttribute(definition, "abstractNumId", "abstractNumId daftar"));
    if (numbering.abstract.has(id)) fail("Definisi daftar otomatis Word memiliki ID ganda.");
    const levels = new Map();
    for (const level of children(definition, "lvl")) {
      const ilvl = numberAttribute(level, "ilvl", "ilvl daftar", 8);
      if (levels.has(ilvl)) fail("Definisi level daftar otomatis Word memiliki ID ganda.");
      levels.set(ilvl, level);
    }
    numbering.abstract.set(id, levels);
  }
  for (const definition of children(root, "num")) {
    const id = String(numberAttribute(definition, "numId", "numId daftar"));
    if (numbering.nums.has(id)) fail("Definisi nomor otomatis Word memiliki ID ganda.");
    const abstractId = child(definition, "abstractNumId");
    const overrides = new Map();
    for (const item of children(definition, "lvlOverride")) {
      const ilvl = numberAttribute(item, "ilvl", "ilvl daftar", 8);
      if (overrides.has(ilvl)) fail("Override level daftar otomatis Word memiliki ID ganda.");
      overrides.set(ilvl, {
        level: child(item, "lvl"),
        start: child(item, "startOverride"),
      });
    }
    numbering.nums.set(id, { abstractId, overrides });
  }
  return numbering;
}
function createWordListResolver(archive) {
  let styles;
  let numbering;
  const styleCache = new Map();
  function styleNumbering(styleId, visiting = new Set()) {
    if (styleCache.has(styleId)) return styleCache.get(styleId);
    const style = styles.get(styleId);
    if (!style) return {};
    if (visiting.has(styleId)) fail("Style daftar Word memiliki pewarisan berulang.");
    const next = new Set(visiting);
    next.add(styleId);
    const inherited = style.basedOn ? styleNumbering(style.basedOn, next) : {};
    const own = style.numbering;
    const resolved = own ? {
      numId: own.numId === undefined ? inherited.numId : own.numId,
      level: own.level === undefined ? inherited.level : own.level,
    } : inherited;
    styleCache.set(styleId, resolved);
    return resolved;
  }
  function listDefinition(numId, level) {
    if (!numbering) numbering = readNumberingDefinitions(archive);
    const num = numbering.nums.get(numId);
    if (!num || !num.abstractId) fail("Definisi daftar otomatis Word tidak ditemukan.");
    const abstractId = String(numberValue(num.abstractId, "abstractNumId daftar"));
    const abstractLevels = numbering.abstract.get(abstractId);
    const override = num.overrides.get(level);
    const baseLevel = abstractLevels?.get(level);
    const levelNode = override?.level || baseLevel;
    if (!levelNode) fail("Level daftar otomatis Word tidak memiliki definisi yang didukung.");
    const format = val(child(levelNode, "numFmt")) || val(child(baseLevel, "numFmt"));
    const type = format === "bullet" ? "bulletList" : format === "decimal" ? "orderedList" : null;
    if (!type) fail(`Format daftar otomatis Word “${format || "tidak diketahui"}” belum didukung.`);
    const startOverride = override?.start;
    const levelStart = child(levelNode, "start") || child(baseLevel, "start");
    const start = startOverride
      ? numberValue(startOverride, "startOverride daftar", 9999)
      : levelStart ? numberValue(levelStart, "start daftar", 9999) : 1;
    if (start < 1) fail("Nomor awal daftar otomatis Word harus minimal 1.");
    return { type, start };
  }
  return (paragraph) => {
    const pPr = child(paragraph, "pPr");
    const direct = readNumberProperties(pPr, "Properti daftar paragraf");
    const style = pPr ? child(pPr, "pStyle") : undefined;
    let inherited = {};
    if (style) {
      const styleId = val(style);
      if (styleId === undefined || !styleId) fail("Referensi style daftar Word tidak valid.");
      if (!styles) styles = readStyleNumbering(archive);
      inherited = styleNumbering(styleId);
    }
    const numId = direct?.numId ?? inherited.numId;
    const level = direct?.level ?? inherited.level ?? 0;
    if (numId === 0) return null;
    if (numId === undefined) {
      if (direct) fail("Daftar otomatis Word tidak memiliki ID definisi.");
      return null;
    }
    const definition = listDefinition(String(numId), level);
    return { numId: String(numId), level, ...definition };
  };
}
function paragraphAttrs(paragraph, resolveList) {
  const pr = child(paragraph, "pPr");
  const alignValue = val(pr && child(pr, "jc"));
  const textAlign = alignValue === "center" ? "center" : ["right", "end"].includes(alignValue || "") ? "right" : ["left", "start"].includes(alignValue || "") ? "left" : null;
  const dir = pr && isOn(child(pr, "bidi")) ? "rtl" : "auto";
  return { attrs: { dir, textAlign }, list: resolveList(paragraph) };
}
// Word memakai b/i untuk teks non-kompleks dan bCs/iCs untuk teks kompleks (Arab, Ibrani, Thai, Indic, dan sejenisnya).
const COMPLEX_SCRIPT_CHAR = /[\u0590-\u08FF\u0900-\u0DFF\u0E00-\u0EFF\u1000-\u109F\u1780-\u17FF\uFB1D-\uFDFF\uFE70-\uFEFF\u061C\u200F]/u;
// Huruf non-kompleks dan LRM berskrip Latin. Karakter lain (spasi, tanda baca, angka Latin, tanda gabung, format) netral.
const LATIN_STRONG_CHAR = /[\p{L}\u200E]/u;
// Properti toggle (ECMA-376 §17.7.3): di antara tingkat style di-XOR, format langsung bersifat absolut.
const TOGGLE_PROPERTIES = ["b", "bCs", "i", "iCs"];
const CELL_SITES = new WeakMap();

function isOnValue(value) { return !["false", "0", "off", "none"].includes(value); }

/** Properti yang diatur langsung pada elemen rPr; properti yang tidak ada tidak dimasukkan. */
function readRunProperties(rPr) {
  const props = {};
  if (!rPr) return props;
  for (const name of ["b", "bCs", "i", "iCs", "u", "rtl", "cs"]) {
    const node = child(rPr, name);
    if (node) props[name] = isOn(node);
  }
  const vertical = child(rPr, "vertAlign");
  if (vertical) props.vert = val(vertical) || "baseline";
  return props;
}

function scriptOf(char) {
  if (COMPLEX_SCRIPT_CHAR.test(char)) return "complex";
  if (LATIN_STRONG_CHAR.test(char)) return "latin";
  return null;
}

/**
 * Memecah teks menjadi segmen Latin dan kompleks. Karakter netral mengikuti karakter kuat
 * sebelumnya; di awal teks, mengikuti karakter kuat pertama.
 */
function splitByScript(text) {
  const chars = [...text];
  const resolved = [];
  let previous = null;
  for (const char of chars) {
    const script = scriptOf(char);
    if (script) previous = script;
    resolved.push(script ?? previous);
  }
  const firstStrong = resolved.find(Boolean) ?? "latin";
  const segments = [];
  chars.forEach((char, index) => {
    const complex = (resolved[index] ?? firstStrong) === "complex";
    const last = segments[segments.length - 1];
    if (last && last.complex === complex) last.text += char;
    else segments.push({ text: char, complex });
  });
  return segments;
}

function marksFor(props, complex) {
  const marks = [];
  if (complex ? props.bCs : props.b) marks.push({ type: "bold" });
  if (complex ? props.iCs : props.i) marks.push({ type: "italic" });
  if (props.u) marks.push({ type: "underline" });
  if (props.vert === "subscript" || props.vert === "superscript") marks.push({ type: props.vert });
  return marks;
}

function tableLook(look) {
  const bits = parseInt(val(look) || "0", 16) || 0;
  const flag = (name, bit) => {
    const explicit = look ? xmlAttr(look, name, W) : undefined;
    return explicit !== undefined ? isOnValue(explicit) : (bits & bit) !== 0;
  };
  return {
    firstRow: flag("firstRow", 0x0020),
    lastRow: flag("lastRow", 0x0040),
    firstColumn: flag("firstColumn", 0x0080),
    lastColumn: flag("lastColumn", 0x0100),
  };
}

/** Menandai setiap sel dengan style tabelnya dan posisinya (baris/kolom pertama atau terakhir). */
function annotateTableCells(table) {
  const tblPr = child(table, "tblPr");
  const tableStyle = (tblPr && val(child(tblPr, "tblStyle"))) || null;
  const look = tableLook(tblPr ? child(tblPr, "tblLook") : null);
  const rows = children(table, "tr");
  const width = rows.length ? cellsOf(rows[0]).reduce((sum, cell) => sum + cellSpan(cell), 0) : 0;
  rows.forEach((row, rowIndex) => {
    let col = 0;
    for (const cell of cellsOf(row)) {
      const span = cellSpan(cell);
      CELL_SITES.set(cell, {
        tableStyle,
        look,
        isFirstRow: rowIndex === 0,
        isLastRow: rowIndex === rows.length - 1,
        isFirstCol: col === 0,
        isLastCol: col + span === width,
      });
      col += span;
    }
  });
}

/** Kondisi tblStylePr yang berlaku untuk sel, dari yang paling rendah prioritasnya ke yang paling tinggi. */
function applicableConditionals(site) {
  const { look, isFirstRow, isLastRow, isFirstCol, isLastCol } = site;
  const firstRow = look.firstRow && isFirstRow;
  const lastRow = look.lastRow && isLastRow;
  const firstCol = look.firstColumn && isFirstCol;
  const lastCol = look.lastColumn && isLastCol;
  const types = ["wholeTable"];
  if (lastCol) types.push("lastCol");
  if (firstCol) types.push("firstCol");
  if (lastRow) types.push("lastRow");
  if (lastRow && lastCol) types.push("seCell");
  if (lastRow && firstCol) types.push("swCell");
  if (firstRow) types.push("firstRow");
  if (firstRow && lastCol) types.push("neCell");
  if (firstRow && firstCol) types.push("nwCell");
  return types;
}

/** Nilai dari satu style dan rantai basedOn-nya; style yang paling dekat menang (ECMA-376 §17.7.1). */
function styleOpinion(styles, styleId, prop, condition = null) {
  const seen = new Set();
  let id = styleId;
  while (id && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    if (!style) return undefined;
    const source = condition ? style.conditional.get(condition) ?? {} : style.props;
    if (source[prop] !== undefined) return source[prop];
    id = style.basedOn;
  }
  return undefined;
}

/** Toggle (ECMA-376 §17.7.3): tingkat style di-XOR. Jika docDefaults menyala, hanya tingkat yang mematikan dihitung (MS-OI29500 17.7.3a). */
function toggleValue(layers, defaultOn) {
  if (defaultOn) return layers.filter((value) => value === false).length % 2 === 0;
  return layers.filter((value) => value === true).length % 2 === 1;
}

/**
 * Menentukan format run sesuai urutan Word: docDefaults, style tabel, style paragraf (dengan basedOn),
 * style karakter (rStyle), lalu format langsung pada rPr. Hanya properti yang dibaca parser yang diurus.
 */
function createWordRunFormatter(archive) {
  let loaded = null;
  function load() {
    if (loaded) return loaded;
    loaded = { defaults: {}, styles: new Map(), defaultParagraph: null, defaultCharacter: null };
    const bytes = archive.get("word/styles.xml");
    if (!bytes) return loaded;
    const root = xmlFrom(bytes);
    if (!is(root, "styles")) fail("Daftar style Word tidak valid.");
    const docDefaults = child(root, "docDefaults");
    const rPrDefault = docDefaults ? child(docDefaults, "rPrDefault") : null;
    loaded.defaults = readRunProperties(rPrDefault ? child(rPrDefault, "rPr") : null);
    for (const style of children(root, "style")) {
      const id = xmlAttr(style, "styleId", W);
      if (!id || loaded.styles.has(id)) continue;
      const type = val(child(style, "type")) || "paragraph";
      const conditional = new Map();
      for (const part of children(style, "tblStylePr")) {
        const condition = xmlAttr(part, "type", W);
        if (condition && !conditional.has(condition)) conditional.set(condition, readRunProperties(child(part, "rPr")));
      }
      loaded.styles.set(id, { basedOn: val(child(style, "basedOn")) || null, props: readRunProperties(child(style, "rPr")), conditional });
      if (xmlAttr(style, "default", W) === "1") {
        if (type === "paragraph") loaded.defaultParagraph = id;
        if (type === "character") loaded.defaultCharacter = id;
      }
    }
    return loaded;
  }
  function tableOpinion(site, prop) {
    if (!site?.tableStyle) return undefined;
    const state = load();
    let value = styleOpinion(state.styles, site.tableStyle, prop);
    for (const condition of applicableConditionals(site)) {
      const conditional = styleOpinion(state.styles, site.tableStyle, prop, condition);
      if (conditional !== undefined) value = conditional;
    }
    return value;
  }
  function paragraphOpinion(paragraph, prop) {
    const state = load();
    const pPr = child(paragraph, "pPr");
    const styleId = (pPr && val(child(pPr, "pStyle"))) || state.defaultParagraph;
    return styleOpinion(state.styles, styleId, prop);
  }
  function characterOpinion(rPr, prop) {
    const state = load();
    const styleId = (rPr && val(child(rPr, "rStyle"))) || state.defaultCharacter;
    return styleOpinion(state.styles, styleId, prop);
  }
  return {
    resolveRun(paragraph, site, run) {
      const state = load();
      const rPr = child(run, "rPr");
      const direct = readRunProperties(rPr);
      const result = {};
      for (const prop of TOGGLE_PROPERTIES) {
        if (direct[prop] !== undefined) {
          result[prop] = direct[prop];
          continue;
        }
        const layers = [tableOpinion(site, prop), paragraphOpinion(paragraph, prop), characterOpinion(rPr, prop)];
        result[prop] = toggleValue(layers, state.defaults[prop] === true);
      }
      for (const prop of ["u", "rtl", "cs", "vert"]) {
        const value = [direct[prop], characterOpinion(rPr, prop), paragraphOpinion(paragraph, prop), tableOpinion(site, prop), state.defaults[prop]].find((item) => item !== undefined);
        if (value !== undefined) result[prop] = value;
      }
      return result;
    },
  };
}

function drawingReference(node, images, inTable) {
  const drawing = descendants(node, (item) => is(item, "blip", A) || is(item, "imagedata", V));
  if (drawing.length !== 1) fail("Gambar Word tidak dapat dibaca; gunakan PNG/JPEG biasa.");
  if (xmlAttr(drawing[0], "link", R)) fail("Gambar tertaut dari luar dokumen tidak didukung.");
  const ref = xmlAttr(drawing[0], "embed", R) || xmlAttr(drawing[0], "id", R);
  if (!ref) fail("Gambar Word tidak memiliki relasi yang valid.");
  if (inTable) fail("Gambar di dalam tabel isi soal belum didukung. Letakkan gambar setelah tabel atau unggah manual.");
  images.push({ ref, inTable });
  if (images.length > 1) fail("Maksimal satu gambar per isi soal atau pilihan jawaban.");
}

function parseParagraph(paragraph, images, inTable, resolveList, site = null) {
  const content = [];
  const imagesBefore = images.length;
  const addText = (text, marks) => {
    if (!text) return;
    if (!text.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text)) fail("Teks Word mengandung karakter kontrol yang tidak didukung.");
    // Teks bermark sama yang bersebelahan digabung, seperti editor rich text menyimpannya; ini menjaga struktur tetap kanonik.
    const last = content[content.length - 1];
    if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(marks)) {
      last.text += text;
      return;
    }
    content.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
  };
  const format = resolveList?.runFormat;
  // Properti run berlaku per karakter: teks kompleks memakai bCs/iCs, teks lain memakai b/i.
  const addRunText = (text, props) => {
    if (!text) return;
    const forced = Boolean(props.rtl || props.cs);
    for (const segment of splitByScript(text)) addText(segment.text, marksFor(props, forced || segment.complex));
  };
  const parseInline = (node, props = {}) => {
    if (is(node, "r")) {
      const nextProps = format ? format.resolveRun(paragraph, site, node) : props;
      for (const item of node.children) if (typeof item !== "string") parseInline(item, nextProps);
    } else if (is(node, "t")) {
      if (node.children.some((item) => typeof item !== "string")) fail("Teks Word mengandung struktur yang tidak valid.");
      addRunText(xmlText(node), props);
    }
    else if (is(node, "tab")) addRunText("\t", props);
    else if (is(node, "br") || is(node, "cr")) content.push({ type: "hardBreak" });
    else if (is(node, "noBreakHyphen")) addRunText("‑", props);
    else if (is(node, "softHyphen")) addRunText("\u00ad", props);
    else if (is(node, "oMath", OMML_NS) || is(node, "oMathPara", OMML_NS)) {
      try { content.push({ type: "mathFormula", attrs: { formula: convertOmml(node) } }); }
      catch { fail("Rumus Equation Word mengandung bentuk yang belum didukung; periksa pecahan, akar, atau pangkat dan coba lagi."); }
    } else if (is(node, "drawing") || is(node, "pict")) drawingReference(node, images, inTable);
    else if (is(node, "hyperlink") || is(node, "smartTag")) {
      if (is(node, "hyperlink") && xmlAttr(node, "id", R)) fail("Tautan dalam isi soal belum didukung. Hapus tautan dan coba lagi.");
      for (const item of node.children) if (typeof item !== "string") parseInline(item, props);
    } else if (is(node, "AlternateContent", MC)) {
      const selected = child(node, "Choice", MC) || child(node, "Fallback", MC);
      if (!selected) fail("Isi alternatif Word tidak didukung.");
      for (const item of selected.children) if (typeof item !== "string") parseInline(item, props);
    } else if (is(node, "sdt")) {
      const inner = child(node, "sdtContent");
      if (!inner) fail("Kontrol isi Word tidak didukung.");
      for (const item of inner.children) if (typeof item !== "string") parseInline(item, props);
    } else if (node.uri === W && ["pPr", "rPr", "proofErr", "bookmarkStart", "bookmarkEnd", "lastRenderedPageBreak", "commentRangeStart", "commentRangeEnd", "commentReference", "noProof"].includes(node.local)) {
      return;
    } else fail("Isi Word mengandung objek, revisi, atau elemen yang belum didukung. Sederhanakan dokumen dan coba lagi.");
  };
  for (const item of paragraph.children) if (typeof item !== "string") parseInline(item);
  const paragraphInfo = paragraphAttrs(paragraph, resolveList);
  // Word already draws the list marker; a marker typed at the start of the text would show twice.
  if (paragraphInfo.list) stripTypedListMarker(content);
  return {
    node: { type: "paragraph", attrs: paragraphInfo.attrs, ...(content.length ? { content } : {}) },
    list: paragraphInfo.list,
    empty: content.length === 0 && images.length === imagesBefore,
  };
}

const TYPED_LIST_MARKER = /^\s*(?:[-–•*]|\d{1,3}[.)])\s+/;
function stripTypedListMarker(content) {
  while (content.length && content[0].type === "text") {
    const match = TYPED_LIST_MARKER.exec(content[0].text);
    if (!match) return;
    content[0].text = content[0].text.slice(match[0].length);
    if (content[0].text) return;
    content.shift();
  }
}

function listNode(type, start) {
  if (type === "orderedList") {
    if (!Number.isInteger(start) || start < 1 || start > 9999) fail("Nomor awal daftar otomatis Word melampaui batas editor.");
    return { type, attrs: { start }, content: [] };
  }
  return { type, content: [] };
}
function groupWordLists(entries) {
  const blocks = [];
  const numberCounters = new Map();
  let active = null;
  const newList = (spec, start) => listNode(spec.type, start);
  for (const entry of entries) {
    const spec = entry.list;
    if (!spec) {
      blocks.push(entry.node);
      active = null;
      continue;
    }

    // Word continues the same numId after an ordinary paragraph, while a new
    // numId starts a new sequence. Deeper levels restart when their parent has
    // a new item, matching the default numbering behavior supported by lists.
    for (const key of numberCounters.keys()) {
      const [numId, level] = key.split(":");
      if (numId === spec.numId && Number(level) > spec.level) numberCounters.delete(key);
    }
    const counterKey = `${spec.numId}:${spec.level}`;
    const start = spec.type === "orderedList" ? (numberCounters.get(counterKey) ?? spec.start) : undefined;
    if (start !== undefined) numberCounters.set(counterKey, start + 1);

    if (!active || active.numId !== spec.numId || spec.level < active.rootLevel) {
      const root = newList(spec, start);
      blocks.push(root);
      active = { numId: spec.numId, rootLevel: spec.level, frames: [{ level: spec.level, node: root, lastItem: null }] };
    } else {
      const last = active.frames[active.frames.length - 1];
      if (spec.level > last.level) {
        if (spec.level !== last.level + 1) fail("Tingkat daftar otomatis Word melompat dan tidak dapat disimpan dengan aman.");
        if (!last.lastItem) fail("Daftar bertingkat Word tidak memiliki butir induk.");
        const nested = newList(spec, start);
        last.lastItem.content.push(nested);
        active.frames.push({ level: spec.level, node: nested, lastItem: null });
      } else {
        const frameIndex = active.frames.findIndex((frame) => frame.level === spec.level);
        if (frameIndex < 0) {
          const root = newList(spec, start);
          blocks.push(root);
          active = { numId: spec.numId, rootLevel: spec.level, frames: [{ level: spec.level, node: root, lastItem: null }] };
        } else {
          active.frames.length = frameIndex + 1;
          if (active.frames[frameIndex].node.type !== spec.type) fail("Jenis daftar otomatis Word berubah pada level yang sama.");
        }
      }
    }

    const frame = active.frames[active.frames.length - 1];
    const item = { type: "listItem", content: [entry.node] };
    frame.node.content.push(item);
    frame.lastItem = item;
  }
  return blocks;
}
/** Penanda posisi gambar: ditaruh setelah blok yang memuatnya, lalu dilepas oleh splitImageAnchors. */
const IMAGE_ANCHOR = Object.freeze({ type: "imageAnchor" });

function parseBlockSequence(parts, images, inTable, resolveList, site = null) {
  const entries = [];
  for (const part of parts) {
    if (typeof part === "string" || is(part, "tcPr")) continue;
    const imagesBefore = images.length;
    if (is(part, "p")) {
      const entry = parseParagraph(part, images, inTable, resolveList, site);
      // Paragraf yang hanya berisi gambar tidak punya teks; gambarnya saja yang dicatat, tanpa paragraf kosong di isi soal.
      const imageOnly = images.length > imagesBefore && !entry.list && entry.node.content === undefined;
      if (imageOnly) entries.push({ node: null, list: null, empty: false, imageOnly: true });
      else entries.push(entry);
    } else if (is(part, "tbl")) {
      if (inTable) fail("Tabel di dalam tabel isi soal belum didukung.");
      entries.push({ node: parseInnerTable(part, images, resolveList), list: null });
    } else fail("Isi sel Word mengandung elemen yang belum didukung.");
    if (images.length > imagesBefore) entries.push({ node: IMAGE_ANCHOR, list: null, empty: false });
  }
  // A list paragraph with no text or image is a Word artifact (Enter pressed on an empty item); drop it wherever it sits.
  const blocks = groupWordLists(entries.filter((entry) => !(entry.list && entry.empty) && !entry.imageOnly));
  return blocks;
}

/** Lepas penanda gambar dan kembalikan jumlah blok sebelum gambar (null bila tidak ada gambar). */
function splitImageAnchors(blocks) {
  const content = [];
  let imageIndex = null;
  for (const block of blocks) {
    if (block === IMAGE_ANCHOR) { imageIndex ??= content.length; continue; }
    content.push(block);
  }
  return { blocks: content, imageIndex };
}

function parseInnerTable(table, images, resolveList) {
  checkTableStructure(table);
  annotateTableCells(table);
  const rows = children(table, "tr");
  if (!rows.length || rows.length > 30) fail("Tabel dalam isi soal maksimal 30 baris.");
  const result = [];
  let active = new Map();
  let expectedWidth = null;
  for (const row of rows) {
    const next = new Map();
    const output = [];
    let col = 0;
    const cells = cellsOf(row);
    if (!cells.length) fail("Tabel isi soal kosong atau tidak valid.");
    for (const cell of cells) {
      const span = cellSpan(cell);
      const merge = mergeValue(cell);
      if (col + span > 12) fail("Tabel dalam isi soal maksimal 12 kolom.");
      if (merge === "continue") {
        const prior = active.get(col);
        if (!prior || prior.attrs.colspan !== span || hasAnyCellContent(cell)) fail("Penggabungan sel tabel isi soal tidak valid.");
        prior.attrs.rowspan++;
        for (let k = col; k < col + span; k++) next.set(k, prior);
      } else {
        const { blocks } = splitImageAnchors(parseBlockSequence(cell.children, images, true, resolveList, CELL_SITES.get(cell)));
        if (!blocks.length) blocks.push({ type: "paragraph" });
        if (blocks[0].type !== "paragraph") blocks.unshift({ type: "paragraph" });
        const item = { type: "tableCell", attrs: { colspan: span, rowspan: 1, colwidth: null, align: null }, content: blocks };
        output.push(item);
        if (merge === "restart") for (let k = col; k < col + span; k++) next.set(k, item);
      }
      col += span;
    }
    if (expectedWidth === null) expectedWidth = col;
    if (col !== expectedWidth) fail("Jumlah kolom tabel isi soal tidak konsisten.");
    result.push({ type: "tableRow", content: output });
    active = next;
  }
  return { type: "table", content: result };
}

function parseContentCell(cell, resolveList) {
  /** @type {ImageRefs} */
  const images = [];
  const split = splitImageAnchors(parseBlockSequence(cell.children, images, false, resolveList, CELL_SITES.get(cell)));
  const blocks = split.blocks;
  if (!blocks.length) blocks.push({ type: "paragraph" });
  try {
    const rich = sanitizeRichDocument({ type: "doc", content: blocks });
    const imageIndex = images.length ? Math.min(split.imageIndex ?? blocks.length, rich.content.length) : null;
    return { rich, text: richToPlain(rich), imageRef: images[0]?.ref || null, imageIndex };
  } catch { fail("Isi berformat atau tabel terlalu kompleks untuk disimpan."); }
}

async function readImage(ref, rels, archive) {
  if (!ref) return null;
  const path = rels.get(ref);
  const bytes = path && archive.get(path);
  if (!bytes || bytes.length > QUESTION_IMAGE_MAX_BYTES) fail("Gambar tidak ditemukan, tertaut dari luar, atau lebih dari 1 MiB.");
  const image = await normalizeQuestionImage(bytes);
  if (!image.ok) fail(`Gambar Word: ${image.error}`);
  return { data: image.data, mime: image.mime };
}

function fallbackCellText(cell) {
  return descendants(cell, (node) => is(node, "t") || is(node, "t", OMML_NS)).map(xmlText).join("").trim();
}

/** @typedef {{ rich: any, text: string, imageRef: string|null, imageIndex: number|null, image: {data: Buffer, mime: string}|null }} ImportDraftPart */
/** @typedef {{ number: number, prompt: ImportDraftPart, options: ImportDraftPart[], keys: string[], correctIndex: number|null, issues: {id: string, field: string, message: string}[] }} ImportQuestionDraft */

/** @param {ImportQuestionDraft} question @param {string} field @param {string} message */
function addDraftIssue(question, field, message) {
  const id = `${question.number}-${field || "structure"}-${question.issues.length + 1}`;
  question.issues.push({ id, field, message });
}

function safeImportMetadata(cell, resolveList, label, warnings) {
  if (!cell) return "";
  try { return metadataText(cell, resolveList); }
  catch (error) {
    warnings.push(`${label}: ${error instanceof Error ? error.message : "isi metadata tidak didukung."}`);
    return simpleText(cell);
  }
}

/** @param {any} cell @param {ImportQuestionDraft} question @param {string} field @param {(paragraph:any)=>any} resolveList @returns {ImportDraftPart} */
function tolerantContentCell(cell, question, field, resolveList) {
  if (!cell) {
    addDraftIssue(question, field, "Bagian ini tidak ditemukan di dokumen. Isi atau lengkapi pada pratinjau.");
    return { rich: null, text: "", imageRef: null, imageIndex: null, image: null };
  }
  try { return { ...parseContentCell(cell, resolveList), image: null }; }
  catch (error) {
    addDraftIssue(question, field, `Format Word tidak seluruhnya terbaca (${error instanceof Error ? error.message : "format tidak didukung."}). Isi yang terbaca ditampilkan sebagai teks; periksa kembali sebelum impor.`);
    return { rich: null, text: fallbackCellText(cell), imageRef: null, imageIndex: null, image: null };
  }
}

/** @param {number} number @returns {ImportQuestionDraft} */
function newImportDraft(number) {
  return {
    number,
    prompt: { rich: null, text: "", imageRef: null, imageIndex: null, image: null },
    options: [],
    keys: [],
    correctIndex: null,
    issues: [],
  };
}

/** @param {any[]} rows @param {Map<string,string|null>} rels @param {Map<string,Buffer>} archive @param {(paragraph:any)=>any} resolveList @returns {Promise<ImportQuestionDraft[]>} */
async function readQuestionImportDrafts(rows, rels, archive, resolveList) {
  /** @type {ReturnType<typeof newImportDraft>[]} */
  const parsed = [];
  let current = null;
  for (const row of rows) {
    const cells = cellsOf(row);
    const rowWarnings = [];
    let noValue = "";
    let kind = "";
    let answer = "";
    noValue = safeImportMetadata(cells[0], resolveList, "Kolom No", rowWarnings).trim();
    kind = safeImportMetadata(cells[1], resolveList, "Kolom Jenis", rowWarnings).trim().toUpperCase();
    answer = safeImportMetadata(cells[3], resolveList, "Kolom Jawaban", rowWarnings).trim();
    const contentPresent = Boolean(cells[2] && hasAnyCellContent(cells[2]));
    if (!noValue && !kind && !answer && !contentPresent && rowWarnings.length === 0) continue;

    const hasQuestionNumber = /^\d{1,16}$/.test(noValue);
    const inferredQuestion = kind === "SOAL" || (kind !== "JAWABAN" && hasQuestionNumber);
    const inferredAnswer = kind === "JAWABAN" || (!inferredQuestion && Boolean(current));
    let question = current;
    let role = inferredQuestion ? "question" : inferredAnswer ? "answer" : "question";

    if (role === "question") {
      if (parsed.length >= MAX_DOCX_QUESTIONS) fail("Dokumen maksimal 100 soal per file.");
      question = newImportDraft(parsed.length + 1);
      parsed.push(question);
      current = question;
      if (kind !== "SOAL") addDraftIssue(question, "structure", `Kolom Jenis bernilai “${kind || "kosong"}”; baris ini ditafsirkan sebagai awal soal karena memiliki nomor atau isi.`);
    } else if (!question) {
      if (parsed.length >= MAX_DOCX_QUESTIONS) fail("Dokumen maksimal 100 soal per file.");
      question = newImportDraft(parsed.length + 1);
      parsed.push(question);
      current = question;
      addDraftIssue(question, "structure", "Baris jawaban muncul sebelum baris SOAL. Isi soal perlu diperiksa dan dilengkapi.");
    }

    if (!question) continue;
    if (cells.length !== 4) addDraftIssue(question, "structure", `Susunan bagian ini memiliki ${cells.length} kolom; format template menggunakan empat kolom.`);
    try {
      if (cells.some((cell) => cellSpan(cell) !== 1)) addDraftIssue(question, "structure", "Penggabungan kolom pada bagian ini tidak didukung.");
    } catch (error) {
      addDraftIssue(question, "structure", error instanceof Error ? error.message : "Penggabungan kolom tidak valid.");
    }
    try {
      if (cells.slice(1).some((cell) => mergeValue(cell) !== null)) addDraftIssue(question, "structure", "Penggabungan vertikal hanya didukung pada kolom No.");
    } catch (error) {
      addDraftIssue(question, "structure", error instanceof Error ? error.message : "Penggabungan baris tidak valid.");
    }
    for (const warning of rowWarnings) addDraftIssue(question, "structure", warning);

    if (role === "question") {
      if (answer) addDraftIssue(question, "structure", "Kolom Jawaban terisi pada bagian SOAL; pastikan posisi kunci jawaban.");
      question.prompt = tolerantContentCell(cells[2], question, "prompt", resolveList);
      continue;
    }

    if (kind !== "JAWABAN") addDraftIssue(question, "structure", `Kolom Jenis bernilai “${kind || "kosong"}”; bagian ini ditafsirkan sebagai jawaban untuk Soal ke-${question.number}.`);
    const optionIndex = question.options.length;
    question.options.push(tolerantContentCell(cells[2], question, `option-${optionIndex}`, resolveList));
    question.keys.push(answer);
    if (answer !== "0" && answer !== "1") addDraftIssue(question, "correctIndex", `Kunci pada pilihan ${String.fromCharCode(65 + optionIndex)} tidak bernilai 0 atau 1.`);
  }

  if (!parsed.length) fail("Tidak ada baris soal yang dapat dikenali pada tabel Word.");
  const imageCache = new Map();
  let totalImageBytes = 0;
  for (const question of parsed) {
    const parts = [question.prompt, ...question.options];
    for (const [index, part] of parts.entries()) {
      const field = index === 0 ? "prompt" : `option-${index - 1}`;
      const label = index === 0 ? "isi soal" : `pilihan ${String.fromCharCode(64 + index)}`;
      try {
        const imagePath = part.imageRef ? rels.get(part.imageRef) : null;
        let image = imagePath ? imageCache.get(imagePath) : null;
        if (!image) {
          image = await readImage(part.imageRef, rels, archive);
          if (imagePath && image) imageCache.set(imagePath, image);
        }
        if (image) {
          if (totalImageBytes + image.data.length > MAX_DOCX_TOTAL_IMAGE_BYTES) {
            addDraftIssue(question, field, `Gambar pada ${label} melewati batas total 16 MiB setelah diproses; bagian ini perlu diperiksa.`);
            image = null;
          } else totalImageBytes += image.data.length;
        }
        part.image = image;
      } catch (error) {
        addDraftIssue(question, field, `${label}: ${error instanceof Error ? error.message : "gambar tidak dapat dibaca."}`);
        part.image = null;
      }
    }
    const invalidKeys = question.keys.some((key) => key !== "0" && key !== "1");
    const correctIndices = question.keys.flatMap((key, index) => key === "1" ? [index] : []);
    question.correctIndex = !invalidKeys && correctIndices.length === 1 ? correctIndices[0] : null;
  }
  return parsed;
}

/** Read a supported .docx template without ever executing document contents. @param {Buffer} bytes */
async function parseQuestionDocx(bytes, tolerateQuestionIssues = false) {
  const archive = await readArchive(bytes);
  if (!archive.has("[Content_Types].xml")) fail("File bukan dokumen Word .docx yang lengkap.");
  const resolveList = createWordListResolver(archive);
  resolveList.runFormat = createWordRunFormatter(archive);
  const document = xmlFrom(archive.get("word/document.xml"));
  if (!is(document, "document")) fail("Dokumen Word tidak menggunakan struktur yang didukung.");
  const body = child(document, "body");
  if (!body) fail("Isi dokumen Word tidak ditemukan.");
  const bodyTables = children(body, "tbl");
  if (bodyTables.length !== 1) fail("Gunakan tepat satu tabel utama Word; tabel soal tambahan di luar tabel utama tidak boleh diabaikan.");
  const tables = bodyTables.filter((table) => {
    const header = children(table, "tr")[0];
    if (!header) return false;
    const cells = children(header, "tc");
    return cells.length === 4 && cells.map((cell) => simpleText(cell).toLowerCase()).join("|") === "no|jenis|isi|jawaban";
  });
  if (tables.length !== 1) fail("Gunakan satu tabel utama dengan kolom No, Jenis, Isi, Jawaban seperti template.");
  checkTableStructure(tables[0]);
  annotateTableCells(tables[0]);
  const headerCells = cellsOf(children(tables[0], "tr")[0]);
  if (headerCells.length !== 4 || headerCells.map((cell) => metadataText(cell, resolveList).toLowerCase()).join("|") !== "no|jenis|isi|jawaban") fail("Kolom judul tabel Word tidak valid.");
  const rels = imageRelationships(archive);
  const allRows = children(tables[0], "tr");
  if (allRows.length > MAX_DOCX_QUESTIONS * 6 + 20) fail("Dokumen terlalu panjang; maksimal 100 soal per file.");
  if (tolerateQuestionIssues) return readQuestionImportDrafts(allRows.slice(1), rels, archive, resolveList);
  /** @type {{number:number, prompt:ReturnType<typeof parseContentCell>, options:ReturnType<typeof parseContentCell>[], keys:string[]}[]} */
  const parsed = [];
  let current = null;
  function rowQuestionContext(kind) {
    if (kind === "SOAL") return { number: parsed.length + 1, detail: "" };
    if (kind === "JAWABAN") {
      if (!current) return { number: parsed.length + 1, detail: "" };
      return {
        number: current.number,
        detail: "ABCDE"[current.options.length] ? `pilihan ${"ABCDE"[current.options.length]}` : "jawaban tambahan",
      };
    }
    if (current && current.options.length < 5) return { number: current.number, detail: "" };
    return { number: parsed.length + 1, detail: "" };
  }
  for (const row of allRows.slice(1)) {
    let kind = "";
    try {
      const cells = cellsOf(row);
      if (cells[1]) kind = simpleText(cells[1]).toUpperCase();
      if (cells.length !== 4 || cells.some((cell) => cellSpan(cell) !== 1)) fail("Tabel utama harus memiliki empat kolom tanpa penggabungan kolom.");
      kind = metadataText(cells[1], resolveList).toUpperCase();
      if (cells.slice(1).some((cell) => mergeValue(cell) !== null)) fail("Gabungan vertikal hanya boleh pada kolom No.");
      metadataText(cells[0], resolveList); // Nomor Word tidak dipakai sebagai ID; tetapi objek tersembunyi tidak boleh hilang.
      const answer = metadataText(cells[3], resolveList);
      if (!kind && !hasAnyCellContent(cells[2]) && !answer) continue;
      if (kind === "SOAL") {
        if (answer) fail("Kolom Jawaban pada bagian SOAL harus kosong.");
        if (parsed.length >= MAX_DOCX_QUESTIONS) fail("Dokumen maksimal 100 soal per file.");
        const question = { number: parsed.length + 1, prompt: parseContentCell(cells[2], resolveList), options: [], keys: [] };
        current = question;
        parsed.push(question);
      } else if (kind === "JAWABAN") {
        if (!current || current.options.length >= 5) fail("Setiap SOAL harus diikuti tepat lima JAWABAN.");
        if (answer !== "0" && answer !== "1") fail("Kolom Jawaban harus 0 atau 1.");
        current.options.push(parseContentCell(cells[2], resolveList));
        current.keys.push(answer);
      } else fail("Kolom Jenis harus SOAL atau JAWABAN.");
    } catch (error) {
      if (error instanceof QuestionDocxError) {
        const context = rowQuestionContext(kind);
        const detail = context.detail ? ` (${context.detail})` : "";
        fail(`Soal ke-${context.number}${detail}: ${error.message}`);
      }
      throw error;
    }
  }
  if (!parsed.length) fail("Tidak ada soal pada tabel Word.");
  const questions = [];
  const imageCache = new Map();
  let totalImageBytes = 0;
  for (const item of parsed) {
    if (item.options.length !== 5 || item.keys.filter((key) => key === "1").length !== 1) fail(`Soal ke-${item.number}: harus ada lima jawaban dan tepat satu jawaban bernilai 1.`);
    const entries = [item.prompt, ...item.options];
    const imageSlots = [];
    for (const [index, entry] of entries.entries()) {
      const partLabel = index === 0 ? "isi soal" : `pilihan ${"ABCDE"[index - 1]}`;
      try {
        // A Word document may reuse one media file in hundreds of cells. Decode it
        // only once, but count every occurrence before expanding the preview.
        const imagePath = entry.imageRef ? rels.get(entry.imageRef) : null;
        let image = imagePath ? imageCache.get(imagePath) : null;
        if (!image) {
          image = await readImage(entry.imageRef, rels, archive);
          if (imagePath && image) imageCache.set(imagePath, image);
        }
        if (image) {
          totalImageBytes += image.data.length;
          if (totalImageBytes > MAX_DOCX_TOTAL_IMAGE_BYTES) fail("Total gambar setelah diproses maksimal 16 MiB per file, termasuk gambar yang dipakai berulang. Bagi dokumen menjadi beberapa file.");
        }
        imageSlots.push(image);
      } catch (error) {
        if (error instanceof QuestionDocxError) fail(`Soal ke-${item.number} (${partLabel}): ${error.message}`);
        throw error;
      }
    }
    const correctOption = "ABCDE"[item.keys.indexOf("1")];
    const draft = validateQuestionDraft({ topicId: "1", prompt: item.prompt.text, options: item.options.map((option) => option.text), correctOption });
    if (!draft.ok) fail(`Soal ke-${item.number}: ${draft.error}`);
    const complete = validateQuestionContent(draft.value, imageSlots.map(Boolean));
    if (!complete.ok) fail(`Soal ke-${item.number}: ${complete.error}`);
    questions.push({ number: item.number, prompt: { rich: item.prompt.rich, text: draft.value.prompt, image: imageSlots[0], imageIndex: item.prompt.imageIndex ?? null }, options: item.options.map((option, i) => ({ rich: option.rich, text: draft.value.options[i], image: imageSlots[i + 1] })), correctOption });
  }
  return questions;
}

/** Strictly read a fully valid document for existing callers. @param {Buffer} bytes */
export async function readQuestionDocx(bytes) {
  return parseQuestionDocx(bytes, false);
}

/** Read recognizable question rows as editable drafts, retaining row-level issues. @param {Buffer} bytes @returns {Promise<ImportQuestionDraft[]>} */
export async function readQuestionDocxDrafts(bytes) {
  return parseQuestionDocx(bytes, true);
}
