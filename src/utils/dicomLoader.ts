import dicomParser from 'dicom-parser';
import { renderRadiographCPU } from '../physics/raycastEngine';
import { DEFAULT_MACHINE_PARAMS, EXAM_DEFAULTS } from '../store/useLabStore';
import type { MachineParams } from '../types/lab';

export interface DicomMetadata {
  patientName?: string;
  patientId?: string;
  studyDate?: string;
  modality?: string;
  viewPosition?: string;
  bodyPart?: string;
  kvp?: number;
  exposureMas?: number;
  rows: number;
  cols: number;
  bitsAllocated: number;
  photometricInterpretation: string;
  pixelSpacingMm?: [number, number];
  windowCenter?: number;
  windowWidth?: number;
  rescaleSlope: number;
  rescaleIntercept: number;
  isDicom: boolean;
  fileName: string;
}

export interface LoadedMedicalImage {
  width: number;
  height: number;
  pixels: Float32Array;
  minVal: number;
  maxVal: number;
  defaultWindowCenter: number;
  defaultWindowWidth: number;
  invertedByPhotometric: boolean;
  metadata: DicomMetadata;
}

const UNCOMPRESSED_TS_UIDS = new Set([
  '1.2.840.10008.1.2', // Implicit VR Little Endian
  '1.2.840.10008.1.2.1', // Explicit VR Little Endian
  '1.2.840.10008.1.2.2', // Explicit VR Big Endian
]);

function parseFirstNumeric(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const first = raw.split('\\')[0]?.trim();
  if (!first) return undefined;
  const n = Number(first);
  return Number.isFinite(n) ? n : undefined;
}

function parsePixelSpacing(raw: string | undefined): [number, number] | undefined {
  if (!raw) return undefined;
  const parts = raw.split('\\').map((p) => Number(p.trim()));
  if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) && parts[0] > 0 && parts[1] > 0) {
    return [parts[0], parts[1]];
  }
  return undefined;
}

function cleanDicomStr(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.replace(/\0/g, '').trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function hasDicmMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 132 &&
    bytes[128] === 0x44 && // 'D'
    bytes[129] === 0x49 && // 'I'
    bytes[130] === 0x43 && // 'C'
    bytes[131] === 0x4d // 'M'
  );
}

/**
 * Decodes an uncompressed DICOM Part 10 buffer entirely in the browser.
 * Safely uses DataView for pixel extraction so odd/unaligned dataOffsets never throw RangeError.
 */
export function parseDicomFile(arrayBuffer: ArrayBuffer, fileName = 'image.dcm'): LoadedMedicalImage {
  if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength < 132) {
    throw new Error('Invalid DICOM file: buffer is too small or corrupted.');
  }

  const bytes = new Uint8Array(arrayBuffer);
  let dataSet: dicomParser.DataSet;
  try {
    dataSet = dicomParser.parseDicom(bytes);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse DICOM structure: ${msg}`);
  }

  const transferSyntax = cleanDicomStr(dataSet.string('x00020010'));
  if (transferSyntax && !UNCOMPRESSED_TS_UIDS.has(transferSyntax)) {
    throw new Error(
      `Unsupported compressed DICOM Transfer Syntax (${transferSyntax}). Only uncompressed Implicit/Explicit VR Little/Big Endian files are supported locally.`
    );
  }

  const pixelElement = dataSet.elements.x7fe00010;
  if (!pixelElement) {
    throw new Error('DICOM file does not contain PixelData (7FE0,0010).');
  }
  if (pixelElement.encapsulatedPixelData) {
    throw new Error('Compressed/encapsulated DICOM PixelData (e.g., JPEG/JPEG2000) is not supported.');
  }

  const numFrames = parseFirstNumeric(dataSet.string('x00280008'));
  if (numFrames !== undefined && numFrames > 1) {
    throw new Error(`Multi-frame DICOM (${numFrames} frames) is not supported in v2; please open a single-frame DX/CR image.`);
  }

  const rows = dataSet.uint16('x00280010');
  const cols = dataSet.uint16('x00280011');
  if (!rows || !cols || rows <= 0 || cols <= 0) {
    throw new Error('DICOM image is missing valid Rows/Columns dimensions.');
  }

  const bitsAllocated = dataSet.uint16('x00280100') ?? 16;
  const pixelRepresentation = dataSet.uint16('x00280103') ?? 0; // 0 unsigned, 1 signed
  const samplesPerPixel = dataSet.uint16('x00280002') ?? 1;
  const photometricInterpretation = cleanDicomStr(dataSet.string('x00280004')) ?? 'MONOCHROME2';

  if (bitsAllocated !== 8 && bitsAllocated !== 16) {
    throw new Error(`Unsupported BitsAllocated (${bitsAllocated}). Expected 8 or 16 bits.`);
  }
  if (samplesPerPixel !== 1 && !(samplesPerPixel === 3 && bitsAllocated === 8)) {
    throw new Error(`Unsupported SamplesPerPixel (${samplesPerPixel}) for ${bitsAllocated}-bit DICOM.`);
  }

  const bytesPerSample = bitsAllocated / 8;
  const expectedBytes = rows * cols * samplesPerPixel * bytesPerSample;
  const dataOffset = pixelElement.dataOffset;
  if (dataOffset < 0 || dataOffset + expectedBytes > bytes.byteLength) {
    throw new Error('DICOM PixelData length is shorter than Rows × Columns × BytesPerPixel.');
  }

  const littleEndian = transferSyntax !== '1.2.840.10008.1.2.2';
  // DataView handles arbitrary byte offsets safely without TypedArray alignment errors.
  const view = new DataView(bytes.buffer, bytes.byteOffset + dataOffset, expectedBytes);

  const rescaleSlope = parseFirstNumeric(dataSet.string('x00281053')) ?? 1;
  const rescaleIntercept = parseFirstNumeric(dataSet.string('x00281052')) ?? 0;
  const safeSlope = Number.isFinite(rescaleSlope) && rescaleSlope !== 0 ? rescaleSlope : 1;
  const safeIntercept = Number.isFinite(rescaleIntercept) ? rescaleIntercept : 0;

  const totalPixels = rows * cols;
  const pixels = new Float32Array(totalPixels);
  let minVal = Infinity;
  let maxVal = -Infinity;

  if (samplesPerPixel === 3) {
    for (let i = 0; i < totalPixels; i++) {
      const r = view.getUint8(i * 3);
      const g = view.getUint8(i * 3 + 1);
      const b = view.getUint8(i * 3 + 2);
      const val = (0.2126 * r + 0.7152 * g + 0.0722 * b) * safeSlope + safeIntercept;
      pixels[i] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  } else if (bitsAllocated === 8) {
    for (let i = 0; i < totalPixels; i++) {
      const raw = pixelRepresentation === 1 ? view.getInt8(i) : view.getUint8(i);
      const val = raw * safeSlope + safeIntercept;
      pixels[i] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  } else {
    for (let i = 0; i < totalPixels; i++) {
      const raw =
        pixelRepresentation === 1
          ? view.getInt16(i * 2, littleEndian)
          : view.getUint16(i * 2, littleEndian);
      const val = raw * safeSlope + safeIntercept;
      pixels[i] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  }

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    minVal = 0;
    maxVal = 1;
  }

  const tagWC = parseFirstNumeric(dataSet.string('x00281050'));
  const tagWW = parseFirstNumeric(dataSet.string('x00281051'));
  const span = Math.max(1, maxVal - minVal);
  const defaultWindowWidth = tagWW && tagWW > 0 ? tagWW : span;
  const defaultWindowCenter = tagWC !== undefined ? tagWC : 0.5 * (minVal + maxVal);

  const metadata: DicomMetadata = {
    patientName: cleanDicomStr(dataSet.string('x00100010')),
    patientId: cleanDicomStr(dataSet.string('x00100020')),
    studyDate: cleanDicomStr(dataSet.string('x00080020')),
    modality: cleanDicomStr(dataSet.string('x00080060')),
    viewPosition: cleanDicomStr(dataSet.string('x00185101')),
    bodyPart: cleanDicomStr(dataSet.string('x00180015')),
    kvp: parseFirstNumeric(dataSet.string('x00180060')),
    exposureMas:
      parseFirstNumeric(dataSet.string('x00181152')) ??
      parseFirstNumeric(dataSet.string('x00181153')),
    rows,
    cols,
    bitsAllocated,
    photometricInterpretation,
    pixelSpacingMm:
      parsePixelSpacing(dataSet.string('x00280030')) ??
      parsePixelSpacing(dataSet.string('x00181164')),
    windowCenter: tagWC,
    windowWidth: tagWW,
    rescaleSlope: safeSlope,
    rescaleIntercept: safeIntercept,
    isDicom: true,
    fileName,
  };

  return {
    width: cols,
    height: rows,
    pixels,
    minVal,
    maxVal,
    defaultWindowCenter,
    defaultWindowWidth,
    invertedByPhotometric: photometricInterpretation === 'MONOCHROME1',
    metadata,
  };
}

function loadRasterImageToLuminance(arrayBuffer: ArrayBuffer, fileName: string, mimeType: string): Promise<LoadedMedicalImage> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined') {
      reject(new Error('Raster image decoding requires a browser canvas environment.'));
      return;
    }

    const blob = new Blob([arrayBuffer], { type: mimeType || 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = new Image();

    img.onload = () => {
      try {
        const w = Math.max(1, img.naturalWidth || img.width);
        const h = Math.max(1, img.naturalHeight || img.height);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Could not acquire 2D canvas context to decode image.');
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h).data;
        const pixels = new Float32Array(w * h);
        let minVal = 255;
        let maxVal = 0;

        for (let i = 0; i < w * h; i++) {
          const r = imgData[i * 4];
          const g = imgData[i * 4 + 1];
          const b = imgData[i * 4 + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          pixels[i] = lum;
          if (lum < minVal) minVal = lum;
          if (lum > maxVal) maxVal = lum;
        }

        const span = Math.max(1, maxVal - minVal);
        resolve({
          width: w,
          height: h,
          pixels,
          minVal,
          maxVal,
          defaultWindowCenter: 0.5 * (minVal + maxVal),
          defaultWindowWidth: span,
          invertedByPhotometric: false,
          metadata: {
            modality: 'IMG',
            rows: h,
            cols: w,
            bitsAllocated: 8,
            photometricInterpretation: 'MONOCHROME2',
            rescaleSlope: 1,
            rescaleIntercept: 0,
            isDicom: false,
            fileName,
          },
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
      } finally {
        URL.revokeObjectURL(url);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not decode image file "${fileName}".`));
    };

    img.src = url;
  });
}

function readFileArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error(`Could not read file "${file.name}" as ArrayBuffer.`));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Loads a user-selected File entirely locally (zero network upload).
 * Routes .dcm/.dicom or DICM magic files to parseDicomFile, and PNG/JPG/WEBP to grayscale canvas luminance.
 */
export async function loadMedicalImageFile(file: File): Promise<LoadedMedicalImage> {
  const arrayBuffer = await readFileArrayBuffer(file);
  const bytes = new Uint8Array(arrayBuffer);
  const lowerName = file.name.toLowerCase();
  const isDicomName = lowerName.endsWith('.dcm') || lowerName.endsWith('.dicom');

  if (isDicomName || hasDicmMagic(bytes)) {
    return parseDicomFile(arrayBuffer, file.name);
  }

  const isRaster =
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp') ||
    file.type.startsWith('image/');

  if (isRaster) {
    return loadRasterImageToLuminance(arrayBuffer, file.name, file.type);
  }

  throw new Error(
    `Unsupported file format "${file.name}". Please select an uncompressed .dcm/.dicom, .png, .jpg, or .webp file.`
  );
}

// --- Minimal DICOM Part 10 Writer (Explicit VR Little Endian) ---

function encodeAsciiPadded(text: string, padByte: number): Uint8Array {
  const bytes = new Uint8Array(text.length + (text.length % 2));
  for (let i = 0; i < text.length; i++) {
    bytes[i] = text.charCodeAt(i) & 0x7f;
  }
  if (text.length % 2 === 1) {
    bytes[text.length] = padByte;
  }
  return bytes;
}

function makeTagElement(
  group: number,
  elem: number,
  vr: string,
  valueBytes: Uint8Array
): Uint8Array {
  const isLongVr = vr === 'OB' || vr === 'OW' || vr === 'OF' || vr === 'SQ' || vr === 'UN';
  const headerLen = isLongVr ? 12 : 8;
  const out = new Uint8Array(headerLen + valueBytes.length);
  const view = new DataView(out.buffer);

  view.setUint16(0, group, true);
  view.setUint16(2, elem, true);
  out[4] = vr.charCodeAt(0);
  out[5] = vr.charCodeAt(1);

  if (isLongVr) {
    view.setUint16(6, 0, true);
    view.setUint32(8, valueBytes.length, true);
  } else {
    view.setUint16(6, valueBytes.length, true);
  }

  out.set(valueBytes, headerLen);
  return out;
}

function tagStr(group: number, elem: number, vr: string, value: string): Uint8Array {
  const pad = vr === 'UI' ? 0x00 : 0x20;
  return makeTagElement(group, elem, vr, encodeAsciiPadded(value, pad));
}

function tagU16(group: number, elem: number, value: number): Uint8Array {
  const buf = new Uint8Array(2);
  new DataView(buf.buffer).setUint16(0, value, true);
  return makeTagElement(group, elem, 'US', buf);
}

function tagU32(group: number, elem: number, value: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, value, true);
  return makeTagElement(group, elem, 'UL', buf);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Generates a valid uncompressed DICOM Part 10 Chest PA sample file (256x256, 12-bit stored in 16-bit)
 * synthesized locally using the Beer-Lambert physics engine — zero external fetches or real patient PHI.
 */
export function generateSampleDicom(): ArrayBuffer {
  const size = 256;
  const chestParams: MachineParams = {
    ...DEFAULT_MACHINE_PARAMS,
    ...EXAM_DEFAULTS.chest,
    exam: 'chest',
    projection: 'PA',
    kvp: 115,
    mas: 3.2,
    sidCm: 180,
    proceduralDetail: true,
  };

  const rendered = renderRadiographCPU(chestParams, { resolution: size, seed: 2026 });
  const pixelBytes = new Uint8Array(size * size * 2);
  const pixelView = new DataView(pixelBytes.buffer);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(1, rendered.normalized[i]));
    pixelView.setUint16(i * 2, Math.round(v * 4095), true);
  }

  const preambleAndMagic = new Uint8Array(132);
  preambleAndMagic[128] = 0x44; // D
  preambleAndMagic[129] = 0x49; // I
  preambleAndMagic[130] = 0x43; // C
  preambleAndMagic[131] = 0x4d; // M

  const sopClassUid = '1.2.840.10008.5.1.4.1.1.1.1'; // Digital X-Ray Image Storage
  const sopInstanceUid = '1.2.826.0.1.3680043.10.9999.20261230.1';
  const implClassUid = '1.2.826.0.1.3680043.10.9999.1';

  const metaBody = concatBytes([
    makeTagElement(0x0002, 0x0001, 'OB', new Uint8Array([0x00, 0x01])),
    tagStr(0x0002, 0x0002, 'UI', sopClassUid),
    tagStr(0x0002, 0x0003, 'UI', sopInstanceUid),
    tagStr(0x0002, 0x0010, 'UI', '1.2.840.10008.1.2.1'),
    tagStr(0x0002, 0x0012, 'UI', implClassUid),
  ]);
  const metaGroupLen = tagU32(0x0002, 0x0000, metaBody.length);

  // Strictly ascending tag order per DICOM Part 10
  const dataset = concatBytes([
    tagStr(0x0008, 0x0016, 'UI', sopClassUid),
    tagStr(0x0008, 0x0018, 'UI', sopInstanceUid),
    tagStr(0x0008, 0x0020, 'DA', '20261230'),
    tagStr(0x0008, 0x0060, 'CS', 'DX'),
    tagStr(0x0010, 0x0010, 'PN', 'DEMO^ANONYMOUS'),
    tagStr(0x0010, 0x0020, 'LO', 'EDU-0001'),
    tagStr(0x0018, 0x0015, 'CS', 'CHEST'),
    tagStr(0x0018, 0x0060, 'DS', '115'),
    tagStr(0x0018, 0x1152, 'IS', '3'),
    tagStr(0x0018, 0x5101, 'CS', 'PA'),
    tagU16(0x0028, 0x0002, 1),
    tagStr(0x0028, 0x0004, 'CS', 'MONOCHROME2'),
    tagU16(0x0028, 0x0010, size),
    tagU16(0x0028, 0x0011, size),
    tagStr(0x0028, 0x0030, 'DS', '0.84\\0.84'),
    tagU16(0x0028, 0x0100, 16),
    tagU16(0x0028, 0x0101, 12),
    tagU16(0x0028, 0x0102, 11),
    tagU16(0x0028, 0x0103, 0),
    tagStr(0x0028, 0x1050, 'DS', '2048'),
    tagStr(0x0028, 0x1051, 'DS', '4096'),
    tagStr(0x0028, 0x1052, 'DS', '0'),
    tagStr(0x0028, 0x1053, 'DS', '1'),
    makeTagElement(0x7fe0, 0x0010, 'OW', pixelBytes),
  ]);

  const fileBytes = concatBytes([preambleAndMagic, metaGroupLen, metaBody, dataset]);
  const copy = new ArrayBuffer(fileBytes.byteLength);
  new Uint8Array(copy).set(fileBytes);
  return copy;
}
