import { crc32, deflateRawSync } from "node:zlib";

/**
 * Build a ZIP archive with explicit per-entry flags, compression method,
 * Central/Local header CRCs, and optional Data Descriptor (16B or 12B).
 *
 * @param {Array<{
 *   name: string,
 *   data: Uint8Array,
 *   method?: 0 | 8,
 *   flags?: number,
 *   centralCrc?: number,
 *   localCrc?: number,
 *   localSizesZero?: boolean,
 *   dataDescriptor?: { crc?: number, signed?: boolean } | null,
 * }>} specEntries
 * @returns {Buffer}
 */
export function buildCustomZip(specEntries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const spec of specEntries) {
    const nameBuf = Buffer.from(spec.name, "utf8");
    const raw = Buffer.from(spec.data);
    const method = spec.method ?? 8;
    const compressed = method === 0 ? raw : deflateRawSync(raw);
    const realCrc = crc32(raw) >>> 0;
    const flags = spec.flags ?? 0x0800;
    const hasDd = (flags & 0x0008) !== 0;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0x5421, 12);
    lfh.writeUInt32LE((spec.localCrc ?? (hasDd ? 0 : realCrc)) >>> 0, 14);
    lfh.writeUInt32LE((spec.localSizesZero ?? hasDd) ? 0 : compressed.length, 18);
    lfh.writeUInt32LE((spec.localSizesZero ?? hasDd) ? 0 : raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    let ddBuf = Buffer.alloc(0);
    if (hasDd && spec.dataDescriptor !== null) {
      const ddCrc = (spec.dataDescriptor?.crc ?? realCrc) >>> 0;
      const signed = spec.dataDescriptor?.signed ?? true;
      ddBuf = Buffer.alloc(signed ? 16 : 12);
      let pos = 0;
      if (signed) {
        ddBuf.writeUInt32LE(0x08074b50, 0);
        pos = 4;
      }
      ddBuf.writeUInt32LE(ddCrc, pos);
      ddBuf.writeUInt32LE(compressed.length, pos + 4);
      ddBuf.writeUInt32LE(raw.length, pos + 8);
    }

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x5421, 14);
    cdh.writeUInt32LE((spec.centralCrc ?? realCrc) >>> 0, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    nameBuf.copy(cdh, 46);

    localParts.push(lfh, compressed, ddBuf);
    centralParts.push(cdh);
    offset += lfh.length + compressed.length + ddBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(specEntries.length, 8);
  eocd.writeUInt16LE(specEntries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}
