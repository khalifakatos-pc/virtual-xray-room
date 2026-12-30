import type { DoseMetrics, EiStatus, ExamId, GridOption, MachineParams } from '../types/lab';
import { getLinearAttenuation } from './materials';
import { generateSpectrum, type XRaySpectrum } from './spectrum';

interface ExamDosimetryRef {
  thicknessCm: number;
  detectorSizeCm: [number, number];
  refKvp: number;
  refMas: number;
  refSidCm: number;
  refFilterMm: number;
  refGrid: GridOption;
  refOidCm: number;
}

const EXAM_REF: Record<ExamId, ExamDosimetryRef> = {
  chest: {
    thicknessCm: 22,
    detectorSizeCm: [43, 43],
    refKvp: 115,
    refMas: 3.2,
    refSidCm: 180,
    refFilterMm: 1.5,
    refGrid: '8:1',
    refOidCm: 5,
  },
  hand: {
    thicknessCm: 3.5,
    detectorSizeCm: [24, 30],
    refKvp: 52,
    refMas: 2.5,
    refSidCm: 100,
    refFilterMm: 1.0,
    refGrid: 'off',
    refOidCm: 2,
  },
  knee: {
    thicknessCm: 11,
    detectorSizeCm: [26, 30],
    refKvp: 70,
    refMas: 6.3,
    refSidCm: 100,
    refFilterMm: 1.5,
    refGrid: 'off',
    refOidCm: 6,
  },
  skull: {
    thicknessCm: 18,
    detectorSizeCm: [28, 32],
    refKvp: 80,
    refMas: 16,
    refSidCm: 100,
    refFilterMm: 1.5,
    refGrid: '12:1',
    refOidCm: 8,
  },
  stepWedge: {
    thicknessCm: 4,
    detectorSizeCm: [32, 32],
    refKvp: 80,
    refMas: 8,
    refSidCm: 100,
    refFilterMm: 1.5,
    refGrid: 'off',
    refOidCm: 3,
  },
  shoulder: {
    thicknessCm: 14,
    detectorSizeCm: [26, 26],
    refKvp: 70,
    refMas: 12,
    refSidCm: 115,
    refFilterMm: 1.5,
    refGrid: '8:1',
    refOidCm: 6,
  },
  elbow: {
    thicknessCm: 7,
    detectorSizeCm: [22, 26],
    refKvp: 56,
    refMas: 4,
    refSidCm: 100,
    refFilterMm: 1.0,
    refGrid: 'off',
    refOidCm: 3,
  },
  ankle: {
    thicknessCm: 8,
    detectorSizeCm: [22, 26],
    refKvp: 58,
    refMas: 4.5,
    refSidCm: 100,
    refFilterMm: 1.0,
    refGrid: 'off',
    refOidCm: 3,
  },
  pelvis: {
    thicknessCm: 20,
    detectorSizeCm: [43, 36],
    refKvp: 80,
    refMas: 28,
    refSidCm: 100,
    refFilterMm: 2.0,
    refGrid: '12:1',
    refOidCm: 8,
  },
  abdomen: {
    thicknessCm: 21,
    detectorSizeCm: [36, 43],
    refKvp: 78,
    refMas: 32,
    refSidCm: 100,
    refFilterMm: 2.0,
    refGrid: '12:1',
    refOidCm: 8,
  },
  cSpine: {
    thicknessCm: 12,
    detectorSizeCm: [22, 26],
    refKvp: 74,
    refMas: 12,
    refSidCm: 150,
    refFilterMm: 1.5,
    refGrid: '8:1',
    refOidCm: 10,
  },
  lSpine: {
    thicknessCm: 22,
    detectorSizeCm: [26, 42],
    refKvp: 84,
    refMas: 40,
    refSidCm: 100,
    refFilterMm: 2.0,
    refGrid: '12:1',
    refOidCm: 8,
  },
};

export function getGridBuckyFactor(grid: GridOption): number {
  if (grid === '8:1') return 0.65;
  if (grid === '12:1') return 0.55;
  return 1.0;
}

export function getGridScatterFactor(grid: GridOption): number {
  if (grid === '8:1') return 0.22;
  if (grid === '12:1') return 0.14;
  return 1.0;
}

export function getGridRatio(grid: GridOption): number {
  if (grid === '8:1') return 8;
  if (grid === '12:1') return 12;
  return 0;
}

/**
 * Computes lateral cross-axis grid cutoff transmission factor in [0.12, 1.0].
 * Grid lines run along the craniocaudal (Y) axis, so ML tilt/offset cuts primary rays.
 */
export function computeGridCutoffFactor(
  grid: GridOption,
  angleMLDeg: number,
  offsetXCm: number,
  sidCm: number
): number {
  const ratio = getGridRatio(grid);
  if (ratio === 0) return 1;
  const safeSid = Math.max(20, Number.isFinite(sidCm) ? sidCm : 100);
  const safeAngle = Number.isFinite(angleMLDeg) ? Math.abs(angleMLDeg) : 0;
  const safeOffset = Number.isFinite(offsetXCm) ? Math.abs(offsetXCm) : 0;
  const tiltRad = (safeAngle * Math.PI) / 180;
  const offCenterRad = Math.atan2(safeOffset, safeSid);
  const totalCrossRad = tiltRad + offCenterRad * 0.35;
  const loss = 0.14 * ratio * Math.tan(Math.min(1.2, totalCrossRad));
  return Math.max(0.12, Math.min(1.0, 1 - loss));
}

function detectorEfficiency(energyKeV: number): number {
  // Approximate CsI scintillator absorption efficiency
  return Math.min(0.98, 0.35 + 0.65 * Math.exp(-Math.pow(Math.max(0, energyKeV - 35) / 78, 1.45)));
}

/**
 * Computes mean transmitted detector energy signal through a representative slab
 * of the active exam for consistent Exposure Index (EI) calibration.
 */
function computeRepresentativeSignal(
  exam: ExamId,
  spectrum: XRaySpectrum,
  grid: GridOption,
  sidCm: number,
  gridCutoffFactor: number
): number {
  const ref = EXAM_REF[exam];
  const bands = spectrum.bands;
  const invSq = Math.pow(ref.refSidCm / Math.max(20, sidCm), 2);
  let sum = 0;

  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    let mu: number;
    let effThickCm: number;
    switch (exam) {
      case 'chest':
        mu =
          getLinearAttenuation('lung', b.energyKeV) * 0.78 +
          getLinearAttenuation('softTissue', b.energyKeV) * 0.19 +
          getLinearAttenuation('bone', b.energyKeV) * 0.03;
        effThickCm = 18;
        break;
      case 'skull':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.92 +
          getLinearAttenuation('bone', b.energyKeV) * 0.08;
        effThickCm = 7.2;
        break;
      case 'knee':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.88 +
          getLinearAttenuation('bone', b.energyKeV) * 0.12;
        effThickCm = 5.5;
        break;
      case 'hand':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.9 +
          getLinearAttenuation('bone', b.energyKeV) * 0.1;
        effThickCm = 1.8;
        break;
      case 'shoulder':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.84 +
          getLinearAttenuation('bone', b.energyKeV) * 0.1 +
          getLinearAttenuation('lung', b.energyKeV) * 0.06;
        effThickCm = 6.2;
        break;
      case 'elbow':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.86 +
          getLinearAttenuation('bone', b.energyKeV) * 0.14;
        effThickCm = 3.2;
        break;
      case 'ankle':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.84 +
          getLinearAttenuation('bone', b.energyKeV) * 0.16;
        effThickCm = 3.6;
        break;
      case 'pelvis':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.88 +
          getLinearAttenuation('bone', b.energyKeV) * 0.12;
        effThickCm = 7.2;
        break;
      case 'abdomen':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.91 +
          getLinearAttenuation('bone', b.energyKeV) * 0.06 +
          getLinearAttenuation('adipose', b.energyKeV) * 0.03;
        effThickCm = 8.6;
        break;
      case 'cSpine':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.86 +
          getLinearAttenuation('bone', b.energyKeV) * 0.11 +
          getLinearAttenuation('air', b.energyKeV) * 0.03;
        effThickCm = 5.6;
        break;
      case 'lSpine':
        mu =
          getLinearAttenuation('softTissue', b.energyKeV) * 0.88 +
          getLinearAttenuation('bone', b.energyKeV) * 0.12;
        effThickCm = 10.6;
        break;
      case 'stepWedge':
        mu =
          getLinearAttenuation('aluminum', b.energyKeV) * 0.25 +
          getLinearAttenuation('softTissue', b.energyKeV) * 0.75;
        effThickCm = 1.6;
        break;
    }

    sum += b.fluence * b.energyKeV * detectorEfficiency(b.energyKeV) * Math.exp(-mu * effThickCm);
  }

  return sum * invSq * getGridBuckyFactor(grid) * gridCutoffFactor;
}

const REF_SIGNAL_CACHE = new Map<ExamId, number>();

export function getExamReferenceDetectorSignal(exam: ExamId): number {
  const cached = REF_SIGNAL_CACHE.get(exam);
  if (cached !== undefined) return cached;
  const ref = EXAM_REF[exam];
  const refSpec = generateSpectrum(ref.refKvp, ref.refMas, ref.refFilterMm, 'high-frequency');
  const sig = Math.max(1e-9, computeRepresentativeSignal(exam, refSpec, ref.refGrid, ref.refSidCm, 1));
  REF_SIGNAL_CACHE.set(exam, sig);
  return sig;
}

/**
 * Compute fraction of collimated beam footprint on the detector plane that falls
 * outside the active flat-panel detector bounds (Cone-Cut ratio in [0, 1]).
 */
export function computeConeCutRatio(params: MachineParams, detectorSizeCm: [number, number]): number {
  const sid = Math.max(20, Number.isFinite(params.sidCm) ? params.sidCm : 100);
  const ox = Number.isFinite(params.offsetXCm) ? params.offsetXCm : 0;
  const oy = Number.isFinite(params.offsetYCm) ? params.offsetYCm : 0;
  const cc = ((Number.isFinite(params.angleCCDeg) ? params.angleCCDeg : 0) * Math.PI) / 180;
  const ml = ((Number.isFinite(params.angleMLDeg) ? params.angleMLDeg : 0) * Math.PI) / 180;
  const colHalfW = Math.max(2.5, Number.isFinite(params.collimationWCm) ? params.collimationWCm * 0.5 : 15);
  const colHalfH = Math.max(2.5, Number.isFinite(params.collimationHCm) ? params.collimationHCm * 0.5 : 15);

  const detHalfW = detectorSizeCm[0] * 0.5;
  const detHalfH = detectorSizeCm[1] * 0.5;

  // Beam basis rotated around X (CC) and Y (ML) starting from (0, 0, -1)
  const cosCC = Math.cos(cc);
  const sinCC = Math.sin(cc);
  const cosML = Math.cos(ml);
  const sinML = Math.sin(ml);

  // Local right (U), up (V), forward (D)
  const ux = cosML;
  const uy = 0;
  const uz = -sinML;

  const vx = sinML * sinCC;
  const vy = cosCC;
  const vz = cosML * sinCC;

  const dx0 = sinML * cosCC;
  const dy0 = -sinCC;
  const dz0 = -cosML * cosCC;

  const samples = 9;
  let outside = 0;
  const total = samples * samples;

  for (let iy = 0; iy < samples; iy++) {
    const sy = ((iy + 0.5) / samples - 0.5) * 2 * colHalfH;
    for (let ix = 0; ix < samples; ix++) {
      const sx = ((ix + 0.5) / samples - 0.5) * 2 * colHalfW;
      const rx = dx0 * sid + ux * sx + vx * sy;
      const ry = dy0 * sid + uy * sx + vy * sy;
      const rz = dz0 * sid + uz * sx + vz * sy;

      if (rz >= -1e-4) {
        outside++;
        continue;
      }

      const t = -sid / rz;
      const hx = ox + rx * t;
      const hy = oy + ry * t;

      if (Math.abs(hx) > detHalfW || Math.abs(hy) > detHalfH) {
        outside++;
      }
    }
  }

  return outside / total;
}

/**
 * Educational dosimetry and radiographic geometry metrics derived from
 * current machine settings and the generated polychromatic spectrum.
 */
export function computeDoseMetrics(params: MachineParams, spectrum: XRaySpectrum): DoseMetrics {
  const ref = EXAM_REF[params.exam];
  const sidCm = Math.max(20, Number.isFinite(params.sidCm) ? params.sidCm : ref.refSidCm);
  const oidCm = Math.max(0, Number.isFinite(params.oidCm) ? params.oidCm : 0);
  // Explicit safety guard even when callers pass oidCm >= sidCm
  const sodCm = Math.max(5, sidCm - oidCm);
  const ssdCm = Math.max(5, sodCm - ref.thicknessCm);

  const safeKvp = Math.max(40, Math.min(150, Number.isFinite(params.kvp) ? params.kvp : ref.refKvp));
  const safeMas = Math.max(0.5, Math.min(400, Number.isFinite(params.mas) ? params.mas : ref.refMas));
  const safeFilter = Math.max(0, Math.min(6, Number.isFinite(params.addedFilterMm) ? params.addedFilterMm : 1.5));
  const colWCm = Math.max(5, Math.min(43, Number.isFinite(params.collimationWCm) ? params.collimationWCm : 30));
  const colHCm = Math.max(5, Math.min(43, Number.isFinite(params.collimationHCm) ? params.collimationHCm : 30));

  // Filtration attenuation factor relative to nominal 1.5 mm added Al
  const filtrationFactor = Math.exp(-0.22 * (safeFilter - 1.5));

  // Educational Entrance Skin Dose (mGy)
  const esdMgy = 0.065 * safeMas * Math.pow(safeKvp / 80, 2.2) * filtrationFactor * Math.pow(100 / ssdCm, 2);

  // Dose Area Product (µGy·m²): linear in collimated field area, essentially independent of SSD
  const skinScale = Math.min(1, ssdCm / sidCm);
  const skinAreaCm2 = colWCm * skinScale * (colHCm * skinScale);
  const dapUGym2 = esdMgy * skinAreaCm2 * 0.1;

  // Geometry
  const magnification = sidCm / sodCm;
  const focalSpotMm = params.focalSpot === 'small' ? 0.6 : 1.2;
  const unsharpnessMm = focalSpotMm * (oidCm / sodCm);

  const detMaxCm = Math.max(ref.detectorSizeCm[0], ref.detectorSizeCm[1]);
  const pixelPitchMm = (detMaxCm * 10) / 512;
  const blurMultiplier = params.blurScale === 'educational' ? 3.5 : 1.0;
  const effectiveBlurPx = (unsharpnessMm / pixelPitchMm) * blurMultiplier;

  // Grid cutoff & Cone-Cut
  const gridCutoffFactor = computeGridCutoffFactor(params.grid, params.angleMLDeg, params.offsetXCm, sidCm);
  const isGridCutoff = params.grid !== 'off' && gridCutoffFactor < 0.85;
  const coneCutRatio = computeConeCutRatio(params, ref.detectorSizeCm);
  const isConeCut = coneCutRatio > 0.05;

  // Exposure Index anchored to ~300 at exam reference defaults
  const refSignal = getExamReferenceDetectorSignal(params.exam);
  const curSignal = computeRepresentativeSignal(params.exam, spectrum, params.grid, sidCm, gridCutoffFactor);
  const ei = Math.max(0, 300 * (curSignal / refSignal));
  const eiStatus: EiStatus = ei < 160 ? 'under' : ei > 460 ? 'over' : 'optimal';

  // Effective field footprint projected on detector accounting for mild tube tilt
  const cosCC = Math.max(0.5, Math.cos(((Number.isFinite(params.angleCCDeg) ? params.angleCCDeg : 0) * Math.PI) / 180));
  const cosML = Math.max(0.5, Math.cos(((Number.isFinite(params.angleMLDeg) ? params.angleMLDeg : 0) * Math.PI) / 180));
  const fieldWidthCm = colWCm / cosML;
  const fieldHeightCm = colHCm / cosCC;

  return {
    esdMgy: Number.isFinite(esdMgy) ? esdMgy : 0,
    dapUGym2: Number.isFinite(dapUGym2) ? dapUGym2 : 0,
    ei: Number.isFinite(ei) ? ei : 0,
    eiStatus,
    magnification: Number.isFinite(magnification) ? magnification : 1,
    unsharpnessMm: Number.isFinite(unsharpnessMm) ? unsharpnessMm : 0,
    effectiveBlurPx: Number.isFinite(effectiveBlurPx) ? effectiveBlurPx : 0,
    ssdCm,
    sodCm,
    fieldWidthCm,
    fieldHeightCm,
    hvlMmAl: spectrum.hvlMmAl,
    gridCutoffFactor,
    coneCutRatio,
    isGridCutoff,
    isConeCut,
  };
}
