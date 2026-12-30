import { describe, expect, it } from 'vitest';
import type { MachineParams, Vec3 } from '../src/types/lab';
import {
  computeLightFieldQuad,
  computeTubeWorldPose,
  getStationFrame,
  projectDragToTubeOffset,
} from '../src/scene/controls';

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

function dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

const baseParams: MachineParams = {
  station: 'bucky',
  exam: 'chest',
  projection: 'PA',
  kvp: 115,
  mas: 3.2,
  sidCm: 180,
  oidCm: 2,
  offsetXCm: 0,
  offsetYCm: 0,
  angleCCDeg: 0,
  angleMLDeg: 0,
  collimationWCm: 35,
  collimationHCm: 40,
  addedFilterMm: 1.5,
  grid: '8:1',
  focalSpot: 'large',
  blurScale: 'educational',
  displayMode: 'fixed',
  implantEnabled: false,
  ghostOverlay: false,
  proceduralDetail: true,
};

describe('Room crane kinematics (controls.ts)', () => {
  it('places focal spot exactly sidCm/100 m along detector normal when offsets and angles are 0', () => {
    for (const station of ['table', 'bucky'] as const) {
      for (const sidCm of [100, 145, 180, 200]) {
        const pose = computeTubeWorldPose({
          station,
          sidCm,
          offsetXCm: 0,
          offsetYCm: 0,
          angleCCDeg: 0,
          angleMLDeg: 0,
        });
        const frame = getStationFrame(station);

        expect(dist(pose.focalSpot, frame.detectorCenter)).toBeCloseTo(sidCm / 100, 6);

        const diff: Vec3 = [
          pose.focalSpot[0] - frame.detectorCenter[0],
          pose.focalSpot[1] - frame.detectorCenter[1],
          pose.focalSpot[2] - frame.detectorCenter[2],
        ];
        expect(dot(diff, frame.detectorNormal)).toBeCloseTo(sidCm / 100, 6);
        expect(dot(pose.beamDir, frame.detectorNormal)).toBeCloseTo(-1, 6);
      }
    }
  });

  it('maintains right-handed orthonormal axes for table (-Y beam) and bucky (wall beam)', () => {
    const cases = [
      { station: 'table' as const, cc: 0, ml: 0 },
      { station: 'table' as const, cc: 30, ml: -20 },
      { station: 'bucky' as const, cc: 0, ml: 0 },
      { station: 'bucky' as const, cc: -35, ml: 22 },
    ];

    for (const c of cases) {
      const pose = computeTubeWorldPose({
        station: c.station,
        sidCm: 120,
        offsetXCm: 12,
        offsetYCm: -8,
        angleCCDeg: c.cc,
        angleMLDeg: c.ml,
      });

      // Unit lengths
      expect(Math.hypot(...pose.axisU)).toBeCloseTo(1, 6);
      expect(Math.hypot(...pose.axisV)).toBeCloseTo(1, 6);
      expect(Math.hypot(...pose.axisBack)).toBeCloseTo(1, 6);

      // Pairwise orthogonal
      expect(dot(pose.axisU, pose.axisV)).toBeCloseTo(0, 6);
      expect(dot(pose.axisU, pose.axisBack)).toBeCloseTo(0, 6);
      expect(dot(pose.axisV, pose.axisBack)).toBeCloseTo(0, 6);

      // Right-handed: U × V === axisBack === -beamDir
      const uxv = cross(pose.axisU, pose.axisV);
      expect(uxv[0]).toBeCloseTo(pose.axisBack[0], 6);
      expect(uxv[1]).toBeCloseTo(pose.axisBack[1], 6);
      expect(uxv[2]).toBeCloseTo(pose.axisBack[2], 6);
      expect(dot(uxv, pose.beamDir)).toBeCloseTo(-1, 6);
    }

    // Table shoots down -Y; bucky shoots horizontally into north wall (-Z)
    expect(getStationFrame('table').defaultBeamDir).toEqual([0, -1, 0]);
    expect(getStationFrame('bucky').defaultBeamDir).toEqual([0, 0, -1]);
  });

  it('clamps projectDragToTubeOffset X/Y inside [-25, 25] cm and SID inside [70, 200] cm', () => {
    const buckyXYHigh = projectDragToTubeOffset({
      station: 'bucky',
      mode: 'xy',
      worldPoint: [2.0, 4.0, -0.3],
      currentParams: baseParams,
    });
    expect(buckyXYHigh.offsetXCm).toBe(25);
    expect(buckyXYHigh.offsetYCm).toBe(25);

    const buckyXYLow = projectDragToTubeOffset({
      station: 'bucky',
      mode: 'xy',
      worldPoint: [-1.8, -0.5, -0.3],
      currentParams: baseParams,
    });
    expect(buckyXYLow.offsetXCm).toBe(-25);
    expect(buckyXYLow.offsetYCm).toBe(-25);

    const buckySidLow = projectDragToTubeOffset({
      station: 'bucky',
      mode: 'sid',
      worldPoint: [0, 1.32, -2.0], // only 10 cm from bucky
      currentParams: baseParams,
    });
    expect(buckySidLow.sidCm).toBe(70);

    const buckySidHigh = projectDragToTubeOffset({
      station: 'bucky',
      mode: 'sid',
      worldPoint: [0, 1.32, 2.5], // 460 cm from bucky
      currentParams: baseParams,
    });
    expect(buckySidHigh.sidCm).toBe(200);

    // Relative dragging respects anchor offset + clamping
    const tableRel = projectDragToTubeOffset({
      station: 'table',
      mode: 'xy',
      worldPoint: [0.15, 1.72, 0.48],
      currentParams: { ...baseParams, station: 'table', offsetXCm: 20, offsetYCm: -5 },
      anchorWorldPoint: [0.0, 1.72, 0.58],
      anchorOffsetXCm: 20,
      anchorOffsetYCm: -5,
    });
    // table U = +Z (delta -0.10 m = -10 cm -> 10 cm), table V = +X (delta +0.15 m = +15 cm -> 10 cm)
    expect(tableRel.offsetXCm).toBe(10);
    expect(tableRel.offsetYCm).toBe(10);

    const tableSid = projectDragToTubeOffset({
      station: 'table',
      mode: 'sid',
      worldPoint: [0, 1.92, 0.58], // 120 cm above table detector at y=0.72
      currentParams: { ...baseParams, station: 'table', sidCm: 100 },
    });
    expect(tableSid.sidCm).toBe(120);
  });

  it('projects collimator light field accurately matching collimationW x collimationH at detector plane', () => {
    const pose = computeTubeWorldPose({
      station: 'bucky',
      sidCm: 180,
      offsetXCm: 0,
      offsetYCm: 0,
      angleCCDeg: 0,
      angleMLDeg: 0,
    });
    const quad = computeLightFieldQuad(pose, 30, 40, 0);
    expect(quad.hitValid).toBe(true);
    expect(dist(quad.corners[0], quad.corners[1])).toBeCloseTo(0.3, 4);
    expect(dist(quad.corners[1], quad.corners[2])).toBeCloseTo(0.4, 4);
  });
});
