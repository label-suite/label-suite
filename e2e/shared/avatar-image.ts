import { crc32, deflateSync } from "node:zlib";

/** Encode the length and CRC surrounding a PNG chunk's type and data. */
function chunk(type: string, data: Buffer): Buffer {
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length);
  result.write(type, 4, 4, "ascii");
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, 8 + data.length)), 8 + data.length);
  return result;
}

/** A grayscale PNG, optionally padded to an exact byte size. */
export function avatarPng(width = 1, size?: number): Buffer {
  const dimensions = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
  dimensions.writeUInt32BE(width);
  const start = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", dimensions)]);
  const scanline = Buffer.alloc(width + 1, 127);
  scanline[0] = 0; // No row filter.
  const end = Buffer.concat([chunk("IDAT", deflateSync(scanline)), chunk("IEND", Buffer.alloc(0))]);
  if (size === undefined) return Buffer.concat([start, end]);
  return Buffer.concat([
    start,
    chunk("paDd", Buffer.alloc(size - start.length - end.length - 12)),
    end,
  ]);
}
