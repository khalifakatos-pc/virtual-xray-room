import type { MachineParams, StationId, Vec3 } from '../types/lab';

export const ROOM_DIMS = {
  width: 6.6,
  height: 3.45,
  depth: 5.8,
  railY: 3.3,
  bridgeY: 3.18,
  carriageY: 3.08,
  tableTopY: 0.78,
  tableWidthX: 2.16,
  tableDepthZ: 0.8,
  buckyWallZ: -2.35,
} as const;

export interface StationFrame {
  station: StationId;
  detectorCenter: Vec3;
  /** Unit normal pointing from detector plane toward the X-ray tube source. */
  detectorNormal: Vec3;
  /** Unit lateral axis (X in phantom/detector coords). */
  detectorU: Vec3;
  /** Unit craniocaudal axis (Y in phantom/detector coords). */
  detectorV: Vec3;
  /** Nominal beam direction at zero tube angulation (-detectorNormal). */
  defaultBeamDir: Vec3;
}

/**
 * Right-handed orthonormal detector station frames (U × V === detectorNormal).
 * - table: horizontal detector at Y=0.72 m inside tabletop Bucky; beam shoots straight down -Y.
 * - bucky: vertical detector at Z=-2.10 m on north wall; beam shoots horizontally along -Z.
 */
export const STATION_FRAMES: Record<StationId, StationFrame> = {
  table: {
    station: 'table',
    detectorCenter: [0, 0.72, 0.58],
    detectorNormal: [0, 1, 0],
    detectorU: [0, 0, 1],
    detectorV: [1, 0, 0],
    defaultBeamDir: [0, -1, 0],
  },
  bucky: {
    station: 'bucky',
    detectorCenter: [0, 1.32, -2.1],
    detectorNormal: [0, 0, 1],
    detectorU: [1, 0, 0],
    detectorV: [0, 1, 0],
    defaultBeamDir: [0, 0, -1],
  },
};

export interface TubeWorldPose {
  station: StationId;
  focalSpot: Vec3;
  detectorCenter: Vec3;
  detectorNormal: Vec3;
  /** Right-handed tube local X axis (collimator width / lateral). */
  axisU: Vec3;
  /** Right-handed tube local Y axis (collimator height / craniocaudal). */
  axisV: Vec3;
  /** Right-handed tube local Z axis (pointing back from focal spot away from beam = -beamDir). */
  axisBack: Vec3;
  /** Unit direction of central ray exiting the collimator. */
  beamDir: Vec3;
  sidM: number;
  offsetXM: number;
  offsetYM: number;
  angleCCRad: number;
  angleMLRad: number;
  /** Crane bridge Z & carriage X coordinates in room space (meters). */
  craneX: number;
  craneZ: number;
  columnLengthM: number;
}

export interface DragProjectionInput {
  station: StationId;
  mode: 'xy' | 'sid';
  worldPoint: Vec3;
  currentParams: MachineParams;
  anchorWorldPoint?: Vec3;
  anchorOffsetXCm?: number;
  anchorOffsetYCm?: number;
  anchorSidCm?: number;
}

export interface LightFieldProjection {
  corners: [Vec3, Vec3, Vec3, Vec3];
  center: Vec3;
  hitValid: boolean;
}

export function clampValue(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function normalize(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  if (len < 1e-8) return [0, 0, 1];
  return [a[0] / len, a[1] / len, a[2] / len];
}

/** Rodrigues rotation of vector `v` around unit axis `k` by `angleRad`. */
function rotateAroundAxis(v: Vec3, k: Vec3, angleRad: number): Vec3 {
  if (Math.abs(angleRad) < 1e-9) return v;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kCrossV = cross(k, v);
  const kDotV = dot(k, v);
  return [
    v[0] * c + kCrossV[0] * s + k[0] * kDotV * (1 - c),
    v[1] * c + kCrossV[1] * s + k[1] * kDotV * (1 - c),
    v[2] * c + kCrossV[2] * s + k[2] * kDotV * (1 - c),
  ];
}

export function getStationFrame(station: StationId): StationFrame {
  return STATION_FRAMES[station];
}

/**
 * Computes exact 3D overhead crane + tube head pose for a given MachineParams.
 * At zero offsets and zero angles, focalSpot lies exactly `sidCm / 100` m
 * from the active station detectorCenter along detectorNormal, and axisU × axisV === axisBack.
 */
export function computeTubeWorldPose(
  params: Pick<
    MachineParams,
    'station' | 'sidCm' | 'offsetXCm' | 'offsetYCm' | 'angleCCDeg' | 'angleMLDeg'
  >
): TubeWorldPose {
  const frame = getStationFrame(params.station);
  const sidCm = clampValue(params.sidCm, 70, 200);
  const offsetXCm = clampValue(params.offsetXCm, -25, 25);
  const offsetYCm = clampValue(params.offsetYCm, -25, 25);
  const angleCCDeg = clampValue(params.angleCCDeg, -45, 45);
  const angleMLDeg = clampValue(params.angleMLDeg, -25, 25);

  const sidM = sidCm / 100;
  const offsetXM = offsetXCm / 100;
  const offsetYM = offsetYCm / 100;
  const angleCCRad = (angleCCDeg * Math.PI) / 180;
  const angleMLRad = (angleMLDeg * Math.PI) / 180;

  const focalSpot = add(
    add(frame.detectorCenter, scale(frame.detectorNormal, sidM)),
    add(scale(frame.detectorU, offsetXM), scale(frame.detectorV, offsetYM))
  );

  // Rotate local basis around detectorU (+ccRad tilts beam toward +detectorV)
  let axisU: Vec3 = [...frame.detectorU];
  let axisV: Vec3 = normalize(rotateAroundAxis(frame.detectorV, axisU, angleCCRad));
  let axisBack: Vec3 = normalize(rotateAroundAxis(frame.detectorNormal, axisU, angleCCRad));

  // Then rotate around the tilted V axis (-mlRad tilts beam toward +detectorU)
  axisU = normalize(rotateAroundAxis(axisU, axisV, -angleMLRad));
  axisBack = normalize(rotateAroundAxis(axisBack, axisV, -angleMLRad));

  // Re-orthonormalize strictly for exact right-handed precision
  axisV = normalize(cross(axisBack, axisU));
  axisBack = normalize(cross(axisU, axisV));
  const beamDir = scale(axisBack, -1);

  const craneX = clampValue(focalSpot[0], -2.35, 2.35);
  const craneZ = clampValue(focalSpot[2], -2.15, 2.05);
  const columnLengthM = Math.max(0.24, ROOM_DIMS.carriageY - focalSpot[1]);

  return {
    station: params.station,
    focalSpot,
    detectorCenter: frame.detectorCenter,
    detectorNormal: frame.detectorNormal,
    axisU,
    axisV,
    axisBack,
    beamDir,
    sidM,
    offsetXM,
    offsetYM,
    angleCCRad,
    angleMLRad,
    craneX,
    craneZ,
    columnLengthM,
  };
}

/**
 * Projects a 3D drag point onto the active station's X/Y plane or SID normal axis,
 * returning clamped MachineParams deltas (`offsetXCm`/`offsetYCm` in [-25, 25], `sidCm` in [70, 200]).
 */
export function projectDragToTubeOffset(input: DragProjectionInput): Partial<MachineParams> {
  const frame = getStationFrame(input.station);

  if (input.mode === 'sid') {
    if (input.anchorWorldPoint && input.anchorSidCm !== undefined) {
      const delta = sub(input.worldPoint, input.anchorWorldPoint);
      const deltaCm = dot(delta, frame.detectorNormal) * 100;
      const sidCm = clampValue(input.anchorSidCm + deltaCm, 70, 200);
      return { sidCm: Math.round(sidCm) };
    }
    const alongNormal = dot(sub(input.worldPoint, frame.detectorCenter), frame.detectorNormal);
    return { sidCm: Math.round(clampValue(alongNormal * 100, 70, 200)) };
  }

  if (
    input.anchorWorldPoint &&
    input.anchorOffsetXCm !== undefined &&
    input.anchorOffsetYCm !== undefined
  ) {
    const delta = sub(input.worldPoint, input.anchorWorldPoint);
    const offsetXCm = clampValue(input.anchorOffsetXCm + dot(delta, frame.detectorU) * 100, -25, 25);
    const offsetYCm = clampValue(input.anchorOffsetYCm + dot(delta, frame.detectorV) * 100, -25, 25);
    return {
      offsetXCm: Math.round(offsetXCm * 2) / 2,
      offsetYCm: Math.round(offsetYCm * 2) / 2,
    };
  }

  const rel = sub(input.worldPoint, frame.detectorCenter);
  return {
    offsetXCm: Math.round(clampValue(dot(rel, frame.detectorU) * 100, -25, 25) * 2) / 2,
    offsetYCm: Math.round(clampValue(dot(rel, frame.detectorV) * 100, -25, 25) * 2) / 2,
  };
}

/**
 * Intersects the collimated beam frustum from focalSpot with a target plane parallel
 * to the active detector (e.g., patient entrance surface or tabletop), accurately
 * showing keystoning, off-center shifts, and beam divergence.
 */
export function computeLightFieldQuad(
  pose: TubeWorldPose,
  collimationWCm: number,
  collimationHCm: number,
  planeOffsetAlongNormalM: number
): LightFieldProjection {
  const halfW = (clampValue(collimationWCm, 5, 43) / 100) * 0.5;
  const halfH = (clampValue(collimationHCm, 5, 43) / 100) * 0.5;
  const tanU = halfW / pose.sidM;
  const tanV = halfH / pose.sidM;

  const planePoint = add(
    pose.detectorCenter,
    scale(pose.detectorNormal, planeOffsetAlongNormalM)
  );
  const numerator = dot(sub(planePoint, pose.focalSpot), pose.detectorNormal);

  const cornerSigns: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  let allValid = true;
  const corners = cornerSigns.map(([su, sv]) => {
    const dir = normalize(
      add(
        pose.beamDir,
        add(scale(pose.axisU, su * tanU), scale(pose.axisV, sv * tanV))
      )
    );
    const denom = dot(dir, pose.detectorNormal);
    if (denom > -0.05 || numerator >= 0) {
      allValid = false;
      return add(pose.focalSpot, scale(dir, Math.min(2.4, pose.sidM)));
    }
    const t = clampValue(numerator / denom, 0.05, 4.5);
    return add(pose.focalSpot, scale(dir, t));
  }) as [Vec3, Vec3, Vec3, Vec3];

  const centerDir = pose.beamDir;
  const centerDenom = dot(centerDir, pose.detectorNormal);
  const center =
    centerDenom < -0.05 && numerator < 0
      ? add(pose.focalSpot, scale(centerDir, clampValue(numerator / centerDenom, 0.05, 4.5)))
      : add(pose.focalSpot, scale(centerDir, Math.min(2.4, pose.sidM)));

  return { corners, center, hitValid: allValid && centerDenom < -0.05 };
}
