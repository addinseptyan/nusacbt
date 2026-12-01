import { crc32 } from "node:zlib";

const ZIP_FLAG_DATA_DESCRIPTOR = 0x0008;
const DATA_DESCRIPTOR_SIGNATURE = 0x08074b50;
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_HEADER_SIGNATURE = 0x02014b50;

/**
 * @param {Buffer} input
 * @param {number} offset
 * @param {{ compressedSize: number, uncompressedSize: number }} entry
 */
function readDataDescriptorCrc32(input, offset, entry) {
  const expectedComp = BigInt(entry.compressedSize);
  const expectedUncomp = BigInt(entry.uncompressedSize);

  // 16-byte Data Descriptor with optional PK\x07\x08 signature.
  if (offset + 16 <= input.length && input.readUInt32LE(offset) === DATA_DESCRIPTOR_SIGNATURE) {
    const crc = input.readUInt32LE(offset + 4) >>> 0;
    const comp = input.readUInt32LE(offset + 8);
    const uncomp = input.readUInt32LE(offset + 12);
    if (comp === entry.compressedSize && uncomp === entry.uncompressedSize) {
      return { matched: true, crc };
    }
    // 24-byte ZIP64 Data Descriptor with signature.
    if (offset + 24 <= input.length) {
      const comp64 = input.readBigUInt64LE(offset + 8);
      const uncomp64 = input.readBigUInt64LE(offset + 16);
      if (comp64 === expectedComp && uncomp64 === expectedUncomp) {
        return { matched: true, crc };
      }
    }
  }

  // 12-byte Data Descriptor without signature (per PKWARE APPNOTE 4.3.9).
  if (offset + 12 <= input.length) {
    const firstWord = input.readUInt32LE(offset);
    if (firstWord !== LOCAL_FILE_HEADER_SIGNATURE && firstWord !== CENTRAL_DIRECTORY_HEADER_SIGNATURE) {
      const crc = firstWord >>> 0;
      const comp = input.readUInt32LE(offset + 4);
      const uncomp = input.readUInt32LE(offset + 8);
      if (comp === entry.compressedSize && uncomp === entry.uncompressedSize) {
        return { matched: true, crc };
      }
      if (offset + 20 <= input.length) {
        const comp64 = input.readBigUInt64LE(offset + 4);
        const uncomp64 = input.readBigUInt64LE(offset + 12);
        if (comp64 === expectedComp && uncomp64 === expectedUncomp) {
          return { matched: true, crc };
        }
      }
    }
  }

  return { matched: false, crc: 0 };
}

/**
 * Resolve the expected CRC-32 for an entry, checking the Local File Header and
 * trailing Data Descriptor when the Central Directory reports 0 (common on
 * STORED media entries from streaming Office/DOCX writers). Returns `null`
 * only when CRC-32 was omitted (`0`) on a STORED or Data-Descriptor entry.
 *
 * @param {{ readLocalFileHeaderPromise: (entry: any) => Promise<any> }} zip
 * @param {Buffer} input
 * @param {{
 *   crc32: number,
 *   compressedSize: number,
 *   uncompressedSize: number,
 *   compressionMethod: number,
 *   generalPurposeBitFlag: number,
 * }} entry
 * @returns {Promise<number | null>}
 */
export async function resolveExpectedZipCrc32(zip, input, entry) {
  const centralCrc = entry.crc32 >>> 0;
  if (centralCrc !== 0) return centralCrc;
  if (entry.uncompressedSize === 0) return 0;

  const localHeader = await zip.readLocalFileHeaderPromise(entry);
  const localCrc = localHeader.crc32 >>> 0;
  const hasDataDescriptor = (entry.generalPurposeBitFlag & ZIP_FLAG_DATA_DESCRIPTOR) !== 0;

  if (hasDataDescriptor) {
    const ddOffset = localHeader.fileDataStart + entry.compressedSize;
    const dd = readDataDescriptorCrc32(input, ddOffset, entry);
    if (dd.matched) {
      return dd.crc !== 0 ? dd.crc : null;
    }
  }

  if (localCrc !== 0) return localCrc;
  if (entry.compressionMethod === 0 || hasDataDescriptor) return null;
  return 0;
}

/**
 * @param {Buffer} data
 * @param {number | null} expectedCrc
 * @returns {boolean}
 */
export function verifyZipEntryCrc32(data, expectedCrc) {
  if (expectedCrc === null) return true;
  return (crc32(data) >>> 0) === expectedCrc;
}
