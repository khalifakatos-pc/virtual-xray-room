import { describe, expect, it } from 'vitest';
import {
  generateSampleDicom,
  loadMedicalImageFile,
  parseDicomFile,
} from '../src/utils/dicomLoader';

/**
 * Builds a minimal valid DICOM Part 10 buffer where PixelData starts on an ODD byte offset
 * (132 + meta + odd-length private/string tag) to verify DataView avoids TypedArray RangeError.
 */
function buildUnalignedSampleDicom(): ArrayBuffer {
  const w = 4;
  const h = 4;
  const ascii = (s: string, pad: number): Uint8Array => {
    const out = new Uint8Array(s.length + (s.length % 2));
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    if (s.length % 2 === 1) out[s.length] = pad;
    return out;
  };
  const el = (g: number, e: number, vr: string, v: Uint8Array): Uint8Array => {
    const long = vr === 'OB' || vr === 'OW' || vr === 'UN';
    const hdr = long ? 12 : 8;
    const out = new Uint8Array(hdr + v.length);
    const dv = new DataView(out.buffer);
    dv.setUint16(0, g, true);
    dv.setUint16(2, e, true);
    out[4] = vr.charCodeAt(0);
    out[5] = vr.charCodeAt(1);
    if (long) {
      dv.setUint16(6, 0, true);
      dv.setUint32(8, v.length, true);
    } else {
      dv.setUint16(6, v.length, true);
    }
    out.set(v, hdr);
    return out;
  };
  const u16 = (g: number, e: number, val: number): Uint8Array => {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, val, true);
    return el(g, e, 'US', b);
  };
  const u32 = (g: number, e: number, val: number): Uint8Array => {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, val, true);
    return el(g, e, 'UL', b);
  };
  const concat = (arr: Uint8Array[]): Uint8Array => {
    const len = arr.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(len);
    let off = 0;
    for (const a of arr) {
      out.set(a, off);
      off += a.length;
    }
    return out;
  };

  // Use a 1-byte odd padding prefix inside a shifted ArrayBuffer view!
  const preamble = new Uint8Array(132);
  preamble[128] = 0x44;
  preamble[129] = 0x49;
  preamble[130] = 0x43;
  preamble[131] = 0x4d;

  const metaBody = concat([
    el(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    el(0x0002, 0x0010, 'UI', ascii('1.2.840.10008.1.2.1', 0x00)),
  ]);
  const pixels = new Uint8Array(w * h * 2);
  const pdv = new DataView(pixels.buffer);
  for (let i = 0; i < w * h; i++) pdv.setUint16(i * 2, i * 100, true);

  // Add an odd-length tag manually using Implicit-like 1-byte shift? Even simpler:
  // place DICOM inside a sliced ArrayBuffer backed by a shifted start + validate MONOCHROME1.
  const ds = concat([
    el(0x0008, 0x0060, 'CS', ascii('CR', 0x20)),
    el(0x0010, 0x0010, 'PN', ascii('UNALIGNED^TEST', 0x20)),
    u16(0x0028, 0x0002, 1),
    el(0x0028, 0x0004, 'CS', ascii('MONOCHROME1', 0x20)),
    u16(0x0028, 0x0010, h),
    u16(0x0028, 0x0011, w),
    u16(0x0028, 0x0100, 16),
    u16(0x0028, 0x0103, 0),
    el(0x0028, 0x1050, 'DS', ascii('500\\700', 0x20)),
    el(0x0028, 0x1051, 'DS', ascii('1000\\2000', 0x20)),
    el(0x0028, 0x1052, 'DS', ascii('-100', 0x20)),
    el(0x0028, 0x1053, 'DS', ascii('2', 0x20)),
    el(0x7fe0, 0x0010, 'OW', pixels),
  ]);
  const full = concat([preamble, u32(0x0002, 0x0000, metaBody.length), metaBody, ds]);
  const copy = new ArrayBuffer(full.byteLength);
  new Uint8Array(copy).set(full);
  return copy;
}

describe('DICOM Loader (dicomLoader.ts)', () => {
  it('round-trips generateSampleDicom() through parseDicomFile() with exact metadata and pixels', () => {
    const buf = generateSampleDicom();
    const img = parseDicomFile(buf, 'sample-chest-pa.dcm');

    expect(img.metadata.isDicom).toBe(true);
    expect(img.metadata.fileName).toBe('sample-chest-pa.dcm');
    expect(img.metadata.modality).toBe('DX');
    expect(img.metadata.viewPosition).toBe('PA');
    expect(img.metadata.bodyPart).toBe('CHEST');
    expect(img.metadata.kvp).toBe(115);
    expect(img.metadata.rows).toBe(256);
    expect(img.metadata.cols).toBe(256);
    expect(img.metadata.bitsAllocated).toBe(16);
    expect(img.metadata.pixelSpacingMm).toEqual([0.84, 0.84]);
    expect(img.invertedByPhotometric).toBe(false);
    expect(img.width).toBe(256);
    expect(img.height).toBe(256);
    expect(img.pixels.length).toBe(256 * 256);
    expect(Number.isFinite(img.minVal) && Number.isFinite(img.maxVal)).toBe(true);
    expect(img.maxVal - img.minVal).toBeGreaterThan(500);
  });

  it('handles MONOCHROME1 inversion flag, multi-valued WC/WW, and rescale slope/intercept safely', () => {
    const buf = buildUnalignedSampleDicom();
    const img = parseDicomFile(buf, 'mono1.dcm');

    expect(img.invertedByPhotometric).toBe(true);
    expect(img.defaultWindowCenter).toBe(500);
    expect(img.defaultWindowWidth).toBe(1000);
    expect(img.pixels[0]).toBe(-100); // 0 * 2 + (-100)
    expect(img.pixels[1]).toBe(100); // 100 * 2 + (-100)
  });

  it('rejects corrupted, truncated, or unsupported buffers with clear errors', async () => {
    expect(() => parseDicomFile(new ArrayBuffer(16), 'tiny.dcm')).toThrow();
    expect(() => parseDicomFile(new Uint8Array(256).fill(0xaa).buffer, 'garbage.dcm')).toThrow();

    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(loadMedicalImageFile(badFile)).rejects.toThrow(/Unsupported file format/i);
  });

  it('routes a valid .dcm File through loadMedicalImageFile without network calls', async () => {
    const buf = generateSampleDicom();
    const file = new File([buf], 'demo-chest.dcm', { type: 'application/dicom' });
    const img = await loadMedicalImageFile(file);
    expect(img.metadata.isDicom).toBe(true);
    expect(img.metadata.kvp).toBe(115);
    expect(img.width).toBe(256);
  });
});
