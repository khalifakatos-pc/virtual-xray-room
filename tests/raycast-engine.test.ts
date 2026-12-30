import { describe, expect, it } from 'vitest';
import { MATERIAL_INDEX } from '../src/physics/materials';
import type { PhantomPrimitive } from '../src/physics/phantoms';
import {
  applyDisplayMapping,
  renderRadiographCPU,
  traceMaterialLengths,
} from '../src/physics/raycastEngine';
import { renderRadiograph } from '../src/physics/xrayShader';
import { DEFAULT_MACHINE_PARAMS, EXAM_DEFAULTS } from '../src/store/useLabStore';
import type { ExamId, MachineParams } from '../src/types/lab';

function medianOf(arr: Float32Array): number {
  const copy = Array.from(arr);
  copy.sort((a, b) => a - b);
  return copy[copy.length >> 1];
}

function stdDevOf(arr: Float32Array, x0: number, y0: number, w: number, h: number, stride: number): number {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const v = arr[y * stride + x];
      sum += v;
      sumSq += v * v;
      n++;
    }
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
}

function meanAbsDiff(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / a.length;
}

function gradientVariance(arr: Float32Array, size: number): number {
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const gx = arr[y * size + x + 1] - arr[y * size + x - 1];
      const gy = arr[(y + 1) * size + x] - arr[(y - 1) * size + x];
      const g = Math.hypot(gx, gy);
      sum += g;
      sumSq += g * g;
      n++;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

describe('Priority-Subtracted CSG Raycast (raycastEngine.ts)', () => {
  it('subtracts higher-priority bone sphere inside softTissue box with zero double-counting', () => {
    const prims: PhantomPrimitive[] = [
      {
        shape: 'box',
        material: 'softTissue',
        priority: 1,
        center: [0, 0, 10],
        halfExtents: [5, 5, 5], // 10 cm thick along z
      },
      {
        shape: 'ellipsoid',
        material: 'bone',
        priority: 3,
        center: [0, 0, 10],
        halfExtents: [2, 2, 2], // 4 cm diameter sphere
      },
    ];

    const lengths = traceMaterialLengths([0, 0, 50], [0, 0, -1], prims);
    expect(lengths[MATERIAL_INDEX.bone]).toBeCloseTo(4, 3);
    expect(lengths[MATERIAL_INDEX.softTissue]).toBeCloseTo(6, 3);
    expect(lengths[MATERIAL_INDEX.bone] + lengths[MATERIAL_INDEX.softTissue]).toBeCloseTo(10, 3);
  });

  it('handles hollow cortical shell primitives accurately', () => {
    const prims: PhantomPrimitive[] = [
      {
        shape: 'ellipsoid',
        material: 'bone',
        priority: 5,
        center: [0, 0, 10],
        halfExtents: [5, 5, 5],
        shellThicknessCm: 1,
      },
      {
        shape: 'ellipsoid',
        material: 'softTissue',
        priority: 2,
        center: [0, 0, 10],
        halfExtents: [4, 4, 4],
      },
    ];
    const lengths = traceMaterialLengths([0, 0, 40], [0, 0, -1], prims);
    expect(lengths[MATERIAL_INDEX.bone]).toBeCloseTo(2, 3); // 1 cm entry wall + 1 cm exit wall
    expect(lengths[MATERIAL_INDEX.softTissue]).toBeCloseTo(8, 3);
  });
});

describe('Radiograph Rendering & Physics Response', () => {
  it('renders all 12 exams cleanly in [0, 1] with meaningful interior contrast and optimal default EI on CPU backend', () => {
    const exams: ExamId[] = [
      'chest',
      'hand',
      'knee',
      'skull',
      'stepWedge',
      'shoulder',
      'elbow',
      'ankle',
      'pelvis',
      'abdomen',
      'cSpine',
      'lSpine',
    ];
    for (const exam of exams) {
      const params: MachineParams = { ...DEFAULT_MACHINE_PARAMS, ...EXAM_DEFAULTS[exam], exam };
      const res = renderRadiographCPU(params, { resolution: 48, seed: 7 });
      expect(res.backend).toBe('cpu');
      expect(res.metrics.ei, `${exam} default EI`).toBeGreaterThanOrEqual(220);
      expect(res.metrics.ei, `${exam} default EI`).toBeLessThanOrEqual(380);
      let min = 1;
      let max = 0;
      let innerMin = 1;
      let innerMax = 0;
      for (let i = 0; i < res.normalized.length; i++) {
        const v = res.normalized[i];
        expect(Number.isFinite(v)).toBe(true);
        if (v < min) min = v;
        if (v > max) max = v;
        if (res.rawDose[i] > 0) {
          if (v < innerMin) innerMin = v;
          if (v > innerMax) innerMax = v;
        }
      }
      expect(min).toBeGreaterThanOrEqual(0);
      expect(max).toBeLessThanOrEqual(1);
      expect(max - min).toBeGreaterThan(0.25);
      expect(innerMax - innerMin, `${exam} interior contrast`).toBeGreaterThan(0.35);
    }
  });

  it('shows strict attenuation monotonicity across step-wedge rows', () => {
    const params: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      ...EXAM_DEFAULTS.stepWedge,
      exam: 'stepWedge',
      proceduralDetail: false,
    };
    const size = 96;
    const res = renderRadiographCPU(params, { resolution: size, seed: 1 });
    const det = 32;
    const colXs = [-10.4, -5.2, 0, 5.2, 10.4];
    const rowYs = [10.4, 0, -10.4]; // Aluminum, Bone, Lead

    for (const wy of rowYs) {
      const py = Math.floor(((det * 0.5 - wy) / det) * size);
      let prev = Infinity;
      for (const wx of colXs) {
        const px = Math.floor(((wx + det * 0.5) / det) * size);
        const dose = res.rawDose[py * size + px];
        expect(dose).toBeLessThan(prev);
        prev = dose;
      }
    }
  });

  it('shifts brightness in fixed mode and anchors median + lowers noise in dr-auto mode', () => {
    const fixedLow: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      collimationWCm: 43,
      collimationHCm: 43,
      mas: 1,
      displayMode: 'fixed',
    };
    const fixedHigh: MachineParams = { ...fixedLow, mas: 20, displayMode: 'fixed' };
    const autoLow: MachineParams = { ...fixedLow, mas: 1, displayMode: 'dr-auto' };
    const autoHigh: MachineParams = { ...fixedLow, mas: 20, displayMode: 'dr-auto' };

    const rFL = renderRadiographCPU(fixedLow, { resolution: 64, seed: 5 });
    const rFH = renderRadiographCPU(fixedHigh, { resolution: 64, seed: 5 });
    const rAL = renderRadiographCPU(autoLow, { resolution: 64, seed: 5 });
    const rAH = renderRadiographCPU(autoHigh, { resolution: 64, seed: 5 });

    // Higher mAs -> higher dose -> darker normalized brightness (lower value) in fixed mode
    expect(medianOf(rFL.normalized) - medianOf(rFH.normalized)).toBeGreaterThan(0.1);

    // DR auto anchors median near 0.5 ± 0.08
    expect(Math.abs(medianOf(rAL.normalized) - 0.5)).toBeLessThan(0.08);
    expect(Math.abs(medianOf(rAH.normalized) - 0.5)).toBeLessThan(0.08);

    // Quantum mottle noise drops in dr-auto when mAs increases 20x
    const noiseLow = stdDevOf(rAL.normalized, 14, 18, 12, 12, 64);
    const noiseHigh = stdDevOf(rAH.normalized, 14, 18, 12, 12, 64);
    expect(noiseHigh).toBeLessThan(noiseLow);
  });

  it('renders bright unexposed cone-cut border and handles 0 valid pixels safely', () => {
    const coneCut: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      offsetXCm: 25,
      angleMLDeg: 25,
      collimationWCm: 10,
      collimationHCm: 10,
      displayMode: 'dr-auto',
    };
    const res = renderRadiographCPU(coneCut, { resolution: 64, seed: 1 });
    expect(res.normalized[0]).toBeGreaterThanOrEqual(0.92);
    expect(res.normalized.every((v) => Number.isFinite(v))).toBe(true);

    // Direct 0-valid-pixel check in applyDisplayMapping
    const emptyDose = new Float32Array(16);
    const emptyMask = new Uint8Array(16);
    const mapped = applyDisplayMapping(emptyDose, emptyMask, coneCut, res.metrics);
    expect(mapped.normalized.every((v) => Number.isFinite(v) && v >= 0.95)).toBe(true);
  });

  it('lowers raw dose and raises bone-to-lung contrast when grid 8:1 is enabled', () => {
    const noGrid: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      grid: 'off',
      mas: 4,
      proceduralDetail: false,
    };
    const withGrid: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      grid: '8:1',
      mas: 4,
      proceduralDetail: false,
    };
    const size = 64;
    const rOff = renderRadiographCPU(noGrid, { resolution: size, seed: 3 });
    const rOn = renderRadiographCPU(withGrid, { resolution: size, seed: 3 });

    // Pick lung region (-7 cm, +2 cm) and spine bone region (0 cm, +2 cm)
    const det = 43;
    const py = Math.floor(((det * 0.5 - 2) / det) * size);
    const pxLung = Math.floor(((-7 + det * 0.5) / det) * size);
    const pxBone = Math.floor((det * 0.5 / det) * size);

    const lungOff = rOff.rawDose[py * size + pxLung];
    const boneOff = rOff.rawDose[py * size + pxBone];
    const lungOn = rOn.rawDose[py * size + pxLung];
    const boneOn = rOn.rawDose[py * size + pxBone];

    // Bucky factor lowers raw dose
    expect(lungOn).toBeLessThan(lungOff);
    // Scatter reduction increases bone-to-lung contrast ratio
    const contrastOff = (lungOff - boneOff) / lungOff;
    const contrastOn = (lungOn - boneOn) / lungOn;
    expect(contrastOn).toBeGreaterThan(contrastOff);
  });

  it('produces stronger blurring in educational (x3.5) mode than physical (x1.0) mode', () => {
    const edu: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      ...EXAM_DEFAULTS.hand,
      exam: 'hand',
      collimationWCm: 24,
      collimationHCm: 30,
      oidCm: 25,
      focalSpot: 'large',
      blurScale: 'educational',
      proceduralDetail: false,
    };
    const phys: MachineParams = { ...edu, blurScale: 'physical' };
    const size = 192;
    const rEdu = renderRadiographCPU(edu, { resolution: size, seed: 2 });
    const rPhys = renderRadiographCPU(phys, { resolution: size, seed: 2 });

    expect(gradientVariance(rEdu.normalized, size)).toBeLessThan(gradientVariance(rPhys.normalized, size));
  });

  it('produces distinct radiographs between PA/AP and AP/LAT projections', () => {
    // Compare PA vs AP at matched exposure (100 cm portable chest mAs ~1.0 -> optimal DR exposure)
    const chestPA: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      ...EXAM_DEFAULTS.chest,
      projection: 'PA',
      sidCm: 100,
      mas: 1.0,
      displayMode: 'dr-auto',
      proceduralDetail: false,
    };
    const chestAP: MachineParams = { ...chestPA, projection: 'AP' };
    expect(
      meanAbsDiff(
        renderRadiographCPU(chestPA, { resolution: 64, seed: 1 }).normalized,
        renderRadiographCPU(chestAP, { resolution: 64, seed: 1 }).normalized
      )
    ).toBeGreaterThan(0.02);

    // At 180 cm SID, anterior/posterior magnification differences remain measurable
    const chestPA180 = { ...chestPA, sidCm: 180, mas: 3.2 };
    const chestAP180 = { ...chestAP, sidCm: 180, mas: 3.2 };
    expect(
      meanAbsDiff(
        renderRadiographCPU(chestPA180, { resolution: 64, seed: 1 }).normalized,
        renderRadiographCPU(chestAP180, { resolution: 64, seed: 1 }).normalized
      )
    ).toBeGreaterThan(0.01);

    const kneeAP: MachineParams = { ...DEFAULT_MACHINE_PARAMS, ...EXAM_DEFAULTS.knee, projection: 'AP', proceduralDetail: false };
    const kneeLAT: MachineParams = { ...kneeAP, projection: 'LAT' };
    expect(
      meanAbsDiff(
        renderRadiographCPU(kneeAP, { resolution: 64, seed: 1 }).normalized,
        renderRadiographCPU(kneeLAT, { resolution: 64, seed: 1 }).normalized
      )
    ).toBeGreaterThan(0.02);
  });

  it('transparently falls back to CPU backend in jsdom without WebGL2', () => {
    const res = renderRadiograph(DEFAULT_MACHINE_PARAMS, { resolution: 64, seed: 9 });
    expect(res.backend).toBe('cpu');
    expect(res.normalized.length).toBe(64 * 64);
  });

  it('renders 256x256 CPU chest preview within desktop performance budget', () => {
    const t0 = performance.now();
    const res = renderRadiographCPU(DEFAULT_MACHINE_PARAMS, { resolution: 256, seed: 11 });
    const elapsedMs = performance.now() - t0;
    // Allow slight CI headroom; log actual measured speed for verification
    console.info(`CPU 256x256 chest render time: ${elapsedMs.toFixed(1)} ms`);
    expect(res.normalized.length).toBe(256 * 256);
    expect(elapsedMs).toBeLessThan(1500);
  });
});
