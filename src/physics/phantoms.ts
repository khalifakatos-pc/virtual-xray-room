import type { ExamId, MachineParams, ProjectionId, Vec3 } from '../types/lab';
import type { MaterialId } from './materials';

export type PrimitiveShape = 'ellipsoid' | 'box' | 'capsule';

/**
 * Analytic 3D phantom primitive in cm relative to the detector center origin.
 * Coordinate convention:
 *   x = lateral (patient right = -x on PA, patient left = +x on PA)
 *   y = craniocaudal (superior = +y, inferior = -y)
 *   z = thickness axis normal to detector (+z points toward the X-ray tube source)
 *
 * For 'capsule', the local axis lies along Y:
 *   halfExtents = [radius, halfSegmentLength, radius]
 *   (tip-to-tip length = 2 * (halfSegmentLength + radius))
 */
export interface PhantomPrimitive {
  shape: PrimitiveShape;
  material: MaterialId;
  priority: number;
  center: [number, number, number];
  halfExtents: [number, number, number];
  rotationDeg?: [number, number, number];
  shellThicknessCm?: number;
  tag?: 'implant' | 'apron' | 'lung' | 'bone' | 'airway' | 'soft';
}

export interface PhantomDefinition {
  exam: ExamId;
  referenceThicknessCm: number;
  referenceMas: number;
  referenceKvp: number;
  referenceSidCm: number;
  detectorSizeCm: [number, number];
  primitives: PhantomPrimitive[];
}

export interface BeamGeometry {
  focalSpot: Vec3;
  detectorCenter: Vec3;
  detectorNormal: Vec3;
  detectorU: Vec3;
  detectorV: Vec3;
  beamDir: Vec3;
  detectorSizeCm: [number, number];
  colHalfW: number;
  colHalfH: number;
}

const DEG_TO_RAD = Math.PI / 180;

function mirrorZPrimitives(
  primitives: PhantomPrimitive[],
  pivotZ: number
): PhantomPrimitive[] {
  return primitives.map((p) => ({
    ...p,
    center: [p.center[0], p.center[1], 2 * pivotZ - p.center[2]],
    rotationDeg: p.rotationDeg
      ? [-p.rotationDeg[0], -p.rotationDeg[1], p.rotationDeg[2]]
      : undefined,
  }));
}

function rotateAroundY(
  primitives: PhantomPrimitive[],
  pivotZ: number,
  angleDeg: number
): PhantomPrimitive[] {
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return primitives.map((p) => {
    const dx = p.center[0];
    const dz = p.center[2] - pivotZ;
    return {
      ...p,
      center: [dx * c + dz * s, p.center[1], pivotZ - dx * s + dz * c],
      rotationDeg: p.rotationDeg
        ? [p.rotationDeg[0], p.rotationDeg[1] + angleDeg, p.rotationDeg[2]]
        : [0, angleDeg, 0],
    };
  });
}

function buildChestPhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const baseZ = 11.5;
  const prims: PhantomPrimitive[] = [];

  // Thoracic soft-tissue envelope (shoulders, torso, upper abdomen base)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0, -0.5, baseZ],
    halfExtents: [16.5, 19.5, 10.2],
    tag: 'soft',
  });
  // Neck / upper airway soft tissue base
  prims.push({
    shape: 'capsule',
    material: 'softTissue',
    priority: 1,
    center: [0, 17.5, baseZ],
    halfExtents: [5.4, 3.2, 5.4],
    tag: 'soft',
  });
  // Lower abdominal density mass below diaphragm
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [0, -14.2, baseZ - 0.3],
    halfExtents: [14.8, 7.6, 8.8],
    tag: 'soft',
  });
  // Right hemidiaphragm dome (slightly higher due to liver)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [-6.8, -8.8, baseZ - 0.8],
    halfExtents: [7.6, 4.4, 7.2],
    tag: 'soft',
  });
  // Left hemidiaphragm dome
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [6.8, -10.0, baseZ - 0.8],
    halfExtents: [7.6, 4.1, 7.2],
    tag: 'soft',
  });

  // Inflated right and left lungs (PA: anterior toward detector -z)
  prims.push({
    shape: 'ellipsoid',
    material: 'lung',
    priority: 3,
    center: [-6.8, 2.5, baseZ],
    halfExtents: [6.1, 11.4, 7.0],
    rotationDeg: [0, 0, -6],
    tag: 'lung',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'lung',
    priority: 3,
    center: [6.8, 2.4, baseZ],
    halfExtents: [5.9, 11.6, 7.0],
    rotationDeg: [0, 0, 6],
    tag: 'lung',
  });

  // Cardiac silhouette & mediastinum (anterior in PA -> z < baseZ)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [0.3, 4.2, baseZ - 1.2],
    halfExtents: [2.8, 6.2, 4.8],
    tag: 'soft',
  });
  // Heart shifted toward patient left (+x) and anterior (hugs sternum, closer to detector in PA)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [3.2, -3.4, baseZ - 4.8],
    halfExtents: [5.2, 4.9, 4.4],
    rotationDeg: [0, 0, -24],
    tag: 'soft',
  });
  // Aortic knob
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 4,
    center: [2.3, 5.8, baseZ - 1.6],
    halfExtents: [1.8, 2.0, 2.1],
    tag: 'soft',
  });

  // Trachea & mainstem bronchi (airway column inside mediastinum)
  prims.push({
    shape: 'capsule',
    material: 'air',
    priority: 5,
    center: [0, 12.2, baseZ - 0.5],
    halfExtents: [0.95, 5.8, 0.95],
    tag: 'airway',
  });
  prims.push({
    shape: 'capsule',
    material: 'air',
    priority: 5,
    center: [-1.8, 6.0, baseZ - 0.5],
    halfExtents: [0.65, 2.2, 0.65],
    rotationDeg: [0, 0, -48],
    tag: 'airway',
  });
  prims.push({
    shape: 'capsule',
    material: 'air',
    priority: 5,
    center: [1.9, 5.8, baseZ - 0.5],
    halfExtents: [0.62, 2.4, 0.62],
    rotationDeg: [0, 0, 52],
    tag: 'airway',
  });

  // Thoracic spine vertebrae + spinous processes (posterior in PA -> z > baseZ)
  for (let i = 0; i < 12; i++) {
    const vy = 13.8 - i * 2.35;
    const width = 1.65 + i * 0.04;
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [0, vy, baseZ + 5.8],
      halfExtents: [width, 0.92, 1.55],
      tag: 'bone',
    });
    // Spinous process teardrop hint
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [0, vy - 0.25, baseZ + 7.7],
      halfExtents: [0.38, 0.65, 0.38],
      tag: 'bone',
    });
  }

  // Sternum (subtle anterior flat bone)
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 5,
    center: [0, 3.0, baseZ - 7.8],
    halfExtents: [1.4, 7.0, 0.48],
    tag: 'bone',
  });

  // 10 paired curved ribs (posterior flatter horizontal arcs + anterior downward sloping arcs)
  for (let i = 0; i < 10; i++) {
    const ry = 11.8 - i * 2.15;
    const spanX = 9.0 + Math.sin((i / 9) * Math.PI * 0.85) * 4.2;
    for (const side of [-1, 1] as const) {
      // Posterior rib medial segment
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * (spanX * 0.38), ry + 0.35, baseZ + 5.6],
        halfExtents: [0.46, spanX * 0.3, 0.46],
        rotationDeg: [0, side * -18, 84 * side],
        tag: 'bone',
      });
      // Posterior rib lateral segment curving forward
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * (spanX * 0.84), ry - 0.35, baseZ + 2.8],
        halfExtents: [0.44, spanX * 0.28, 0.44],
        rotationDeg: [0, side * -54, 72 * side],
        tag: 'bone',
      });
      // Anterior rib sloping downward toward sternum
      if (i < 8) {
        prims.push({
          shape: 'capsule',
          material: 'bone',
          priority: 5,
          center: [side * (spanX * 0.56), ry - 2.35, baseZ - 5.4],
          halfExtents: [0.36, spanX * 0.32, 0.36],
          rotationDeg: [0, side * 16, 108 * side],
          tag: 'bone',
        });
      }
    }
  }

  // Clavicles across upper lung apices
  for (const side of [-1, 1] as const) {
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [side * 7.2, 11.4, baseZ - 6.8],
      halfExtents: [0.62, 6.2, 0.62],
      rotationDeg: [0, 0, side * -80],
      tag: 'bone',
    });
    // Scapula lateral blade hint outside main lung fields
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [side * 13.8, 5.2, baseZ + 6.4],
      halfExtents: [1.8, 5.4, 0.32],
      rotationDeg: [0, side * 20, side * 12],
      tag: 'bone',
    });
    // Humeral heads / shoulder contour hints
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [side * 16.5, 10.6, baseZ + 0.5],
      halfExtents: [2.1, 2.3, 2.1],
      tag: 'bone',
    });
  }

  // Optional pacemaker / coin + lower gonadal lead apron
  if (implantEnabled) {
    // Pacemaker pulse generator (upper left anterior chest)
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [8.2, 7.6, baseZ - 7.6],
      halfExtents: [2.1, 2.4, 0.45],
      rotationDeg: [0, 0, -10],
      tag: 'implant',
    });
    // Lead wire descending toward heart
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [5.2, 2.2, baseZ - 6.4],
      halfExtents: [0.22, 5.4, 0.22],
      rotationDeg: [0, 0, -24],
      tag: 'implant',
    });
    // Radiopaque metallic coin marker over right upper mediastinum
    prims.push({
      shape: 'ellipsoid',
      material: 'titanium',
      priority: 7,
      center: [-3.2, 4.4, baseZ - 8.2],
      halfExtents: [1.25, 1.25, 0.22],
      tag: 'implant',
    });
    // Protective lead apron band across bottom pelvis margin
    prims.push({
      shape: 'box',
      material: 'lead',
      priority: 8,
      center: [0, -18.0, baseZ - 8.6],
      halfExtents: [17.5, 2.6, 0.14],
      tag: 'apron',
    });
  }

  const finalPrimitives = projection === 'AP' ? mirrorZPrimitives(prims, baseZ) : prims;

  return {
    exam: 'chest',
    referenceThicknessCm: 22,
    referenceMas: 3.2,
    referenceKvp: 115,
    referenceSidCm: 180,
    detectorSizeCm: [43, 43],
    primitives: finalPrimitives,
  };
}

function buildHandPhantom(implantEnabled: boolean): PhantomDefinition {
  const z = 1.8;
  const prims: PhantomPrimitive[] = [];

  // Smooth wrist, forearm, thenar web, and palm soft-tissue contour (zero hard box corners)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [-0.05, -9.2, z],
    halfExtents: [3.35, 5.4, 1.48],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [-0.15, -4.5, z],
    halfExtents: [3.35, 3.0, 1.45],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0.15, -1.4, z],
    halfExtents: [4.45, 4.5, 1.48],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [-2.65, -2.6, z],
    halfExtents: [1.85, 2.55, 1.28],
    rotationDeg: [0, 0, 26],
    tag: 'soft',
  });

  // Distal radius & ulna
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-1.4, -8.8, z],
    halfExtents: [0.85, 2.8, 0.85],
    rotationDeg: [0, 0, 4],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [1.3, -9.0, z],
    halfExtents: [0.62, 2.7, 0.62],
    rotationDeg: [0, 0, -4],
    tag: 'bone',
  });

  // Carpal cluster (2 rows)
  const carpals: Array<[number, number, number]> = [
    [-1.7, -5.2, 0.68],
    [-0.5, -5.1, 0.65],
    [0.7, -5.2, 0.62],
    [1.8, -5.4, 0.52],
    [-1.9, -3.9, 0.6],
    [-0.7, -3.8, 0.62],
    [0.5, -3.8, 0.68],
    [1.7, -4.0, 0.58],
  ];
  for (const [cx, cy, r] of carpals) {
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [cx, cy, z],
      halfExtents: [r, r * 0.9, r * 0.82],
      tag: 'bone',
    });
  }

  // Thumb (lateral -x)
  prims.push({
    shape: 'capsule',
    material: 'softTissue',
    priority: 1,
    center: [-4.4, -1.3, z],
    halfExtents: [1.15, 2.8, 1.05],
    rotationDeg: [0, 0, 34],
    tag: 'soft',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-3.2, -2.5, z],
    halfExtents: [0.46, 1.45, 0.46],
    rotationDeg: [0, 0, 34],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-4.8, -0.1, z],
    halfExtents: [0.42, 1.05, 0.42],
    rotationDeg: [0, 0, 30],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-5.9, 1.9, z],
    halfExtents: [0.35, 0.78, 0.35],
    rotationDeg: [0, 0, 28],
    tag: 'bone',
  });

  // Fingers 2..5 (index, middle, ring, little) with crisp interphalangeal joint gaps
  const fingers = [
    { xBase: -1.8, xTip: -2.4, angle: 7, mcLen: 2.35, p1: 1.55, p2: 1.05, p3: 0.72, r: 0.4 },
    { xBase: -0.45, xTip: -0.5, angle: 1, mcLen: 2.5, p1: 1.75, p2: 1.2, p3: 0.78, r: 0.42 },
    { xBase: 0.9, xTip: 1.15, angle: -5, mcLen: 2.32, p1: 1.62, p2: 1.12, p3: 0.72, r: 0.39 },
    { xBase: 2.2, xTip: 2.95, angle: -11, mcLen: 2.05, p1: 1.32, p2: 0.85, p3: 0.62, r: 0.34 },
  ];

  for (const f of fingers) {
    const rad = (f.angle * Math.PI) / 180;
    const dx = -Math.sin(rad);
    const dy = Math.cos(rad);
    const jointGap = 0.24;

    const mcCenter = -3.0 + f.mcLen;
    const p1Start = mcCenter + f.mcLen + f.r * 0.9 + jointGap;
    const p1Center = p1Start + f.p1;
    const p2Start = p1Center + f.p1 + f.r * 0.85 + jointGap;
    const p2Center = p2Start + f.p2;
    const p3Start = p2Center + f.p2 + f.r * 0.75 + jointGap;
    const p3Center = p3Start + f.p3;

    // Soft-tissue finger envelope
    const envLen = (p3Center + f.p3 - mcCenter) * 0.5 + 0.9;
    const envMid = (p3Center + f.p3 + mcCenter) * 0.5 - 0.1;
    prims.push({
      shape: 'capsule',
      material: 'softTissue',
      priority: 1,
      center: [f.xBase + dx * (envMid + 3.0), envMid, z],
      halfExtents: [0.95, envLen, 0.88],
      rotationDeg: [0, 0, f.angle],
      tag: 'soft',
    });

    // Metacarpal
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [f.xBase + dx * (mcCenter + 3.0), mcCenter, z],
      halfExtents: [f.r * 0.95, f.mcLen, f.r * 0.95],
      rotationDeg: [0, 0, f.angle],
      tag: 'bone',
    });
    // Proximal phalanx
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [f.xBase + dx * (p1Center + 3.0), p1Center, z],
      halfExtents: [f.r * 0.88, f.p1, f.r * 0.88],
      rotationDeg: [0, 0, f.angle],
      tag: 'bone',
    });
    // Middle phalanx
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [f.xBase + dx * (p2Center + 3.0), p2Center, z],
      halfExtents: [f.r * 0.78, f.p2, f.r * 0.78],
      rotationDeg: [0, 0, f.angle],
      tag: 'bone',
    });
    // Distal phalanx
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [f.xBase + dx * (p3Center + 3.0), p3Center, z],
      halfExtents: [f.r * 0.68, f.p3, f.r * 0.68],
      rotationDeg: [0, 0, f.angle],
      tag: 'bone',
    });
    void dy;
  }

  if (implantEnabled) {
    // Titanium orthopedic screw across 3rd metacarpal
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [-0.45, -0.5, z + 0.1],
      halfExtents: [0.22, 1.45, 0.22],
      rotationDeg: [0, 0, 58],
      tag: 'implant',
    });
    // Metallic ring around ring finger proximal phalanx
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [1.3, 4.1, z],
      halfExtents: [0.82, 0.32, 0.72],
      rotationDeg: [0, 0, -5],
      shellThicknessCm: 0.18,
      tag: 'implant',
    });
  }

  return {
    exam: 'hand',
    referenceThicknessCm: 3.5,
    referenceMas: 2.5,
    referenceKvp: 52,
    referenceSidCm: 100,
    detectorSizeCm: [24, 30],
    primitives: prims,
  };
}

function buildKneePhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 5.5;
  const prims: PhantomPrimitive[] = [];

  // Leg soft-tissue cylinder + anterior patella contour mound (creates authentic lateral knee profile)
  prims.push({
    shape: 'capsule',
    material: 'softTissue',
    priority: 1,
    center: [0, 0, z - 0.5],
    halfExtents: [6.0, 10.5, 6.0],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0, 2.2, z + 3.6],
    halfExtents: [3.5, 4.8, 3.0],
    tag: 'soft',
  });
  // Subcutaneous adipose hint (Hoffa fat pad behind patellar tendon)
  prims.push({
    shape: 'ellipsoid',
    material: 'adipose',
    priority: 2,
    center: [0, 0.2, z + 3.9],
    halfExtents: [2.8, 2.4, 1.4],
    tag: 'soft',
  });

  // Distal femur shaft
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [0, 7.6, z],
    halfExtents: [1.75, 4.6, 1.75],
    tag: 'bone',
  });
  // Medial & lateral femoral condyles (elongated AP for authentic lateral profile)
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [-2.15, 2.0, z - 0.3],
    halfExtents: [2.15, 2.2, 3.0],
    tag: 'bone',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [2.15, 2.0, z - 0.3],
    halfExtents: [2.05, 2.1, 2.9],
    tag: 'bone',
  });

  // Proximal tibia plateau & shaft (crisp joint gap at y = -0.5)
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 5,
    center: [0, -1.75, z],
    halfExtents: [3.95, 1.15, 2.3],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [0, -7.8, z],
    halfExtents: [1.65, 4.9, 1.65],
    tag: 'bone',
  });

  // Fibula head & shaft (lateral +x, posterior -z)
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [3.55, -2.5, z - 1.5],
    halfExtents: [1.05, 1.25, 1.05],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [3.7, -8.2, z - 1.5],
    halfExtents: [0.68, 4.6, 0.68],
    tag: 'bone',
  });

  // Patella (anterior -> +z in AP, shifted clearly anterior in LAT!)
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [0, 2.3, z + 4.5],
    halfExtents: [2.1, 2.35, 1.15],
    tag: 'bone',
  });

  if (implantEnabled) {
    // Lateral orthopedic titanium locking plate + 5 cortical screws
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [3.6, 4.2, z + 0.5],
      halfExtents: [0.34, 4.8, 0.72],
      rotationDeg: [0, 0, -6],
      tag: 'implant',
    });
    const screwYs = [7.8, 6.0, 4.2, 2.1, -1.6];
    for (const sy of screwYs) {
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [2.0, sy, z + 0.5],
        halfExtents: [0.22, 1.75, 0.22],
        rotationDeg: [0, 0, 88],
        tag: 'implant',
      });
    }
  }

  const finalPrimitives =
    projection === 'LAT' ? rotateAroundY(prims, z, 90) : prims;

  return {
    exam: 'knee',
    referenceThicknessCm: 11,
    referenceMas: 6.3,
    referenceKvp: 70,
    referenceSidCm: 100,
    detectorSizeCm: [26, 30],
    primitives: finalPrimitives,
  };
}

function buildSkullPhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 9.0;
  const prims: PhantomPrimitive[] = [];

  // Head soft-tissue envelope
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0, 2.0, z],
    halfExtents: [8.4, 10.6, 9.6],
    tag: 'soft',
  });

  // Cortical bone cranial vault shell (hollow -> authentic bright outer skull ring!)
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [0, 3.0, z - 0.3],
    halfExtents: [7.6, 9.2, 8.6],
    shellThicknessCm: 0.75,
    tag: 'bone',
  });

  // Brain parenchyma filling cranial cavity
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 2,
    center: [0, 3.0, z - 0.3],
    halfExtents: [6.8, 8.4, 7.8],
    tag: 'soft',
  });

  // Facial bone / maxilla & orbital rims
  for (const side of [-1, 1] as const) {
    // Orbit rim + lower orbital cavity (air/soft tissuecontrast)
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [side * 3.1, 0.9, z + 5.8],
      halfExtents: [2.1, 1.8, 1.6],
      shellThicknessCm: 0.45,
      tag: 'bone',
    });
    // Maxillary air sinus
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [side * 2.5, -2.1, z + 5.6],
      halfExtents: [1.55, 1.45, 1.65],
      tag: 'airway',
    });
  }

  // Frontal sinus
  prims.push({
    shape: 'ellipsoid',
    material: 'air',
    priority: 6,
    center: [0, 4.1, z + 7.2],
    halfExtents: [2.2, 1.35, 0.95],
    tag: 'airway',
  });
  // Sphenoid sinus (central skull base)
  prims.push({
    shape: 'ellipsoid',
    material: 'air',
    priority: 6,
    center: [0, -0.4, z + 0.6],
    halfExtents: [1.45, 1.15, 1.4],
    tag: 'airway',
  });
  // Nasal septum & cavity
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 6,
    center: [0, -1.6, z + 6.4],
    halfExtents: [0.22, 2.2, 2.1],
    tag: 'bone',
  });

  // Mandible arch (body + bilateral rami)
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 5,
    center: [0, -6.5, z + 5.1],
    halfExtents: [3.8, 1.35, 1.6],
    tag: 'bone',
  });
  for (const side of [-1, 1] as const) {
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [side * 4.5, -4.4, z + 2.8],
      halfExtents: [0.95, 2.8, 0.95],
      rotationDeg: [14, 0, side * 12],
      tag: 'bone',
    });
  }

  // Cervical spine C1–C3 hints
  for (let i = 0; i < 3; i++) {
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [0, -7.8 - i * 2.15, z - 1.2],
      halfExtents: [1.9, 0.78, 1.45],
      tag: 'bone',
    });
  }

  if (implantEnabled) {
    // Dental metallic restorations + small cranial clip
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [1.8, -5.0, z + 6.4],
      halfExtents: [0.65, 0.45, 0.55],
      tag: 'implant',
    });
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [-1.4, -5.0, z + 6.4],
      halfExtents: [0.55, 0.45, 0.5],
      tag: 'implant',
    });
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [-3.2, 6.2, z - 1.5],
      halfExtents: [0.22, 1.1, 0.22],
      rotationDeg: [0, 0, 42],
      tag: 'implant',
    });
  }

  const finalPrimitives =
    projection === 'LAT' ? rotateAroundY(prims, z, 90) : prims;

  return {
    exam: 'skull',
    referenceThicknessCm: 18,
    referenceMas: 16,
    referenceKvp: 80,
    referenceSidCm: 100,
    detectorSizeCm: [28, 32],
    primitives: finalPrimitives,
  };
}

function buildStepWedgePhantom(implantEnabled: boolean): PhantomDefinition {
  const prims: PhantomPrimitive[] = [];

  // Thin acrylic/soft-tissue calibration baseplate
  prims.push({
    shape: 'box',
    material: 'softTissue',
    priority: 1,
    center: [0, 0, 0.2],
    halfExtents: [14.5, 14.0, 0.2],
    tag: 'soft',
  });

  const rows: Array<{ material: MaterialId; y: number; thicknessesCm: number[]; tag: PhantomPrimitive['tag'] }> = [
    { material: 'aluminum', y: 10.4, thicknessesCm: [0.4, 1.0, 2.0, 3.5, 5.5], tag: 'soft' },
    { material: 'softTissue', y: 5.2, thicknessesCm: [1.0, 2.5, 4.5, 7.0, 10.0], tag: 'soft' },
    { material: 'bone', y: 0.0, thicknessesCm: [0.3, 0.8, 1.6, 2.6, 4.0], tag: 'bone' },
    { material: 'titanium', y: -5.2, thicknessesCm: [0.08, 0.2, 0.45, 0.8, 1.4], tag: 'implant' },
    { material: 'lead', y: -10.4, thicknessesCm: [0.015, 0.035, 0.07, 0.14, 0.28], tag: 'apron' },
  ];

  const colSpacing = 5.2;
  for (const row of rows) {
    for (let s = 0; s < 5; s++) {
      const t = row.thicknessesCm[s];
      const cx = (s - 2) * colSpacing;
      prims.push({
        shape: 'box',
        material: row.material,
        priority: 5,
        center: [cx, row.y, 0.4 + t * 0.5],
        halfExtents: [2.25, 2.1, t * 0.5],
        tag: row.tag,
      });
    }
  }

  if (implantEnabled) {
    // High-Z iodine & barium contrast vials for K-edge visual comparison
    prims.push({
      shape: 'capsule',
      material: 'iodine',
      priority: 6,
      center: [-3.5, 13.4, 1.6],
      halfExtents: [0.95, 1.2, 0.95],
      rotationDeg: [0, 0, 90],
      tag: 'implant',
    });
    prims.push({
      shape: 'capsule',
      material: 'barium',
      priority: 6,
      center: [3.5, 13.4, 1.6],
      halfExtents: [0.95, 1.2, 0.95],
      rotationDeg: [0, 0, 90],
      tag: 'implant',
    });
  }

  return {
    exam: 'stepWedge',
    referenceThicknessCm: 4,
    referenceMas: 8,
    referenceKvp: 80,
    referenceSidCm: 100,
    detectorSizeCm: [32, 32],
    primitives: prims,
  };
}

export function getPhantomPrimitives(
  exam: ExamId,
  projection: ProjectionId,
  implantEnabled: boolean
): PhantomDefinition {
  switch (exam) {
    case 'chest':
      return buildChestPhantom(projection, implantEnabled);
    case 'hand':
      return buildHandPhantom(implantEnabled);
    case 'knee':
      return buildKneePhantom(projection, implantEnabled);
    case 'skull':
      return buildSkullPhantom(projection, implantEnabled);
    case 'stepWedge':
      return buildStepWedgePhantom(implantEnabled);
  }
}

/**
 * Returns X-ray tube focal spot, detector plane vectors, beam central ray direction,
 * detector physical dimensions, and collimator aperture half-sizes in cm.
 */
export function getBeamGeometry(params: MachineParams): BeamGeometry {
  const phantom = getPhantomPrimitives(params.exam, params.projection, false);
  const sid = Math.max(20, Number.isFinite(params.sidCm) ? params.sidCm : phantom.referenceSidCm);
  const ox = Number.isFinite(params.offsetXCm) ? params.offsetXCm : 0;
  const oy = Number.isFinite(params.offsetYCm) ? params.offsetYCm : 0;
  const cc = (Number.isFinite(params.angleCCDeg) ? params.angleCCDeg : 0) * DEG_TO_RAD;
  const ml = (Number.isFinite(params.angleMLDeg) ? params.angleMLDeg : 0) * DEG_TO_RAD;

  const cosCC = Math.cos(cc);
  const sinCC = Math.sin(cc);
  const cosML = Math.cos(ml);
  const sinML = Math.sin(ml);

  // Central ray starts from (0, 0, -1) and tilts CC around X, ML around Y
  const beamDir: Vec3 = [sinML * cosCC, -sinCC, -cosML * cosCC];

  return {
    focalSpot: [ox, oy, sid],
    detectorCenter: [0, 0, 0],
    detectorNormal: [0, 0, 1],
    detectorU: [1, 0, 0],
    detectorV: [0, 1, 0],
    beamDir,
    detectorSizeCm: phantom.detectorSizeCm,
    colHalfW: Math.max(2.5, Number.isFinite(params.collimationWCm) ? params.collimationWCm * 0.5 : 15),
    colHalfH: Math.max(2.5, Number.isFinite(params.collimationHCm) ? params.collimationHCm * 0.5 : 15),
  };
}
