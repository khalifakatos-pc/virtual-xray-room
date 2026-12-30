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

function buildShoulderPhantom(implantEnabled: boolean): PhantomDefinition {
  const z = 7.0;
  const prims: PhantomPrimitive[] = [];

  // Smooth upper-thorax + deltoid soft-tissue envelope (right shoulder centered, medial = -x, lateral = +x)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [-5.5, -1.5, z],
    halfExtents: [11.5, 11.8, 7.6],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [3.2, -0.5, z],
    halfExtents: [6.0, 7.2, 5.4],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [3.6, -7.8, z],
    halfExtents: [3.9, 6.2, 3.8],
    tag: 'soft',
  });

  // Medial upper lung apex hint
  prims.push({
    shape: 'ellipsoid',
    material: 'lung',
    priority: 3,
    center: [-8.6, -1.6, z],
    halfExtents: [4.8, 7.6, 5.2],
    tag: 'lung',
  });

  // Upper 4 posterior rib arcs medially
  for (let i = 0; i < 4; i++) {
    const ry = 3.2 - i * 2.5;
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-8.0, ry, z + 3.2],
      halfExtents: [0.46, 5.0 + i * 0.4, 0.46],
      rotationDeg: [0, 12, 82],
      tag: 'bone',
    });
  }

  // Scapular blade, spine, glenoid rim, coracoid, and acromion
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [-4.0, -2.8, z + 2.8],
    halfExtents: [4.6, 6.2, 0.52],
    rotationDeg: [0, 16, 16],
    tag: 'bone',
  });
  // Glenoid fossa articular margin
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [0.35, 0.5, z + 0.4],
    halfExtents: [0.85, 2.35, 1.45],
    rotationDeg: [0, 0, -10],
    tag: 'bone',
  });
  // Scapular spine & acromion arching laterally over humeral head
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-1.4, 3.6, z + 2.5],
    halfExtents: [0.72, 4.8, 0.72],
    rotationDeg: [0, 0, -72],
    tag: 'bone',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [3.6, 4.8, z + 1.8],
    halfExtents: [2.3, 0.92, 1.25],
    rotationDeg: [0, 0, -8],
    tag: 'bone',
  });
  // Coracoid process hook
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [0.1, 2.5, z - 2.0],
    halfExtents: [0.58, 1.25, 0.58],
    rotationDeg: [22, 0, -48],
    tag: 'bone',
  });

  // Clavicle spanning horizontally to AC joint gap
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [-4.6, 5.9, z - 2.6],
    halfExtents: [0.72, 6.2, 0.72],
    rotationDeg: [0, 0, -82],
    tag: 'bone',
  });

  // Humeral head (with crisp glenohumeral joint gap), greater tubercle, neck & shaft
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [3.4, 0.6, z],
    halfExtents: [2.45, 2.5, 2.35],
    tag: 'bone',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [5.6, 1.5, z + 0.3],
    halfExtents: [1.15, 1.35, 1.15],
    tag: 'bone',
  });
  prims.push({
    shape: 'capsule',
    material: 'bone',
    priority: 5,
    center: [4.2, -5.8, z],
    halfExtents: [1.38, 5.2, 1.38],
    rotationDeg: [0, 0, -3],
    tag: 'bone',
  });

  if (implantEnabled) {
    // Proximal humerus titanium locking plate + 4 cortical screws
    prims.push({
      shape: 'box',
      material: 'titanium',
      priority: 7,
      center: [5.9, -3.5, z + 0.2],
      halfExtents: [0.28, 4.3, 0.65],
      rotationDeg: [0, 0, -3],
      tag: 'implant',
    });
    for (const sy of [-0.5, -2.5, -4.6, -6.5]) {
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [4.1, sy, z + 0.2],
        halfExtents: [0.2, 1.75, 0.2],
        rotationDeg: [0, 0, 88],
        tag: 'implant',
      });
    }
  }

  return {
    exam: 'shoulder',
    referenceThicknessCm: 14,
    referenceMas: 12,
    referenceKvp: 70,
    referenceSidCm: 115,
    detectorSizeCm: [26, 26],
    primitives: prims,
  };
}

function buildElbowPhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 3.5;
  const prims: PhantomPrimitive[] = [];

  if (projection === 'LAT') {
    // True 90-degree flexed lateral elbow: humerus vertical (+y), forearm horizontal (+x)
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [-1.2, 4.8, z],
      halfExtents: [3.6, 7.6, 3.0],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [3.8, -1.6, z],
      halfExtents: [7.6, 3.4, 2.8],
      tag: 'soft',
    });

    // Distal humerus shaft & concentric trochlea/capitellum rings
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-1.1, 6.2, z],
      halfExtents: [1.15, 4.8, 1.15],
      tag: 'bone',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [-0.8, 0.3, z],
      halfExtents: [1.55, 1.55, 2.1],
      tag: 'bone',
    });

    // Prominent olecranon process pointing posteriorly (-x)
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-2.6, -1.2, z],
      halfExtents: [1.3, 1.55, 1.15],
      tag: 'bone',
    });
    // Coronoid hint
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [0.5, -1.25, z],
      halfExtents: [0.85, 0.72, 0.9],
      tag: 'bone',
    });
    // Ulna shaft extending anteriorly (+x)
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [4.2, -2.5, z - 0.5],
      halfExtents: [0.82, 5.2, 0.82],
      rotationDeg: [0, 0, 88],
      tag: 'bone',
    });
    // Radius head, neck & shaft slightly anterior/superior to ulna
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [1.45, -0.5, z + 0.6],
      halfExtents: [0.48, 0.95, 0.92],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [5.4, -0.7, z + 0.6],
      halfExtents: [0.78, 3.8, 0.78],
      rotationDeg: [0, 0, 90],
      tag: 'bone',
    });

    if (implantEnabled) {
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [-1.4, -0.8, z],
        halfExtents: [0.16, 3.2, 0.16],
        rotationDeg: [0, 0, 62],
        tag: 'implant',
      });
    }
  } else {
    // AP extended elbow with smooth tapered arm/forearm soft-tissue ellipsoids
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 5.4, z],
      halfExtents: [4.2, 7.6, 3.2],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 0.0, z],
      halfExtents: [4.6, 3.4, 3.0],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, -5.8, z],
      halfExtents: [4.0, 7.4, 2.9],
      tag: 'soft',
    });

    // Distal humerus shaft, epicondyles, trochlea & capitellum
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [0, 6.4, z],
      halfExtents: [1.18, 4.9, 1.18],
      tag: 'bone',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [-1.9, 1.15, z],
      halfExtents: [1.35, 1.15, 1.25],
      tag: 'bone',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [1.7, 1.2, z],
      halfExtents: [1.15, 1.08, 1.15],
      tag: 'bone',
    });
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-0.2, 0.55, z],
      halfExtents: [2.25, 0.72, 1.1],
      tag: 'bone',
    });
    // Radiolucent olecranon fossa depression hint
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 6,
      center: [0, 1.85, z + 0.6],
      halfExtents: [0.85, 0.75, 0.7],
      tag: 'soft',
    });

    // Proximal radius (lateral +x) with clear joint space
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [1.55, -1.35, z],
      halfExtents: [0.95, 0.45, 0.95],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [1.55, -6.4, z],
      halfExtents: [0.76, 4.4, 0.76],
      tag: 'bone',
    });

    // Proximal ulna (medial -x) with olecranon shadow
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [-1.15, -1.1, z + 0.6],
      halfExtents: [1.1, 1.35, 1.1],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-1.25, -6.5, z],
      halfExtents: [0.82, 4.5, 0.82],
      tag: 'bone',
    });

    if (implantEnabled) {
      // K-wire / orthopedic lateral fixation pins
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [0.95, 0.4, z + 0.2],
        halfExtents: [0.16, 2.8, 0.16],
        rotationDeg: [0, 0, -40],
        tag: 'implant',
      });
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [-0.85, 0.5, z + 0.2],
        halfExtents: [0.16, 2.7, 0.16],
        rotationDeg: [0, 0, 38],
        tag: 'implant',
      });
    }
  }

  return {
    exam: 'elbow',
    referenceThicknessCm: 7,
    referenceMas: 4,
    referenceKvp: 56,
    referenceSidCm: 100,
    detectorSizeCm: [22, 26],
    primitives: prims,
  };
}

function buildAnklePhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 4.0;
  const prims: PhantomPrimitive[] = [];

  if (projection === 'LAT') {
    // Smooth leg + heel + foot L-profile
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [-0.6, 4.6, z],
      halfExtents: [4.0, 8.2, 3.6],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [1.6, -5.2, z],
      halfExtents: [8.4, 3.4, 3.5],
      tag: 'soft',
    });

    // Distal tibia & superimposed fibula
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-0.5, 5.4, z],
      halfExtents: [1.55, 5.6, 1.55],
      tag: 'bone',
    });
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-0.5, -0.6, z],
      halfExtents: [2.1, 0.85, 1.75],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-1.1, 4.8, z + 1.5],
      halfExtents: [0.68, 5.8, 0.68],
      tag: 'bone',
    });

    // Talus dome + head (clear ankle & subtalar joint spaces!)
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [0.1, -2.55, z],
      halfExtents: [2.3, 1.25, 1.75],
      tag: 'bone',
    });
    // Calcaneus body projecting posteriorly (-x heel)
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-1.8, -5.3, z],
      halfExtents: [3.6, 1.55, 1.9],
      rotationDeg: [0, 0, -10],
      tag: 'bone',
    });
    // Midfoot navicular/cuboid & proximal metatarsals anteriorly (+x)
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [3.1, -3.4, z],
      halfExtents: [1.15, 1.15, 1.55],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [6.4, -4.9, z],
      halfExtents: [0.95, 2.7, 0.95],
      rotationDeg: [0, 0, 108],
      tag: 'bone',
    });

    if (implantEnabled) {
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [-0.9, -0.3, z + 1.6],
        halfExtents: [0.22, 2.3, 0.22],
        rotationDeg: [0, 0, 8],
        tag: 'implant',
      });
    }
  } else {
    // AP Ankle / Mortise view
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 4.4, z],
      halfExtents: [4.2, 8.2, 3.6],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, -3.6, z],
      halfExtents: [4.6, 4.4, 3.8],
      tag: 'soft',
    });

    // Distal tibia shaft + plafond + medial malleolus (-x)
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-0.85, 5.2, z],
      halfExtents: [1.45, 5.5, 1.45],
      tag: 'bone',
    });
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-0.6, -0.4, z],
      halfExtents: [2.25, 0.92, 1.8],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [-2.45, -1.75, z],
      halfExtents: [0.62, 1.15, 0.62],
      rotationDeg: [0, 0, -10],
      tag: 'bone',
    });

    // Distal fibula shaft + lower lateral malleolus (+x)
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [2.35, 4.6, z - 0.5],
      halfExtents: [0.68, 5.8, 0.68],
      tag: 'bone',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [2.65, -2.05, z - 0.5],
      halfExtents: [0.85, 1.45, 0.85],
      tag: 'bone',
    });

    // Talus dome sitting inside mortise joint space
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [0.0, -2.65, z],
      halfExtents: [1.75, 1.05, 1.8],
      tag: 'bone',
    });
    // Calcaneus shadow inferiorly
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [0.1, -5.2, z - 0.6],
      halfExtents: [2.1, 1.9, 2.2],
      tag: 'bone',
    });

    if (implantEnabled) {
      // Lateral fibula mini-plate + malleolar cortical screw
      prims.push({
        shape: 'box',
        material: 'titanium',
        priority: 7,
        center: [3.2, 0.8, z - 0.4],
        halfExtents: [0.24, 3.3, 0.55],
        tag: 'implant',
      });
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [-2.1, -1.0, z + 0.1],
        halfExtents: [0.2, 1.8, 0.2],
        rotationDeg: [0, 0, -48],
        tag: 'implant',
      });
    }
  }

  return {
    exam: 'ankle',
    referenceThicknessCm: 8,
    referenceMas: 4.5,
    referenceKvp: 58,
    referenceSidCm: 100,
    detectorSizeCm: [22, 26],
    primitives: prims,
  };
}

function buildPelvisPhantom(implantEnabled: boolean): PhantomDefinition {
  const z = 10.0;
  const prims: PhantomPrimitive[] = [];

  // Pelvic torso & upper thighs soft-tissue envelope
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0, 2.5, z],
    halfExtents: [18.5, 13.5, 9.6],
    tag: 'soft',
  });
  for (const side of [-1, 1] as const) {
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [side * 9.8, -11.2, z],
      halfExtents: [6.8, 8.8, 6.8],
      tag: 'soft',
    });
  }

  // L5 vertebra & inverted triangular sacrum (midline posterior)
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 5,
    center: [0, 12.2, z + 4.0],
    halfExtents: [2.5, 1.35, 2.0],
    tag: 'bone',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [0, 5.4, z + 4.6],
    halfExtents: [4.8, 5.2, 1.5],
    tag: 'bone',
  });
  prims.push({
    shape: 'box',
    material: 'bone',
    priority: 5,
    center: [0, -0.5, z + 4.8],
    halfExtents: [1.8, 1.8, 1.0],
    tag: 'bone',
  });

  // Subtle rectal gas bubble in true pelvis
  prims.push({
    shape: 'ellipsoid',
    material: 'air',
    priority: 6,
    center: [0.6, 2.2, z + 1.0],
    halfExtents: [1.9, 1.5, 1.6],
    tag: 'airway',
  });

  for (const side of [-1, 1] as const) {
    // Flared iliac wing (with thin cortical iliac crest arc)
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [side * 9.6, 6.2, z + 1.8],
      halfExtents: [5.4, 6.0, 0.9],
      rotationDeg: [0, side * -18, side * 14],
      tag: 'bone',
    });
    // Superior & inferior pubic rami + ischial tuberosity framing obturator foramen
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [side * 4.4, -1.6, z - 2.6],
      halfExtents: [0.85, 3.3, 0.85],
      rotationDeg: [0, 0, side * 74],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [side * 4.2, -5.8, z - 1.2],
      halfExtents: [0.88, 3.1, 0.88],
      rotationDeg: [0, 0, side * -54],
      tag: 'bone',
    });
    prims.push({
      shape: 'capsule',
      material: 'bone',
      priority: 5,
      center: [side * 7.2, -4.4, z + 1.2],
      halfExtents: [1.05, 2.5, 1.05],
      rotationDeg: [0, 0, side * -14],
      tag: 'bone',
    });
    // Distinct radiolucent obturator foramen opening
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 6,
      center: [side * 4.7, -3.7, z - 0.8],
      halfExtents: [1.95, 1.45, 2.5],
      rotationDeg: [0, 0, side * 22],
      tag: 'soft',
    });

    // Acetabulum rim socket
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [side * 8.8, -1.5, z],
      halfExtents: [2.85, 2.65, 2.3],
      shellThicknessCm: 0.72,
      tag: 'bone',
    });

    if (!(implantEnabled && side === -1)) {
      // Native femoral head, neck, greater trochanter & proximal shaft
      prims.push({
        shape: 'ellipsoid',
        material: 'bone',
        priority: 5,
        center: [side * 9.0, -2.0, z],
        halfExtents: [2.35, 2.35, 2.3],
        tag: 'bone',
      });
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * 10.6, -4.1, z],
        halfExtents: [1.25, 2.4, 1.25],
        rotationDeg: [0, 0, side * -44],
        tag: 'bone',
      });
      prims.push({
        shape: 'ellipsoid',
        material: 'bone',
        priority: 5,
        center: [side * 12.6, -4.8, z + 0.4],
        halfExtents: [1.35, 1.75, 1.35],
        tag: 'bone',
      });
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * 11.9, -11.2, z],
        halfExtents: [1.55, 5.4, 1.55],
        rotationDeg: [0, 0, side * 4],
        tag: 'bone',
      });
    }
  }

  if (implantEnabled) {
    // Right total hip arthroplasty (acetabular cup + head + femoral stem in titanium)
    prims.push({
      shape: 'ellipsoid',
      material: 'titanium',
      priority: 7,
      center: [-8.8, -1.6, z],
      halfExtents: [2.6, 2.5, 2.4],
      shellThicknessCm: 0.45,
      tag: 'implant',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'titanium',
      priority: 7,
      center: [-9.0, -2.0, z],
      halfExtents: [1.9, 1.9, 1.9],
      tag: 'implant',
    });
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [-10.6, -4.0, z],
      halfExtents: [0.68, 2.1, 0.68],
      rotationDeg: [0, 0, 44],
      tag: 'implant',
    });
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [-11.9, -10.8, z],
      halfExtents: [0.85, 5.6, 0.85],
      rotationDeg: [0, 0, -4],
      tag: 'implant',
    });
  }

  return {
    exam: 'pelvis',
    referenceThicknessCm: 20,
    referenceMas: 28,
    referenceKvp: 80,
    referenceSidCm: 100,
    detectorSizeCm: [43, 36],
    primitives: prims,
  };
}

function buildAbdomenPhantom(implantEnabled: boolean): PhantomDefinition {
  const z = 10.5;
  const prims: PhantomPrimitive[] = [];

  // Full abdominal torso soft-tissue envelope
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 1,
    center: [0, 0, z],
    halfExtents: [16.2, 20.5, 10.0],
    tag: 'soft',
  });
  // Properitoneal flank fat stripes (subtle radiolucent adipose margins!)
  for (const side of [-1, 1] as const) {
    prims.push({
      shape: 'capsule',
      material: 'adipose',
      priority: 2,
      center: [side * 12.2, 0.5, z],
      halfExtents: [0.95, 11.5, 3.2],
      tag: 'soft',
    });
  }
  // Bilateral renal shadows (subtle slightly denser soft-tissue ovals)
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 3,
    center: [-5.8, 5.6, z + 2.2],
    halfExtents: [2.4, 4.4, 2.2],
    rotationDeg: [0, 0, -14],
    tag: 'soft',
  });
  prims.push({
    shape: 'ellipsoid',
    material: 'softTissue',
    priority: 3,
    center: [5.8, 6.8, z + 2.2],
    halfExtents: [2.3, 4.2, 2.2],
    rotationDeg: [0, 0, 14],
    tag: 'soft',
  });

  // Lower thoracic ribs (10–12)
  for (let i = 0; i < 3; i++) {
    const ry = 17.2 - i * 2.5;
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * (7.2 - i * 0.6), ry, z + 5.6],
        halfExtents: [0.42, 4.4 - i * 0.5, 0.42],
        rotationDeg: [0, 0, side * 112],
        tag: 'bone',
      });
    }
  }

  // Lumbar spine L1–L5 + sacrum upper margin with disc spaces & transverse processes
  for (let i = 0; i < 5; i++) {
    const vy = 10.6 - i * 3.85;
    const hw = 2.15 + i * 0.08;
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [0, vy, z + 5.0],
      halfExtents: [hw, 1.32, 1.85],
      tag: 'bone',
    });
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * (hw + 1.45), vy + 0.1, z + 5.6],
        halfExtents: [0.36, 1.25, 0.36],
        rotationDeg: [0, 0, 90],
        tag: 'bone',
      });
    }
  }
  // Upper sacrum & iliac crests
  prims.push({
    shape: 'ellipsoid',
    material: 'bone',
    priority: 5,
    center: [0, -13.6, z + 5.2],
    halfExtents: [5.4, 5.2, 1.7],
    tag: 'bone',
  });
  for (const side of [-1, 1] as const) {
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [side * 9.8, -12.6, z + 2.4],
      halfExtents: [5.1, 5.6, 0.9],
      rotationDeg: [0, side * -14, side * 16],
      tag: 'bone',
    });
  }

  // Stomach gas bubble (LUQ +x) & colonic/small-bowel gas pockets (dark air shadows!)
  const gasPockets: Array<[number, number, number, number, number, number]> = [
    [6.4, 12.2, z - 2.6, 3.1, 2.3, 2.6],
    [8.2, 4.5, z - 3.2, 2.3, 3.2, 2.4],
    [7.6, -2.5, z - 2.8, 2.0, 2.5, 2.1],
    [-7.8, 1.8, z - 2.6, 2.1, 2.8, 2.3],
    [-6.6, -4.8, z - 2.4, 2.0, 2.2, 2.0],
    [-1.8, 2.8, z - 3.4, 1.9, 1.2, 1.6],
    [2.6, -5.8, z - 3.0, 2.2, 1.3, 1.8],
    [-0.4, -14.8, z - 1.5, 1.8, 1.3, 1.6],
  ];
  for (const [gx, gy, gz, rx, ry, rz] of gasPockets) {
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [gx, gy, gz],
      halfExtents: [rx, ry, rz],
      tag: 'airway',
    });
  }

  if (implantEnabled) {
    // Radiopaque right renal calculus + surgical cholecystectomy clips
    prims.push({
      shape: 'ellipsoid',
      material: 'titanium',
      priority: 7,
      center: [-5.6, 5.2, z + 2.2],
      halfExtents: [0.68, 0.52, 0.52],
      tag: 'implant',
    });
    prims.push({
      shape: 'capsule',
      material: 'titanium',
      priority: 7,
      center: [-4.2, 11.4, z - 1.2],
      halfExtents: [0.16, 0.55, 0.16],
      rotationDeg: [0, 0, 34],
      tag: 'implant',
    });
  }

  return {
    exam: 'abdomen',
    referenceThicknessCm: 21,
    referenceMas: 32,
    referenceKvp: 78,
    referenceSidCm: 100,
    detectorSizeCm: [36, 43],
    primitives: prims,
  };
}

function buildCSpinePhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 6.0;
  const prims: PhantomPrimitive[] = [];

  if (projection === 'LAT') {
    // Neck soft-tissue column + head base + shoulder silhouette
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0.4, 0.2, z],
      halfExtents: [4.8, 9.5, 5.0],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [1.6, 9.6, z],
      halfExtents: [6.8, 3.8, 6.2],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [-0.8, -10.0, z],
      halfExtents: [7.6, 3.8, 6.5],
      tag: 'soft',
    });

    // Anterior pharynx/trachea air column clearly in front of C1–C7 (+x)
    prims.push({
      shape: 'capsule',
      material: 'air',
      priority: 6,
      center: [3.2, -0.4, z],
      halfExtents: [0.85, 7.6, 0.85],
      rotationDeg: [0, 0, 4],
      tag: 'airway',
    });

    // Occiput + mandible angle above C1
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [-2.8, 9.2, z],
      halfExtents: [3.4, 1.35, 3.2],
      tag: 'bone',
    });
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [4.2, 6.4, z],
      halfExtents: [2.8, 1.0, 2.2],
      rotationDeg: [0, 0, 12],
      tag: 'bone',
    });

    // Cervical lordosis arc (C1–C7) with vertebral bodies, disc spaces & posterior spinous processes
    for (let i = 0; i < 7; i++) {
      const cy = 6.6 - i * 2.35;
      const lordosisX = Math.sin((i / 6) * Math.PI) * 1.15 - 0.5;
      const tilt = (i - 3) * -4;
      prims.push({
        shape: 'box',
        material: 'bone',
        priority: 5,
        center: [lordosisX, cy, z],
        halfExtents: [i === 0 ? 1.55 : 0.98, 0.72, 1.25],
        rotationDeg: [0, 0, tilt],
        tag: 'bone',
      });
      // Spinous process projecting posteriorly (-x)
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [lordosisX - 2.35, cy - 0.35, z],
        halfExtents: [0.34, i === 6 ? 1.45 : 0.95, 0.34],
        rotationDeg: [0, 0, 74 + tilt * 0.5],
        tag: 'bone',
      });
    }

    if (implantEnabled) {
      // Anterior cervical fusion titanium plate + 4 screws (C4–C6)
      prims.push({
        shape: 'box',
        material: 'titanium',
        priority: 7,
        center: [1.55, -1.6, z],
        halfExtents: [0.22, 3.0, 0.65],
        rotationDeg: [0, 0, -6],
        tag: 'implant',
      });
      for (const sy of [0.2, -0.8, -2.5, -3.5]) {
        prims.push({
          shape: 'capsule',
          material: 'titanium',
          priority: 7,
          center: [0.85, sy, z],
          halfExtents: [0.16, 0.85, 0.16],
          rotationDeg: [0, 0, 86],
          tag: 'implant',
        });
      }
    }
  } else {
    // AP C-Spine
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 0.6, z],
      halfExtents: [5.4, 9.8, 5.2],
      tag: 'soft',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, -9.2, z],
      halfExtents: [11.2, 4.4, 6.2],
      tag: 'soft',
    });
    // Trachea midline air stripe
    prims.push({
      shape: 'capsule',
      material: 'air',
      priority: 6,
      center: [0, -1.8, z - 2.6],
      halfExtents: [0.85, 6.8, 0.85],
      tag: 'airway',
    });
    // Mandible / skull base shadow at top
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [0, 8.8, z - 2.2],
      halfExtents: [4.2, 1.4, 2.2],
      tag: 'bone',
    });
    // C2–C7 vertebrae + transverse + spinous processes
    for (let i = 0; i < 6; i++) {
      const cy = 5.4 - i * 2.3;
      prims.push({
        shape: 'box',
        material: 'bone',
        priority: 5,
        center: [0, cy, z + 0.8],
        halfExtents: [1.55 + i * 0.08, 0.72, 1.15],
        tag: 'bone',
      });
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [0, cy - 0.15, z + 2.8],
        halfExtents: [0.28, 0.45, 0.28],
        tag: 'bone',
      });
      for (const side of [-1, 1] as const) {
        prims.push({
          shape: 'capsule',
          material: 'bone',
          priority: 5,
          center: [side * (2.25 + i * 0.08), cy, z + 1.2],
          halfExtents: [0.34, 0.65, 0.34],
          rotationDeg: [0, 0, 90],
          tag: 'bone',
        });
      }
    }
    // Medial clavicles at bottom
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * 5.6, -9.2, z - 2.5],
        halfExtents: [0.58, 4.2, 0.58],
        rotationDeg: [0, 0, side * -82],
        tag: 'bone',
      });
    }

    if (implantEnabled) {
      prims.push({
        shape: 'box',
        material: 'titanium',
        priority: 7,
        center: [0, -1.6, z - 0.8],
        halfExtents: [0.75, 3.0, 0.22],
        tag: 'implant',
      });
    }
  }

  return {
    exam: 'cSpine',
    referenceThicknessCm: 12,
    referenceMas: 12,
    referenceKvp: 74,
    referenceSidCm: 150,
    detectorSizeCm: [22, 26],
    primitives: prims,
  };
}

function buildLSpinePhantom(projection: ProjectionId, implantEnabled: boolean): PhantomDefinition {
  const z = 11.0;
  const prims: PhantomPrimitive[] = [];

  if (projection === 'LAT') {
    // Lateral lumbar torso envelope
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 0, z],
      halfExtents: [11.2, 20.8, 12.6],
      tag: 'soft',
    });

    // Anterior bowel gas pockets (+x)
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [6.8, 5.2, z],
      halfExtents: [2.0, 2.5, 2.4],
      tag: 'airway',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [6.2, -3.5, z],
      halfExtents: [1.8, 2.2, 2.2],
      tag: 'airway',
    });

    // Classic lumbar lordosis curved column (L1–L5) + sacrum S1–S2 curving posteriorly (-x)
    for (let i = 0; i < 5; i++) {
      const ly = 11.2 - i * 4.55;
      const lordosisX = Math.sin((i / 4.2) * Math.PI) * 1.65 - 0.8;
      const tilt = (i - 2) * -6.5;
      prims.push({
        shape: 'box',
        material: 'bone',
        priority: 5,
        center: [lordosisX, ly, z],
        halfExtents: [2.25, 1.55, 2.35],
        rotationDeg: [0, 0, tilt],
        tag: 'bone',
      });
      // Thick horizontal spinous process posteriorly (-x)
      prims.push({
        shape: 'box',
        material: 'bone',
        priority: 5,
        center: [lordosisX - 4.2, ly - 0.4, z],
        halfExtents: [1.65, 0.72, 0.55],
        rotationDeg: [0, 0, tilt * 0.6],
        tag: 'bone',
      });
    }
    // Sacral base S1–S2 tilted back
    prims.push({
      shape: 'box',
      material: 'bone',
      priority: 5,
      center: [-1.8, -12.6, z],
      halfExtents: [2.5, 3.4, 2.8],
      rotationDeg: [0, 0, 26],
      tag: 'bone',
    });

    if (implantEnabled) {
      // Lateral view pedicle screws + posterior vertical titanium rod (L3–L5)
      prims.push({
        shape: 'capsule',
        material: 'titanium',
        priority: 7,
        center: [-3.4, -2.5, z + 1.2],
        halfExtents: [0.32, 5.2, 0.32],
        rotationDeg: [0, 0, -10],
        tag: 'implant',
      });
      for (let i = 2; i < 5; i++) {
        const ly = 11.2 - i * 4.55;
        const lordosisX = Math.sin((i / 4.2) * Math.PI) * 1.65 - 0.8;
        prims.push({
          shape: 'capsule',
          material: 'titanium',
          priority: 7,
          center: [lordosisX - 1.2, ly, z + 1.2],
          halfExtents: [0.28, 2.4, 0.28],
          rotationDeg: [0, 0, 90],
          tag: 'implant',
        });
      }
    }
  } else {
    // AP L-Spine
    prims.push({
      shape: 'ellipsoid',
      material: 'softTissue',
      priority: 1,
      center: [0, 0, z],
      halfExtents: [14.5, 20.8, 10.6],
      tag: 'soft',
    });
    // Flank fat / psoas borders
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'capsule',
        material: 'adipose',
        priority: 2,
        center: [side * 7.6, 1.0, z],
        halfExtents: [0.85, 9.5, 3.0],
        rotationDeg: [0, 0, side * 10],
        tag: 'soft',
      });
    }
    // Scattered bowel gas
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [6.4, 6.2, z - 4.0],
      halfExtents: [2.1, 1.8, 1.9],
      tag: 'airway',
    });
    prims.push({
      shape: 'ellipsoid',
      material: 'air',
      priority: 6,
      center: [-6.8, -1.8, z - 4.0],
      halfExtents: [1.9, 1.6, 1.7],
      tag: 'airway',
    });

    // T12 + 12th rib pair
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [side * 5.6, 15.6, z + 4.8],
        halfExtents: [0.42, 3.8, 0.42],
        rotationDeg: [0, 0, side * 110],
        tag: 'bone',
      });
    }

    // L1–L5 vertebral bodies, transverse processes, spinous processes & pedicle eyes
    for (let i = 0; i < 5; i++) {
      const ly = 11.4 - i * 4.55;
      const hw = 2.4 + i * 0.14;
      prims.push({
        shape: 'box',
        material: 'bone',
        priority: 5,
        center: [0, ly, z + 4.6],
        halfExtents: [hw, 1.55, 2.0],
        tag: 'bone',
      });
      // Spinous process midline teardrop
      prims.push({
        shape: 'capsule',
        material: 'bone',
        priority: 5,
        center: [0, ly - 0.15, z + 7.2],
        halfExtents: [0.44, 0.92, 0.44],
        tag: 'bone',
      });
      for (const side of [-1, 1] as const) {
        prims.push({
          shape: 'capsule',
          material: 'bone',
          priority: 5,
          center: [side * (hw + 1.8), ly + 0.1, z + 5.6],
          halfExtents: [0.42, 1.55, 0.42],
          rotationDeg: [0, 0, 90],
          tag: 'bone',
        });
      }
    }

    // Sacrum & medial iliac crest hints
    prims.push({
      shape: 'ellipsoid',
      material: 'bone',
      priority: 5,
      center: [0, -14.2, z + 5.0],
      halfExtents: [5.6, 5.2, 1.8],
      tag: 'bone',
    });
    for (const side of [-1, 1] as const) {
      prims.push({
        shape: 'ellipsoid',
        material: 'bone',
        priority: 5,
        center: [side * 9.8, -13.2, z + 2.8],
        halfExtents: [4.8, 5.2, 0.9],
        tag: 'bone',
      });
    }

    if (implantEnabled) {
      // Bilateral posterior pedicle screws + titanium vertical fixation rods (L3–L5)
      for (const side of [-1, 1] as const) {
        prims.push({
          shape: 'capsule',
          material: 'titanium',
          priority: 7,
          center: [side * 1.9, -2.2, z + 6.4],
          halfExtents: [0.3, 5.4, 0.3],
          tag: 'implant',
        });
        for (let i = 2; i < 5; i++) {
          const ly = 11.4 - i * 4.55;
          prims.push({
            shape: 'ellipsoid',
            material: 'titanium',
            priority: 7,
            center: [side * 1.9, ly, z + 6.0],
            halfExtents: [0.65, 0.65, 0.9],
            tag: 'implant',
          });
        }
      }
    }
  }

  return {
    exam: 'lSpine',
    referenceThicknessCm: 22,
    referenceMas: 40,
    referenceKvp: 84,
    referenceSidCm: 100,
    detectorSizeCm: [26, 42],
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
    case 'shoulder':
      return buildShoulderPhantom(implantEnabled);
    case 'elbow':
      return buildElbowPhantom(projection, implantEnabled);
    case 'ankle':
      return buildAnklePhantom(projection, implantEnabled);
    case 'pelvis':
      return buildPelvisPhantom(implantEnabled);
    case 'abdomen':
      return buildAbdomenPhantom(implantEnabled);
    case 'cSpine':
      return buildCSpinePhantom(projection, implantEnabled);
    case 'lSpine':
      return buildLSpinePhantom(projection, implantEnabled);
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
