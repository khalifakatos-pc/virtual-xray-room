import type { DoseMetrics, MachineParams, Vec3 } from '../types/lab';
import {
  computeDoseMetrics,
  getExamReferenceDetectorSignal,
  getGridBuckyFactor,
  getGridScatterFactor,
} from './dosimetry';
import {
  getLinearAttenuation,
  MATERIAL_INDEX,
  NUM_MATERIALS,
} from './materials';
import {
  getBeamGeometry,
  getPhantomPrimitives,
  type PhantomPrimitive,
} from './phantoms';
import { generateSpectrum, type XRaySpectrum } from './spectrum';

export interface RenderOptions {
  resolution: number;
  seed?: number;
  useProceduralDetail?: boolean;
}

export interface RadiographResult {
  width: number;
  height: number;
  normalized: Float32Array;
  rawDose: Float32Array;
  saturatedMask: Uint8Array;
  starvedMask: Uint8Array;
  metrics: DoseMetrics;
  spectrum: XRaySpectrum;
  backend: 'webgl2' | 'cpu';
}

interface CompiledPrimitive {
  shape: 0 | 1 | 2; // 0 ellipsoid, 1 box, 2 capsule
  matIdx: number;
  priority: number;
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
  ihx: number;
  ihy: number;
  ihz: number;
  hasShell: boolean;
  // World -> local rows (transpose of R = Rx * Ry * Rz)
  r00: number;
  r01: number;
  r02: number;
  r10: number;
  r11: number;
  r12: number;
  r20: number;
  r21: number;
  r22: number;
  boundRadius: number;
  boundRadiusSq: number;
}

const DEG_TO_RAD = Math.PI / 180;
const EPS = 1e-6;

function compilePrimitives(primitives: PhantomPrimitive[]): CompiledPrimitive[] {
  const out: CompiledPrimitive[] = [];

  for (let i = 0; i < primitives.length; i++) {
    const p = primitives[i];
    const [rxDeg, ryDeg, rzDeg] = p.rotationDeg ?? [0, 0, 0];
    const ax = rxDeg * DEG_TO_RAD;
    const ay = ryDeg * DEG_TO_RAD;
    const az = rzDeg * DEG_TO_RAD;

    const cx = Math.cos(ax);
    const sx = Math.sin(ax);
    const cy = Math.cos(ay);
    const sy = Math.sin(ay);
    const cz = Math.cos(az);
    const sz = Math.sin(az);

    // R = Rx * Ry * Rz (matches Three.js default Euler XYZ order)
    const m00 = cy * cz;
    const m01 = -cy * sz;
    const m02 = sy;
    const m10 = cx * sz + sx * sy * cz;
    const m11 = cx * cz - sx * sy * sz;
    const m12 = -sx * cy;
    const m20 = sx * sz - cx * sy * cz;
    const m21 = sx * cz + cx * sy * sz;
    const m22 = cx * cy;

    const hx = Math.max(1e-4, p.halfExtents[0]);
    const hy = Math.max(1e-4, p.halfExtents[1]);
    const hz = Math.max(1e-4, p.halfExtents[2]);

    const shell = p.shellThicknessCm ?? 0;
    const hasShell = shell > 1e-4 && shell < Math.min(hx, hy, hz);
    const ihx = hasShell ? Math.max(1e-4, hx - shell) : 0;
    const ihy = hasShell ? Math.max(1e-4, hy - shell) : 0;
    const ihz = hasShell ? Math.max(1e-4, hz - shell) : 0;

    let boundR = 0;
    if (p.shape === 'ellipsoid') {
      boundR = Math.max(hx, hy, hz);
    } else if (p.shape === 'box') {
      boundR = Math.sqrt(hx * hx + hy * hy + hz * hz);
    } else {
      // Capsule along Y with radius hx and half segment length hy
      boundR = hy + hx;
    }

    out.push({
      shape: p.shape === 'ellipsoid' ? 0 : p.shape === 'box' ? 1 : 2,
      matIdx: MATERIAL_INDEX[p.material],
      priority: p.priority,
      cx: p.center[0],
      cy: p.center[1],
      cz: p.center[2],
      hx,
      hy,
      hz,
      ihx,
      ihy,
      ihz,
      hasShell,
      // Transpose (world -> local)
      r00: m00,
      r01: m10,
      r02: m20,
      r10: m01,
      r11: m11,
      r12: m21,
      r20: m02,
      r21: m12,
      r22: m22,
      boundRadius: boundR,
      boundRadiusSq: boundR * boundR,
    });
  }

  return out;
}

// Reusable scratch buffers for zero-GC ray tracing
let tmpHit0 = 0;
let tmpHit1 = 0;

function intersectEllipsoid(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  hx: number,
  hy: number,
  hz: number
): boolean {
  const sox = ox / hx;
  const soy = oy / hy;
  const soz = oz / hz;
  const sdx = dx / hx;
  const sdy = dy / hy;
  const sdz = dz / hz;

  const a = sdx * sdx + sdy * sdy + sdz * sdz;
  if (a <= EPS) return false;
  const b = sox * sdx + soy * sdy + soz * sdz;
  const c = sox * sox + soy * soy + soz * soz - 1;
  const disc = b * b - a * c;
  if (disc <= 0) return false;
  const sq = Math.sqrt(disc);
  tmpHit0 = (-b - sq) / a;
  tmpHit1 = (-b + sq) / a;
  return tmpHit1 > 0;
}

function intersectBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  hx: number,
  hy: number,
  hz: number
): boolean {
  let tMin = -1e30;
  let tMax = 1e30;

  if (Math.abs(dx) < EPS) {
    if (Math.abs(ox) > hx) return false;
  } else {
    const inv = 1 / dx;
    let t0 = (-hx - ox) * inv;
    let t1 = (hx - ox) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < EPS) {
    if (Math.abs(oy) > hy) return false;
  } else {
    const inv = 1 / dy;
    let t0 = (-hy - oy) * inv;
    let t1 = (hy - oy) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < EPS) {
    if (Math.abs(oz) > hz) return false;
  } else {
    const inv = 1 / dz;
    let t0 = (-hz - oz) * inv;
    let t1 = (hz - oz) * inv;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    if (tMin > tMax) return false;
  }

  tmpHit0 = tMin;
  tmpHit1 = tMax;
  return tMax > 0 && tMax > tMin;
}

function intersectCapsule(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  r: number,
  halfLen: number
): boolean {
  let enter = 1e30;
  let exit = -1e30;
  const rSq = r * r;

  // Infinite cylinder around Y axis clamped to [-halfLen, +halfLen]
  const a = dx * dx + dz * dz;
  if (a > EPS) {
    const b = ox * dx + oz * dz;
    const c = ox * ox + oz * oz - rSq;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const t0 = (-b - sq) / a;
      const t1 = (-b + sq) / a;
      const y0 = oy + t0 * dy;
      const y1 = oy + t1 * dy;

      if (Math.abs(dy) < EPS) {
        if (Math.abs(oy) <= halfLen) {
          if (t0 < enter) enter = t0;
          if (t1 > exit) exit = t1;
        }
      } else {
        const tyA = (-halfLen - oy) / dy;
        const tyB = (halfLen - oy) / dy;
        const ty0 = tyA < tyB ? tyA : tyB;
        const ty1 = tyA < tyB ? tyB : tyA;
        const c0 = t0 > ty0 ? t0 : ty0;
        const c1 = t1 < ty1 ? t1 : ty1;
        if (c1 > c0) {
          if (c0 < enter) enter = c0;
          if (c1 > exit) exit = c1;
        }
      }
      void y0;
      void y1;
    }
  }

  // Spherical end caps at (0, +halfLen, 0) and (0, -halfLen, 0)
  const dLenSq = dx * dx + dy * dy + dz * dz;
  if (dLenSq > EPS) {
    for (let s = -1; s <= 1; s += 2) {
      const cy = s * halfLen;
      const oyS = oy - cy;
      const b = ox * dx + oyS * dy + oz * dz;
      const c = ox * ox + oyS * oyS + oz * oz - rSq;
      const disc = b * b - dLenSq * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const t0 = (-b - sq) / dLenSq;
        const t1 = (-b + sq) / dLenSq;
        if (t0 < enter) enter = t0;
        if (t1 > exit) exit = t1;
      }
    }
  }

  if (exit <= enter || exit <= 0) return false;
  tmpHit0 = enter;
  tmpHit1 = exit;
  return true;
}

function intersectShape(
  shape: 0 | 1 | 2,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  hx: number,
  hy: number,
  hz: number
): boolean {
  if (shape === 0) return intersectEllipsoid(ox, oy, oz, dx, dy, dz, hx, hy, hz);
  if (shape === 1) return intersectBox(ox, oy, oz, dx, dy, dz, hx, hy, hz);
  return intersectCapsule(ox, oy, oz, dx, dy, dz, hx, hy);
}

interface IntervalScratch {
  starts: Float64Array;
  ends: Float64Array;
  priorities: Float64Array;
  matIdx: Uint8Array;
  events: Float64Array;
}

function createScratch(maxIntervals = 256): IntervalScratch {
  return {
    starts: new Float64Array(maxIntervals),
    ends: new Float64Array(maxIntervals),
    priorities: new Float64Array(maxIntervals),
    matIdx: new Uint8Array(maxIntervals),
    events: new Float64Array(maxIntervals * 2),
  };
}

function traceCompiled(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  compiled: CompiledPrimitive[],
  outLengths: Float32Array,
  scratch: IntervalScratch
): void {
  outLengths.fill(0);
  let count = 0;
  let eventCount = 0;
  const maxCap = scratch.starts.length;

  for (let i = 0; i < compiled.length; i++) {
    const p = compiled[i];
    // Fast bounding-sphere rejection
    const pcx = p.cx - ox;
    const pcy = p.cy - oy;
    const pcz = p.cz - oz;
    const proj = pcx * dx + pcy * dy + pcz * dz;
    if (proj < -p.boundRadius || proj > maxDist + p.boundRadius) {
      continue;
    }
    const distSq = pcx * pcx + pcy * pcy + pcz * pcz - proj * proj;
    if (distSq > p.boundRadiusSq) continue;

    // Transform ray into primitive local frame
    const rx = -pcx;
    const ry = -pcy;
    const rz = -pcz;
    const lox = p.r00 * rx + p.r01 * ry + p.r02 * rz;
    const loy = p.r10 * rx + p.r11 * ry + p.r12 * rz;
    const loz = p.r20 * rx + p.r21 * ry + p.r22 * rz;
    const ldx = p.r00 * dx + p.r01 * dy + p.r02 * dz;
    const ldy = p.r10 * dx + p.r11 * dy + p.r12 * dz;
    const ldz = p.r20 * dx + p.r21 * dy + p.r22 * dz;

    if (!intersectShape(p.shape, lox, loy, loz, ldx, ldy, ldz, p.hx, p.hy, p.hz)) {
      continue;
    }

    const out0 = tmpHit0 < 0 ? 0 : tmpHit0;
    const out1 = tmpHit1 > maxDist ? maxDist : tmpHit1;
    if (out1 - out0 <= EPS) continue;

    if (!p.hasShell) {
      if (count < maxCap) {
        scratch.starts[count] = out0;
        scratch.ends[count] = out1;
        scratch.priorities[count] = p.priority;
        scratch.matIdx[count] = p.matIdx;
        scratch.events[eventCount++] = out0;
        scratch.events[eventCount++] = out1;
        count++;
      }
    } else {
      if (intersectShape(p.shape, lox, loy, loz, ldx, ldy, ldz, p.ihx, p.ihy, p.ihz)) {
        const in0 = tmpHit0 < out0 ? out0 : tmpHit0;
        const in1 = tmpHit1 > out1 ? out1 : tmpHit1;
        if (in1 - in0 > EPS) {
          if (in0 - out0 > EPS && count < maxCap) {
            scratch.starts[count] = out0;
            scratch.ends[count] = in0;
            scratch.priorities[count] = p.priority;
            scratch.matIdx[count] = p.matIdx;
            scratch.events[eventCount++] = out0;
            scratch.events[eventCount++] = in0;
            count++;
          }
          if (out1 - in1 > EPS && count < maxCap) {
            scratch.starts[count] = in1;
            scratch.ends[count] = out1;
            scratch.priorities[count] = p.priority;
            scratch.matIdx[count] = p.matIdx;
            scratch.events[eventCount++] = in1;
            scratch.events[eventCount++] = out1;
            count++;
          }
          continue;
        }
      }
      if (count < maxCap) {
        scratch.starts[count] = out0;
        scratch.ends[count] = out1;
        scratch.priorities[count] = p.priority;
        scratch.matIdx[count] = p.matIdx;
        scratch.events[eventCount++] = out0;
        scratch.events[eventCount++] = out1;
        count++;
      }
    }
  }

  if (count === 0) return;

  // Insertion sort event endpoints (tiny array, zero allocations)
  const ev = scratch.events;
  for (let i = 1; i < eventCount; i++) {
    const key = ev[i];
    let j = i - 1;
    while (j >= 0 && ev[j] > key) {
      ev[j + 1] = ev[j];
      j--;
    }
    ev[j + 1] = key;
  }

  // Exact priority-subtracted interval partition -> zero double counting
  for (let e = 0; e < eventCount - 1; e++) {
    const a = ev[e];
    const b = ev[e + 1];
    const len = b - a;
    if (len <= EPS) continue;
    const mid = 0.5 * (a + b);

    let bestPrio = -1e9;
    let bestMat = -1;
    for (let k = 0; k < count; k++) {
      if (scratch.starts[k] <= mid && mid <= scratch.ends[k]) {
        const pr = scratch.priorities[k];
        if (pr >= bestPrio) {
          bestPrio = pr;
          bestMat = scratch.matIdx[k];
        }
      }
    }

    if (bestMat >= 0) {
      outLengths[bestMat] += len;
    }
  }
}

/**
 * Traces a single ray through overlapping 3D phantom primitives using priority-subtracted
 * interval CSG and returns exact path lengths (cm) for each MaterialId index.
 */
export function traceMaterialLengths(
  origin: Vec3,
  dir: Vec3,
  primitives: PhantomPrimitive[]
): Float32Array {
  const len = Math.hypot(dir[0], dir[1], dir[2]);
  const out = new Float32Array(NUM_MATERIALS);
  if (len <= EPS || primitives.length === 0) return out;
  const compiled = compilePrimitives(primitives);
  const scratch = createScratch(Math.max(64, primitives.length * 2));
  traceCompiled(
    origin[0],
    origin[1],
    origin[2],
    dir[0] / len,
    dir[1] / len,
    dir[2] / len,
    1e4,
    compiled,
    out,
    scratch
  );
  return out;
}

function detectorEfficiency(energyKeV: number): number {
  return Math.min(0.98, 0.35 + 0.65 * Math.exp(-Math.pow(Math.max(0, energyKeV - 35) / 78, 1.45)));
}

function hash2D(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2D(xi, yi, seed);
  const b = hash2D(xi + 1, yi, seed);
  const c = hash2D(xi, yi + 1, seed);
  const d = hash2D(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2D(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x, y, seed) * 0.55 +
    valueNoise2D(x * 2.13 + 7.1, y * 2.09 + 3.7, seed + 17) * 0.3 +
    valueNoise2D(x * 4.31 - 2.3, y * 4.27 + 9.1, seed + 41) * 0.15
  );
}

/**
 * Applies separable Gaussian blur simulating geometric focal-spot unsharpness.
 */
function applyGaussianBlur(
  data: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  sigmaPx: number
): void {
  if (sigmaPx < 0.2) return;
  const radius = Math.min(12, Math.max(1, Math.ceil(sigmaPx * 2.5)));
  const kernel = new Float32Array(radius * 2 + 1);
  let kSum = 0;
  const inv2s2 = 1 / (2 * sigmaPx * sigmaPx);
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-i * i * inv2s2);
    kernel[i + radius] = w;
    kSum += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const tmp = new Float32Array(data.length);

  // Horizontal pass (clamp strictly within exposed pixels so collimation borders remain crisp)
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] === 0) {
        tmp[row + x] = 0;
        continue;
      }
      let acc = 0;
      let wAcc = 0;
      for (let k = -radius; k <= radius; k++) {
        const xx = Math.min(width - 1, Math.max(0, x + k));
        if (mask[row + xx] === 0) continue;
        const w = kernel[k + radius];
        acc += data[row + xx] * w;
        wAcc += w;
      }
      tmp[row + x] = wAcc > 0 ? acc / wAcc : data[row + x];
    }
  }

  // Vertical pass
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (mask[row + x] === 0) {
        data[row + x] = 0;
        continue;
      }
      let acc = 0;
      let wAcc = 0;
      for (let k = -radius; k <= radius; k++) {
        const yy = Math.min(height - 1, Math.max(0, y + k));
        const idx = yy * width + x;
        if (mask[idx] === 0) continue;
        const w = kernel[k + radius];
        acc += tmp[idx] * w;
        wAcc += w;
      }
      data[row + x] = wAcc > 0 ? acc / wAcc : tmp[row + x];
    }
  }
}

/**
 * Deterministic seeded Box-Muller normal sample for repeatable quantum mottle noise.
 */
function seededGaussian(index: number, seed: number): number {
  const u1 = Math.max(1e-6, hash2D(index, seed, 13));
  const u2 = hash2D(index, seed, 97);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Post-processes primary raw detector fluence with low-frequency scatter, grid cleanup,
 * focal-spot unsharpness blur, and deterministic Poisson-like quantum mottle noise.
 */
export function postProcessDetectorBuffer(
  rawPrimary: Float32Array,
  maskInsideCollimation: Uint8Array,
  width: number,
  height: number,
  params: MachineParams,
  metrics: DoseMetrics,
  seed: number,
  softTissueMeanCm: number
): Float32Array {
  const n = width * height;
  const out = new Float32Array(n);

  // Compute global primary mean inside collimation to estimate smooth scatter pedestal
  let sumPrimary = 0;
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    if (maskInsideCollimation[i] === 1) {
      sumPrimary += rawPrimary[i];
      validCount++;
    }
  }

  const refSignal = getExamReferenceDetectorSignal(params.exam);
  const gridBucky = getGridBuckyFactor(params.grid);
  const gridScatter = getGridScatterFactor(params.grid);

  const areaFrac = (params.collimationWCm * params.collimationHCm) / (43 * 43);
  const kvpFactor = Math.pow(params.kvp / 80, 0.8);
  const scatterToPrimaryBase =
    Math.min(1.8, (0.04 + 0.042 * softTissueMeanCm) * (0.35 + 1.35 * areaFrac) * kvpFactor);
  const meanPrimary = validCount > 0 ? sumPrimary / validCount : 0;
  const scatterBase = meanPrimary * scatterToPrimaryBase * gridScatter;

  // Spatial grid cutoff gradient along X (lateral) if angled/offset across grid lines
  const crossAngle =
    params.grid === 'off'
      ? 0
      : Math.abs(params.angleMLDeg) + Math.abs(params.offsetXCm / Math.max(20, params.sidCm)) * 20;
  const cutoffFactor = metrics.gridCutoffFactor;

  for (let y = 0; y < height; y++) {
    const ny = (y / Math.max(1, height - 1) - 0.5) * 2;
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const i = row + x;
      if (maskInsideCollimation[i] === 0) {
        out[i] = 0;
        continue;
      }
      const nx = (x / Math.max(1, width - 1) - 0.5) * 2;
      // Smooth low-frequency scatter dome peaking slightly toward field center
      const dome = 0.72 + 0.42 * Math.max(0, 1 - (nx * nx + ny * ny) * 0.55);
      const spatialCutoff =
        crossAngle > 0.5
          ? Math.max(0.1, cutoffFactor * (1 - 0.18 * Math.min(1, crossAngle / 20) * Math.abs(nx)))
          : cutoffFactor;

      const primaryWithGrid = rawPrimary[i] * gridBucky * spatialCutoff;
      const scatterWithGrid = scatterBase * dome * spatialCutoff;
      out[i] = Math.max(0, primaryWithGrid + scatterWithGrid);
    }
  }

  // Focal spot geometric unsharpness blur scaled to current render resolution
  const sigmaPx = metrics.effectiveBlurPx * (width / 512);
  applyGaussianBlur(out, maskInsideCollimation, width, height, sigmaPx);

  // Deterministic quantum mottle noise scaling with 1 / sqrt(photons)
  const photonScale = 950 / Math.max(1e-9, refSignal);
  for (let i = 0; i < n; i++) {
    if (maskInsideCollimation[i] === 0) continue;
    const d = out[i];
    if (d <= 0) continue;
    const expectedPhotons = Math.max(4, d * photonScale);
    const relNoise = seededGaussian(i, seed) / Math.sqrt(expectedPhotons);
    out[i] = Math.max(1e-8, d * (1 + relNoise));
  }

  return out;
}

/**
 * Maps raw detector dose into radiographic display intensity [0, 1] using standard
 * inverted radiographic convention:
 *   0 dose (lead shielding / outside collimator blades) -> bright white (~0.98)
 *   high dose (open air beam) -> dark black (~0.0)
 *
 * Supports dual modes:
 *   - 'fixed': anchored to exam reference exposure (shows over/under exposure directly)
 *   - 'dr-auto': anchored to median valid anatomy dose (~0.50), zero-safe on full cone-cut
 */
export function applyDisplayMapping(
  rawDose: Float32Array,
  maskInsideCollimation: Uint8Array,
  params: MachineParams,
  _metrics: DoseMetrics
): { normalized: Float32Array; saturatedMask: Uint8Array; starvedMask: Uint8Array } {
  const n = rawDose.length;
  const normalized = new Float32Array(n);
  const saturatedMask = new Uint8Array(n);
  const starvedMask = new Uint8Array(n);

  const refSignal = Math.max(1e-9, getExamReferenceDetectorSignal(params.exam));
  const satThreshold = refSignal * 18;
  const starveThreshold = refSignal * 0.025;

  let centerLog = Math.log(refSignal);
  if (params.displayMode === 'dr-auto') {
    // Collect valid anatomy pixels (subsampled if huge for speed)
    const valid: number[] = [];
    const step = Math.max(1, Math.floor(n / 16384));
    for (let i = 0; i < n; i += step) {
      if (maskInsideCollimation[i] === 1 && rawDose[i] > 1e-10) {
        valid.push(rawDose[i]);
      }
    }
    if (valid.length > 0) {
      valid.sort((a, b) => a - b);
      const median = valid[valid.length >> 1];
      centerLog = Math.log(Math.max(1e-10, median));
    }
  }

  // Diagnostic log dynamic range tuned per exam so anatomy fills [0.05, 0.92]
  const halfSpanLog =
    params.exam === 'chest'
      ? 1.55
      : params.exam === 'hand'
        ? 1.25
        : params.exam === 'knee'
          ? 1.15
          : params.exam === 'skull'
            ? 2.05
            : 2.1;
  const invSpan = 1 / (2 * halfSpanLog);
  const logMin = centerLog - halfSpanLog;

  for (let i = 0; i < n; i++) {
    if (maskInsideCollimation[i] === 0) {
      // Crisp bright unexposed radiographic border outside lead collimator blades
      normalized[i] = 0.98;
      continue;
    }

    const d = rawDose[i];
    if (d >= satThreshold) saturatedMask[i] = 1;
    if (d <= starveThreshold) starvedMask[i] = 1;

    const logD = Math.log(Math.max(1e-10, d));
    const t = (logD - logMin) * invSpan;
    const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
    // Invert so zero-dose lead/thick bone -> white (1), high-dose open air -> black (0)
    normalized[i] = 1 - clamped;
  }

  return { normalized, saturatedMask, starvedMask };
}

/**
 * Pure TypeScript reference implementation of the divergent-ray polychromatic
 * Beer-Lambert radiograph renderer (also used seamlessly as WebGL2 fallback and Worker core).
 */
export function renderRadiographCPU(
  params: MachineParams,
  options: RenderOptions = { resolution: 256 }
): RadiographResult {
  const width = Math.max(32, Math.min(1024, Math.round(options.resolution)));
  const height = width;
  const seed = options.seed ?? 42;
  const useProcedural = options.useProceduralDetail ?? params.proceduralDetail;

  const spectrum = generateSpectrum(params.kvp, params.mas, params.addedFilterMm, 'high-frequency');
  const metrics = computeDoseMetrics(params, spectrum);
  const phantom = getPhantomPrimitives(params.exam, params.projection, params.implantEnabled);
  const beam = getBeamGeometry(params);
  const compiled = compilePrimitives(phantom.primitives);

  const [fx, fy, fz] = beam.focalSpot;
  const sid = fz;
  const [detW, detH] = beam.detectorSizeCm;
  const detHalfW = detW * 0.5;
  const detHalfH = detH * 0.5;

  // Orthonormal collimator basis matching getBeamGeometry / dosimetry
  const cc = (Number.isFinite(params.angleCCDeg) ? params.angleCCDeg : 0) * DEG_TO_RAD;
  const ml = (Number.isFinite(params.angleMLDeg) ? params.angleMLDeg : 0) * DEG_TO_RAD;
  const cosCC = Math.cos(cc);
  const sinCC = Math.sin(cc);
  const cosML = Math.cos(ml);
  const sinML = Math.sin(ml);

  const ux = cosML;
  const uy = 0;
  const uz = -sinML;
  const vx = sinML * sinCC;
  const vy = cosCC;
  const vz = cosML * sinCC;
  const dx0 = sinML * cosCC;
  const dy0 = -sinCC;
  const dz0 = -cosML * cosCC;

  const colSlopeW = beam.colHalfW / sid;
  const colSlopeH = beam.colHalfH / sid;
  const refSidSq = phantom.referenceSidCm * phantom.referenceSidCm;

  // Precompute band weights & flat μ lookup table [band * NUM_MATERIALS + mat]
  const bands = spectrum.bands;
  const numBands = bands.length;
  const bandWeights = new Float32Array(numBands);
  const muTable = new Float32Array(numBands * NUM_MATERIALS);
  const matIds = ['air', 'lung', 'adipose', 'softTissue', 'bone', 'aluminum', 'titanium', 'iodine', 'barium', 'lead'] as const;

  for (let b = 0; b < numBands; b++) {
    const e = bands[b].energyKeV;
    bandWeights[b] = bands[b].fluence * e * detectorEfficiency(e);
    const base = b * NUM_MATERIALS;
    for (let m = 0; m < NUM_MATERIALS; m++) {
      muTable[base + m] = getLinearAttenuation(matIds[m], e);
    }
  }

  const totalPixels = width * height;
  const rawPrimary = new Float32Array(totalPixels);
  const insideCol = new Uint8Array(totalPixels);
  const matLengths = new Float32Array(NUM_MATERIALS);
  const scratch = createScratch(Math.max(128, compiled.length * 2));

  const lungIdx = MATERIAL_INDEX.lung;
  const softIdx = MATERIAL_INDEX.softTissue;
  const boneIdx = MATERIAL_INDEX.bone;
  const activeMats = new Uint8Array(NUM_MATERIALS);

  let softTissueAccum = 0;
  let validPixelCount = 0;

  for (let py = 0; py < height; py++) {
    // Top row of canvas = superior (+y), bottom row = inferior (-y)
    const detY = detHalfH - ((py + 0.5) / height) * detH;
    const ryBase = detY - fy;
    const rzBase = -fz;
    const rowOffset = py * width;

    for (let px = 0; px < width; px++) {
      // Left-to-right = patient right (-x) to left (+x)
      const detX = -detHalfW + ((px + 0.5) / width) * detW;
      const rx = detX - fx;
      const distSq = rx * rx + ryBase * ryBase + rzBase * rzBase;
      const dist = Math.sqrt(distSq);
      const invDist = 1 / dist;
      const dx = rx * invDist;
      const dy = ryBase * invDist;
      const dz = rzBase * invDist;

      const idx = rowOffset + px;

      // Collimator rectangular blade clipping check in collimator frame
      const fwd = dx * dx0 + dy * dy0 + dz * dz0;
      if (fwd <= 0.05) {
        insideCol[idx] = 0;
        continue;
      }
      const slopeU = Math.abs((dx * ux + dy * uy + dz * uz) / fwd);
      const slopeV = (dx * vx + dy * vy + dz * vz) / fwd;
      if (slopeU > colSlopeW || Math.abs(slopeV) > colSlopeH) {
        insideCol[idx] = 0;
        continue;
      }

      insideCol[idx] = 1;

      traceCompiled(fx, fy, fz, dx, dy, dz, dist, compiled, matLengths, scratch);

      // Optional subtle procedural anatomical texture inside lung & bone masks (disclosed in UI)
      if (useProcedural) {
        if (matLengths[lungIdx] > 0.6) {
          const vasc = fbm2D(detX * 0.42 + 12, detY * 0.42 - 8, seed + 3);
          const streak = Math.sin(detY * 1.1 + detX * 0.55 + vasc * 4.5) * 0.5 + 0.5;
          matLengths[lungIdx] *= 0.94 + 0.14 * vasc + 0.06 * streak;
        }
        if (matLengths[boneIdx] > 0.25) {
          const trab = fbm2D(detX * 1.35 - 5, detY * 1.35 + 11, seed + 7);
          matLengths[boneIdx] *= 0.95 + 0.1 * trab;
        }
      }

      softTissueAccum += matLengths[softIdx];
      validPixelCount++;

      // Collect non-zero material indices for fast inner energy loop
      let nonZeroCount = 0;
      for (let m = 0; m < NUM_MATERIALS; m++) {
        if (matLengths[m] > 1e-5) {
          activeMats[nonZeroCount++] = m;
        }
      }

      // Polychromatic Beer-Lambert integration
      let primary = 0;
      if (nonZeroCount === 0) {
        for (let b = 0; b < numBands; b++) primary += bandWeights[b];
      } else {
        for (let b = 0; b < numBands; b++) {
          const base = b * NUM_MATERIALS;
          let sumMuL = 0;
          for (let k = 0; k < nonZeroCount; k++) {
            const m = activeMats[k];
            sumMuL += muTable[base + m] * matLengths[m];
          }
          primary += bandWeights[b] * Math.exp(-sumMuL);
        }
      }

      // Anode heel effect (~±14% along craniocaudal anode-cathode axis)
      const heel = 1 - 0.14 * Math.max(-1, Math.min(1, slopeV / 0.16));
      const invSq = refSidSq / distSq;
      rawPrimary[idx] = primary * invSq * heel;
    }
  }

  const meanSoftCm = validPixelCount > 0 ? softTissueAccum / validPixelCount : phantom.referenceThicknessCm * 0.5;
  const rawDose = postProcessDetectorBuffer(
    rawPrimary,
    insideCol,
    width,
    height,
    params,
    metrics,
    seed,
    meanSoftCm
  );
  const { normalized, saturatedMask, starvedMask } = applyDisplayMapping(
    rawDose,
    insideCol,
    params,
    metrics
  );

  return {
    width,
    height,
    normalized,
    rawDose,
    saturatedMask,
    starvedMask,
    metrics,
    spectrum,
    backend: 'cpu',
  };
}
