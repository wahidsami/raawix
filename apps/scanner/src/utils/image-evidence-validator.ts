/**
 * Visual Evidence Image Validator
 *
 * Validates that screenshot buffers are decodable PNG/JPEG images with
 * reasonable dimensions (>= 32x32) so 1x1 placeholders or corrupt files
 * are never presented as real visual evidence in PDF or Excel exports.
 */

export interface ValidatedImageResult {
  valid: boolean;
  format?: 'png' | 'jpeg';
  width?: number;
  height?: number;
  reason?: string;
}

const MIN_EVIDENCE_DIMENSION = 32;

export function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  const chunkType = buf.subarray(12, 16).toString('ascii');
  if (chunkType !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

export function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    // SOF0 (0xC0) .. SOF3 (0xC3), SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 4 > buf.length) break;
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return null;
}

export function validateEvidenceImageBuffer(buf: Buffer): ValidatedImageResult {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { valid: false, reason: 'Empty image buffer' };
  }

  const png = parsePngDimensions(buf);
  if (png) {
    if (png.width < MIN_EVIDENCE_DIMENSION || png.height < MIN_EVIDENCE_DIMENSION) {
      return {
        valid: false,
        format: 'png',
        width: png.width,
        height: png.height,
        reason: `Placeholder or undersized image (${png.width}x${png.height}px < ${MIN_EVIDENCE_DIMENSION}x${MIN_EVIDENCE_DIMENSION}px)`,
      };
    }
    return { valid: true, format: 'png', width: png.width, height: png.height };
  }

  const jpeg = parseJpegDimensions(buf);
  if (jpeg) {
    if (jpeg.width < MIN_EVIDENCE_DIMENSION || jpeg.height < MIN_EVIDENCE_DIMENSION) {
      return {
        valid: false,
        format: 'jpeg',
        width: jpeg.width,
        height: jpeg.height,
        reason: `Placeholder or undersized image (${jpeg.width}x${jpeg.height}px < ${MIN_EVIDENCE_DIMENSION}x${MIN_EVIDENCE_DIMENSION}px)`,
      };
    }
    return { valid: true, format: 'jpeg', width: jpeg.width, height: jpeg.height };
  }

  return { valid: false, reason: 'Unsupported or corrupted image format' };
}
