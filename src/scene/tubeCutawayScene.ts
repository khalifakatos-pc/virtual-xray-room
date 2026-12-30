import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { MachineParams, TubePartId } from '../types/lab';

export interface TubeCutawayCallbacks {
  onSelectPart: (part: TubePartId) => void;
}

interface CameraTargetPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

const DEFAULT_CAMERA_POSE: CameraTargetPose = {
  position: new THREE.Vector3(0.15, 0.35, 5.45),
  target: new THREE.Vector3(0.15, -0.58, 0),
};

const PART_CAMERA_POSES: Record<TubePartId, CameraTargetPose> = {
  cathode: {
    position: new THREE.Vector3(-2.15, -0.15, 2.35),
    target: new THREE.Vector3(-1.05, -0.58, 0),
  },
  focusingCup: {
    position: new THREE.Vector3(-1.85, -0.1, 2.0),
    target: new THREE.Vector3(-0.92, -0.58, 0),
  },
  electronBeam: {
    position: new THREE.Vector3(-0.35, -0.12, 2.25),
    target: new THREE.Vector3(-0.22, -0.58, 0),
  },
  anode: {
    position: new THREE.Vector3(0.15, 0.65, 2.85),
    target: new THREE.Vector3(0.62, 0.0, 0),
  },
  stator: {
    position: new THREE.Vector3(2.45, 0.55, 2.55),
    target: new THREE.Vector3(1.56, 0.0, 0),
  },
  focalTrack: {
    position: new THREE.Vector3(-0.1, -0.68, 1.82),
    target: new THREE.Vector3(0.51, -0.58, 0),
  },
  envelope: {
    position: new THREE.Vector3(-0.15, 1.05, 3.85),
    target: new THREE.Vector3(0.1, 0.02, 0),
  },
  housing: {
    position: new THREE.Vector3(-0.85, 1.35, 4.95),
    target: new THREE.Vector3(0.1, -0.15, 0),
  },
  windowFilter: {
    position: new THREE.Vector3(0.45, -1.18, 2.25),
    target: new THREE.Vector3(0.51, -1.18, 0),
  },
  collimator: {
    position: new THREE.Vector3(0.55, -2.02, 3.15),
    target: new THREE.Vector3(0.51, -1.86, 0),
  },
};

const ALL_TUBE_PARTS: TubePartId[] = [
  'cathode',
  'focusingCup',
  'electronBeam',
  'anode',
  'stator',
  'focalTrack',
  'envelope',
  'housing',
  'windowFilter',
  'collimator',
];

const DEFAULT_PARAMS: MachineParams = {
  station: 'bucky',
  exam: 'chest',
  projection: 'PA',
  kvp: 115,
  mas: 3.2,
  sidCm: 180,
  oidCm: 5,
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

const FOCAL_X = 0.51;
const FOCAL_Y = -0.58;
const ANODE_CENTER_X = 0.63;
const CATHODE_X = -1.02;
const ELECTRON_COUNT = 72;

interface ElectronSeed {
  progress: number;
  speedJitter: number;
  offsetY: number;
  offsetZ: number;
  curveFactor: number;
}

interface EmissiveSnapshot {
  color: THREE.Color;
  intensity: number;
}

function createAnodeTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    const grad = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.5);
    grad.addColorStop(0, '#5a6270');
    grad.addColorStop(0.55, '#8c96a4');
    grad.addColorStop(0.68, '#b4bec9');
    grad.addColorStop(0.92, '#7d8796');
    grad.addColorStop(1, '#4b5563');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric machining grooves
    for (let r = 40; r < size * 0.49; r += 5) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = r % 10 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(15,23,42,0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Radial thermal expansion slots so rotation is clearly legible
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
      ctx.fillRect(size * 0.14, -4, size * 0.15, 8);
      ctx.restore();
    }

    // Bright focal track ring marker
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.4, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    ctx.lineWidth = 22;
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeelConeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Horizontal gradient: left = cathode side (higher intensity ~1.18), right = anode side (~0.75)
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1); // 0 = top near collimator, 1 = bottom exit
      const verticalFade = 0.22 + 0.58 * (1 - v * 0.78);
      const rowGrad = ctx.createLinearGradient(0, y, w, y);
      rowGrad.addColorStop(0.0, `rgba(34, 211, 238, ${(verticalFade * 0.85).toFixed(3)})`);
      rowGrad.addColorStop(0.28, `rgba(103, 232, 249, ${(verticalFade * 0.72).toFixed(3)})`);
      rowGrad.addColorStop(0.68, `rgba(56, 189, 248, ${(verticalFade * 0.42).toFixed(3)})`);
      rowGrad.addColorStop(1.0, `rgba(14, 116, 144, ${(verticalFade * 0.16).toFixed(3)})`);
      ctx.fillStyle = rowGrad;
      ctx.fillRect(0, y, w, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeelBarTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 36;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, '#22d3ee');
    grad.addColorStop(0.32, '#67e8f9');
    grad.addColorStop(0.68, '#0284c7');
    grad.addColorStop(1.0, '#0f2942');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);

    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('−  120%', 8, h / 2);
    ctx.textAlign = 'center';
    ctx.fillText('100%', w / 2, h / 2);
    ctx.textAlign = 'right';
    ctx.fillText('75%  +', w - 8, h / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOilTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#b45309');
    grad.addColorStop(0.5, '#d97706');
    grad.addColorStop(1, '#92400e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TubeCutawayController {
  private readonly container: HTMLElement;
  private readonly callbacks: TubeCutawayCallbacks;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNDC = new THREE.Vector2();
  private readonly resizeObserver: ResizeObserver | null;

  private readonly partGroups = new Map<TubePartId, THREE.Group>();
  private readonly pickableMeshes: THREE.Object3D[] = [];
  private readonly emissiveSnapshots = new Map<THREE.MeshStandardMaterial, EmissiveSnapshot>();
  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;

  private params: MachineParams = { ...DEFAULT_PARAMS };
  private selectedPart: TubePartId | null = null;
  private cameraLerpActive = false;
  private readonly desiredCamPos = DEFAULT_CAMERA_POSE.position.clone();
  private readonly desiredTarget = DEFAULT_CAMERA_POSE.target.clone();

  private readonly disposableGeometries: THREE.BufferGeometry[] = [];
  private readonly disposableMaterials: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];

  // Animated & parametric sub-elements
  private readonly anodeRotorGroup: THREE.Group;
  private readonly anodeDiskMat: THREE.MeshStandardMaterial;
  private readonly focalTrackRingMat: THREE.MeshStandardMaterial;
  private readonly focalSpotPatch: THREE.Mesh;
  private readonly focalSpotMat: THREE.MeshStandardMaterial;
  private readonly focalGuideSmall: THREE.Line;
  private readonly focalGuideLarge: THREE.Line;
  private readonly filamentSmallMat: THREE.MeshStandardMaterial;
  private readonly filamentLargeMat: THREE.MeshStandardMaterial;
  private readonly electronMesh: THREE.InstancedMesh;
  private readonly electronMat: THREE.MeshBasicMaterial;
  private readonly electronSeeds: ElectronSeed[] = [];
  private readonly dummy = new THREE.Object3D();
  private readonly alFilterPlate: THREE.Mesh;
  private readonly bladeLeft: THREE.Mesh;
  private readonly bladeRight: THREE.Mesh;
  private readonly bladeFront: THREE.Mesh;
  private readonly bladeBack: THREE.Mesh;
  private readonly beamConeMesh: THREE.Mesh;
  private readonly beamConeMat: THREE.MeshBasicMaterial;
  private readonly heelBarMesh: THREE.Mesh;
  private readonly heelBarMat: THREE.MeshBasicMaterial;
  private readonly lightFieldRay: THREE.Mesh;
  private readonly beamEnvelopeMat: THREE.MeshBasicMaterial;
  private readonly pulseLight: THREE.PointLight;

  private testFireTimeLeft = 0;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private disposed = false;
  private pointerDownPos: { x: number; y: number } | null = null;
  private elapsedSec = 0;

  constructor(container: HTMLElement, callbacks: TubeCutawayCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#08101f');
    this.scene.fog = new THREE.Fog('#08101f', 10, 22);

    const width = Math.max(1, container.clientWidth || 640);
    const height = Math.max(1, container.clientHeight || 480);

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.08, 40);
    this.camera.position.copy(DEFAULT_CAMERA_POSE.position);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 1.3;
    this.controls.maxDistance = 10.5;
    this.controls.target.copy(DEFAULT_CAMERA_POSE.target);
    this.controls.update();

    this.controls.addEventListener('start', this.handleUserOrbitStart);

    this.setupLighting();

    // Create subtle studio reference grid beneath the cone
    const grid = new THREE.GridHelper(12, 24, '#1e3a5f', '#111c33');
    grid.position.y = -3.28;
    this.disposableGeometries.push(grid.geometry);
    if (Array.isArray(grid.material)) {
      this.disposableMaterials.push(...grid.material);
    } else {
      this.disposableMaterials.push(grid.material);
    }
    this.scene.add(grid);

    // Build textures
    const anodeTex = this.trackTexture(createAnodeTexture());
    const oilTex = this.trackTexture(createOilTexture());
    const heelConeTex = this.trackTexture(createHeelConeTexture());
    const heelBarTex = this.trackTexture(createHeelBarTexture());

    // Selection halo
    this.haloMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: '#22d3ee',
        wireframe: true,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
      })
    );
    const haloGeo = this.trackGeometry(new THREE.SphereGeometry(0.5, 18, 12));
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.visible = false;
    this.scene.add(this.haloMesh);

    // Interactive flash point light at focal spot
    this.pulseLight = new THREE.PointLight('#67e8f9', 0.9, 6.5, 1.8);
    this.pulseLight.position.set(FOCAL_X - 0.06, FOCAL_Y - 0.08, 0.35);
    this.scene.add(this.pulseLight);

    // Build all 10 named tube part groups
    for (const part of ALL_TUBE_PARTS) {
      const group = new THREE.Group();
      group.name = `tube-part-${part}`;
      this.partGroups.set(part, group);
      this.scene.add(group);
    }

    // 1. HOUSING (Lead-lined outer casing + dielectric cooling oil cutaway)
    this.buildHousing(oilTex);

    // 2. ENVELOPE (Glass / ceramic vacuum envelope cutaway)
    this.buildEnvelope();

    // 3. FOCUSING CUP (Negative molybdenum cup aiming at focal track)
    this.buildFocusingCup();

    // 4. CATHODE (Dual tungsten filaments inside cup + insulator stems)
    const { smallMat, largeMat } = this.buildCathode();
    this.filamentSmallMat = smallMat;
    this.filamentLargeMat = largeMat;

    // 5. ELECTRON BEAM (Instanced accelerated electrons + faint clickable envelope)
    const { instanced, mat, envMat } = this.buildElectronBeam();
    this.electronMesh = instanced;
    this.electronMat = mat;
    this.beamEnvelopeMat = envMat;

    // 6. STATOR & BEARINGS (Cutaway copper induction windings + spinning shaft)
    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(ANODE_CENTER_X, 0, 0);
    this.anodeRotorGroup = rotorGroup;
    this.buildStator(rotorGroup);

    // 7. ANODE (Rotating beveled tungsten disk)
    this.anodeDiskMat = this.buildAnode(rotorGroup, anodeTex);
    this.scene.add(rotorGroup);

    // 8. FOCAL TRACK / LINE-FOCUS TARGET
    const focalParts = this.buildFocalTrack();
    this.focalTrackRingMat = focalParts.ringMat;
    this.focalSpotPatch = focalParts.spotPatch;
    this.focalSpotMat = focalParts.spotMat;
    this.focalGuideSmall = focalParts.guideSmall;
    this.focalGuideLarge = focalParts.guideLarge;

    // 9. WINDOW & ADDED AL FILTER
    this.alFilterPlate = this.buildWindowAndFilter();

    // 10. COLLIMATOR, MIRROR, DUAL BLADES & HEEL-EFFECT X-RAY CONE
    const colParts = this.buildCollimator(heelConeTex, heelBarTex);
    this.bladeLeft = colParts.bladeLeft;
    this.bladeRight = colParts.bladeRight;
    this.bladeFront = colParts.bladeFront;
    this.bladeBack = colParts.bladeBack;
    this.beamConeMesh = colParts.beamConeMesh;
    this.beamConeMat = colParts.beamConeMat;
    this.heelBarMesh = colParts.heelBarMesh;
    this.heelBarMat = colParts.heelBarMat;
    this.lightFieldRay = colParts.lightFieldRay;

    // Pointer listeners on canvas
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);

    // ResizeObserver support
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    } else {
      this.resizeObserver = null;
    }

    this.applyParamVisuals();
    this.lastTimestamp = performance.now();
    this.loop(this.lastTimestamp);
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.disposableGeometries.push(geo);
    return geo;
  }

  private trackMaterial<T extends THREE.Material>(mat: T): T {
    this.disposableMaterials.push(mat);
    return mat;
  }

  private trackTexture<T extends THREE.Texture>(tex: T): T {
    this.disposableTextures.push(tex);
    return tex;
  }

  private registerPickable(part: TubePartId, object: THREE.Object3D): void {
    object.userData.tubePartId = part;
    this.pickableMeshes.push(object);
    if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
      if (!this.emissiveSnapshots.has(object.material)) {
        this.emissiveSnapshots.set(object.material, {
          color: object.material.emissive.clone(),
          intensity: object.material.emissiveIntensity,
        });
      }
    }
  }

  private addPartMesh(
    part: TubePartId,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent?: THREE.Object3D
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(this.trackGeometry(geo), this.trackMaterial(mat));
    const target = parent ?? this.partGroups.get(part)!;
    target.add(mesh);
    this.registerPickable(part, mesh);
    return mesh;
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight('#dbeafe', '#0f172a', 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#f8fafc', 1.85);
    key.position.set(3.5, 4.8, 5.5);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#38bdf8', 1.1);
    rim.position.set(-4.5, 2.0, -3.5);
    this.scene.add(rim);

    const underFill = new THREE.DirectionalLight('#94a3b8', 0.55);
    underFill.position.set(0.5, -4.0, 2.5);
    this.scene.add(underFill);
  }

  private buildHousing(oilTex: THREE.Texture): void {
    const group = this.partGroups.get('housing')!;

    // Outer anodized protective shell (back cutaway cylinder)
    const outerMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.55,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    const outerShell = this.addPartMesh(
      'housing',
      new THREE.CylinderGeometry(1.24, 1.24, 4.55, 40, 1, true, Math.PI * 0.62, Math.PI * 1.1),
      outerMat
    );
    outerShell.rotation.z = -Math.PI / 2;
    outerShell.position.set(0.18, 0, 0);

    // Lead inner lining layer (pale dull lead gray)
    const leadMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.35,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
    const leadShell = this.addPartMesh(
      'housing',
      new THREE.CylinderGeometry(1.16, 1.16, 4.46, 36, 1, true, Math.PI * 0.62, Math.PI * 1.1),
      leadMat
    );
    leadShell.rotation.z = -Math.PI / 2;
    leadShell.position.set(0.18, 0, 0);

    // Dielectric cooling oil cutaway layer between housing & envelope
    const oilMat = new THREE.MeshStandardMaterial({
      map: oilTex,
      color: '#f59e0b',
      transparent: true,
      opacity: 0.24,
      roughness: 0.15,
      metalness: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const oilShell = this.addPartMesh(
      'housing',
      new THREE.CylinderGeometry(1.12, 1.12, 4.25, 32, 1, true, Math.PI * 0.64, Math.PI * 1.04),
      oilMat
    );
    oilShell.rotation.z = -Math.PI / 2;
    oilShell.position.set(0.18, 0, 0);

    // Cutaway edge rim caps at top and bottom of housing cross-section
    const capEdgeMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      metalness: 0.6,
      roughness: 0.35,
    });
    const topEdge = this.addPartMesh('housing', new THREE.BoxGeometry(4.56, 0.08, 0.10), capEdgeMat);
    topEdge.position.set(0.18, 1.20, 0.0);
    const botLeftEdge = this.addPartMesh('housing', new THREE.BoxGeometry(2.1, 0.08, 0.10), capEdgeMat);
    botLeftEdge.position.set(-1.05, -1.06, -0.58);
    const botRightEdge = this.addPartMesh('housing', new THREE.BoxGeometry(1.45, 0.08, 0.10), capEdgeMat);
    botRightEdge.position.set(1.74, -1.06, -0.58);

    // Left and right HV end caps with cable receptacles
    const endCapGeo = new THREE.CylinderGeometry(1.24, 1.24, 0.16, 36);
    const leftCap = this.addPartMesh('housing', endCapGeo, outerMat);
    leftCap.rotation.z = Math.PI / 2;
    leftCap.position.set(-2.12, 0, 0);

    const rightCap = this.addPartMesh('housing', new THREE.CylinderGeometry(1.24, 1.24, 0.16, 36), outerMat);
    rightCap.rotation.z = Math.PI / 2;
    rightCap.position.set(2.48, 0, 0);

    // High-voltage cable boots on top back
    const bootMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.55, metalness: 0.25 });
    const bootCathode = this.addPartMesh('housing', new THREE.CylinderGeometry(0.19, 0.23, 0.52, 20), bootMat);
    bootCathode.position.set(-1.35, 1.38, -0.35);
    const bootAnode = this.addPartMesh('housing', new THREE.CylinderGeometry(0.19, 0.23, 0.52, 20), bootMat);
    bootAnode.position.set(1.72, 1.38, -0.35);

    // Subtle mounting trunnion ring behind housing
    const accentMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', metalness: 0.5, roughness: 0.4 });
    const ring = this.addPartMesh(
      'housing',
      new THREE.TorusGeometry(1.27, 0.032, 12, 48, Math.PI * 1.15),
      accentMat
    );
    ring.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.575);
    ring.position.set(0.51, 0, 0);
    group.updateMatrixWorld();
  }

  private buildEnvelope(): void {
    // Borosilicate glass / ceramic cutaway envelope enclosing cathode & anode
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.15,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const lathePoints = [
      new THREE.Vector2(0.32, -1.62),
      new THREE.Vector2(0.38, -1.42),
      new THREE.Vector2(0.68, -1.16),
      new THREE.Vector2(0.95, -0.68),
      new THREE.Vector2(0.96, 0.65),
      new THREE.Vector2(0.56, 1.04),
      new THREE.Vector2(0.46, 1.24),
      new THREE.Vector2(0.46, 2.02),
    ];

    const envGeo = new THREE.LatheGeometry(lathePoints, 42, Math.PI * 0.62, Math.PI * 1.1);
    const envelope = this.addPartMesh('envelope', envGeo, glassMat);
    envelope.rotation.z = -Math.PI / 2;
    envelope.position.set(0.06, 0, 0);

    // Thin ceramic collar rings marking vacuum seals
    const ceramicMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.08 });
    const leftSeal = this.addPartMesh(
      'envelope',
      new THREE.TorusGeometry(0.36, 0.038, 12, 32, Math.PI * 1.2),
      ceramicMat
    );
    leftSeal.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.6);
    leftSeal.position.set(-1.54, 0, 0);

    const rightSeal = this.addPartMesh(
      'envelope',
      new THREE.TorusGeometry(0.49, 0.04, 12, 32, Math.PI * 1.2),
      ceramicMat
    );
    rightSeal.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.6);
    rightSeal.position.set(1.16, 0, 0);
  }

  private buildFocusingCup(): void {
    const cupMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.85,
      roughness: 0.28,
    });

    // Machined cylindrical block recessed toward anode (+X)
    const body = this.addPartMesh('focusingCup', new THREE.CylinderGeometry(0.24, 0.28, 0.34, 24), cupMat);
    body.rotation.z = Math.PI / 2;
    body.position.set(CATHODE_X - 0.14, FOCAL_Y, 0);

    // Cutaway bevel shroud opening facing +X
    const shroud = this.addPartMesh(
      'focusingCup',
      new THREE.TorusGeometry(0.20, 0.048, 12, 24, Math.PI * 1.5),
      cupMat
    );
    shroud.rotation.y = Math.PI / 2;
    shroud.rotation.x = Math.PI * 0.25;
    shroud.position.set(CATHODE_X + 0.04, FOCAL_Y, 0);

    // Insulated mounting stem descending back into cathode end seal
    const stemMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.65, roughness: 0.35 });
    const stem = this.addPartMesh('focusingCup', new THREE.CylinderGeometry(0.06, 0.075, 0.82, 16), stemMat);
    stem.rotation.z = Math.PI / 2 - 0.32;
    stem.position.set(CATHODE_X - 0.68, FOCAL_Y + 0.18, -0.02);
  }

  private buildCathode(): {
    smallMat: THREE.MeshStandardMaterial;
    largeMat: THREE.MeshStandardMaterial;
  } {
    const smallMat = new THREE.MeshStandardMaterial({
      color: '#fde68a',
      emissive: '#f59e0b',
      emissiveIntensity: 1.5,
      metalness: 0.4,
      roughness: 0.25,
    });
    const largeMat = new THREE.MeshStandardMaterial({
      color: '#fed7aa',
      emissive: '#f97316',
      emissiveIntensity: 2.2,
      metalness: 0.4,
      roughness: 0.25,
    });

    // Small helical filament (0.6 mm focal spot)
    const smallCoilPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const angle = t * Math.PI * 8;
      smallCoilPts.push(new THREE.Vector3(CATHODE_X + 0.02, FOCAL_Y + 0.065 + (t - 0.5) * 0.11, Math.sin(angle) * 0.032));
    }
    const smallCurve = new THREE.CatmullRomCurve3(smallCoilPts);
    this.addPartMesh('cathode', new THREE.TubeGeometry(smallCurve, 36, 0.013, 8, false), smallMat);

    // Large helical filament (1.2 mm focal spot)
    const largeCoilPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 36; i++) {
      const t = i / 36;
      const angle = t * Math.PI * 10;
      largeCoilPts.push(new THREE.Vector3(CATHODE_X + 0.02, FOCAL_Y - 0.06 + (t - 0.5) * 0.16, Math.sin(angle) * 0.04));
    }
    const largeCurve = new THREE.CatmullRomCurve3(largeCoilPts);
    this.addPartMesh('cathode', new THREE.TubeGeometry(largeCurve, 44, 0.015, 8, false), largeMat);

    // Filament lead rods
    const rodMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.8, roughness: 0.2 });
    for (const dy of [-0.11, 0.02, 0.11]) {
      const rod = this.addPartMesh('cathode', new THREE.CylinderGeometry(0.011, 0.011, 0.55, 8), rodMat);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(CATHODE_X - 0.28, FOCAL_Y + dy, -0.02);
    }

    return { smallMat, largeMat };
  }

  private buildElectronBeam(): {
    instanced: THREE.InstancedMesh;
    mat: THREE.MeshBasicMaterial;
    envMat: THREE.MeshBasicMaterial;
  } {
    const startX = CATHODE_X + 0.08;
    const endX = FOCAL_X - 0.02;
    const len = endX - startX;

    // Subtle translucent beam envelope for visual legibility & easy raycast clicking
    const envMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      })
    );
    const envGeo = this.trackGeometry(new THREE.CylinderGeometry(0.075, 0.036, len, 16, 1, true));
    const envelopeMesh = new THREE.Mesh(envGeo, envMat);
    envelopeMesh.rotation.z = -Math.PI / 2;
    envelopeMesh.position.set((startX + endX) / 2, FOCAL_Y, 0);
    this.partGroups.get('electronBeam')!.add(envelopeMesh);
    this.registerPickable('electronBeam', envelopeMesh);

    // Animated electron stream instances
    const electronGeo = this.trackGeometry(new THREE.CapsuleGeometry(0.016, 0.055, 4, 8));
    electronGeo.rotateZ(Math.PI / 2);
    const mat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0.92,
      })
    );
    const instanced = new THREE.InstancedMesh(electronGeo, mat, ELECTRON_COUNT);
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < ELECTRON_COUNT; i++) {
      const s1 = ((i * 73) % 100) / 100;
      const s2 = ((i * 37) % 100) / 100;
      this.electronSeeds.push({
        progress: i / ELECTRON_COUNT,
        speedJitter: 0.85 + s1 * 0.3,
        offsetY: (s1 - 0.5) * 0.11,
        offsetZ: (s2 - 0.5) * 0.07,
        curveFactor: (s1 - 0.5) * 0.08,
      });
    }

    this.partGroups.get('electronBeam')!.add(instanced);
    this.registerPickable('electronBeam', instanced);

    return { instanced, mat, envMat };
  }

  private buildStator(rotorGroup: THREE.Group): void {
    // Copper rotor cylinder spinning inside stator
    const copperMat = new THREE.MeshStandardMaterial({
      color: '#d97706',
      metalness: 0.82,
      roughness: 0.3,
    });
    const rotorCyl = this.addPartMesh(
      'stator',
      new THREE.CylinderGeometry(0.32, 0.32, 0.92, 24),
      copperMat,
      rotorGroup
    );
    rotorCyl.rotation.z = Math.PI / 2;
    rotorCyl.position.set(0.86, 0, 0);

    // Anode stem & molybdenum shaft connecting rotor to anode disk
    const shaftMat = new THREE.MeshStandardMaterial({
      color: '#94a3b8',
      metalness: 0.85,
      roughness: 0.25,
    });
    const shaft = this.addPartMesh(
      'stator',
      new THREE.CylinderGeometry(0.11, 0.14, 0.52, 20),
      shaftMat,
      rotorGroup
    );
    shaft.rotation.z = Math.PI / 2;
    shaft.position.set(0.28, 0, 0);

    // Visible ball bearings ring collar
    const bearingMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.95,
      roughness: 0.15,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ball = this.addPartMesh('stator', new THREE.SphereGeometry(0.045, 10, 10), bearingMat, rotorGroup);
      ball.position.set(1.22, Math.sin(a) * 0.21, Math.cos(a) * 0.21);
    }

    // Stationary cutaway stator coils outside vacuum envelope
    const coilMat = new THREE.MeshStandardMaterial({
      color: '#b45309',
      metalness: 0.65,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });
    const coreMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.72,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    const statorCore = this.addPartMesh(
      'stator',
      new THREE.CylinderGeometry(0.64, 0.64, 0.74, 28, 1, true, Math.PI * 0.52, Math.PI * 1.18),
      coreMat
    );
    statorCore.rotation.z = -Math.PI / 2;
    statorCore.position.set(ANODE_CENTER_X + 0.90, 0, 0);

    for (const dx of [0.64, 0.90, 1.16]) {
      const winding = this.addPartMesh(
        'stator',
        new THREE.TorusGeometry(0.55, 0.065, 12, 28, Math.PI * 1.2),
        coilMat
      );
      winding.rotation.set(0, Math.PI / 2, -Math.PI * 0.6);
      winding.position.set(ANODE_CENTER_X + dx, 0, 0);
    }
  }

  private buildAnode(rotorGroup: THREE.Group, anodeTex: THREE.Texture): THREE.MeshStandardMaterial {
    // Beveled rotating tungsten/molybdenum disk:
    // Inner face (r=0.46) sits slightly LEFT (-X) of outer rim (r=0.76) so bottom bevel normal faces left & down (-X, -Y)
    const profile = [
      new THREE.Vector2(0.11, -0.17),
      new THREE.Vector2(0.42, -0.15),
      new THREE.Vector2(0.48, -0.145),
      new THREE.Vector2(0.75, -0.055),
      new THREE.Vector2(0.77, 0.03),
      new THREE.Vector2(0.71, 0.12),
      new THREE.Vector2(0.14, 0.12),
    ];

    const diskGeo = new THREE.LatheGeometry(profile, 48);
    diskGeo.rotateZ(-Math.PI / 2); // local +Y -> world +X

    const diskMat = new THREE.MeshStandardMaterial({
      map: anodeTex,
      color: '#cbd5e1',
      metalness: 0.78,
      roughness: 0.28,
      emissive: '#9a3412',
      emissiveIntensity: 0.08,
    });

    const disk = new THREE.Mesh(this.trackGeometry(diskGeo), this.trackMaterial(diskMat));
    rotorGroup.add(disk);
    this.registerPickable('anode', disk);
    return diskMat;
  }

  private buildFocalTrack(): {
    ringMat: THREE.MeshStandardMaterial;
    spotPatch: THREE.Mesh;
    spotMat: THREE.MeshStandardMaterial;
    guideSmall: THREE.Line;
    guideLarge: THREE.Line;
  } {
    // Circular tungsten-rhenium focal track beveled band on anode face
    const trackProfile = [
      new THREE.Vector2(0.51, -0.14),
      new THREE.Vector2(0.71, -0.073),
    ];
    const ringGeo = new THREE.LatheGeometry(trackProfile, 48);
    ringGeo.rotateZ(-Math.PI / 2);

    const ringMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      emissive: '#f97316',
      emissiveIntensity: 0.25,
      metalness: 0.85,
      roughness: 0.22,
      side: THREE.DoubleSide,
    });
    const ringMesh = this.addPartMesh('focalTrack', ringGeo, ringMat);
    ringMesh.position.set(ANODE_CENTER_X, 0, 0);

    // Glowing impact hotspot patch centered at bottom bevel (FOCAL_X, FOCAL_Y, 0)
    const spotMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#fb923c',
      emissiveIntensity: 2.2,
      roughness: 0.1,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const spotPatch = this.addPartMesh('focalTrack', new THREE.BoxGeometry(0.035, 0.16, 0.10), spotMat);
    spotPatch.position.set(FOCAL_X + 0.008, FOCAL_Y, 0.02);
    spotPatch.rotation.z = 0.29; // Match ~16.5° target bevel

    // Line-focus principle projection ticks descending straight down toward beam window
    const makeGuideLine = (halfWidth: number, color: string): THREE.Line => {
      const geo = this.trackGeometry(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(FOCAL_X - halfWidth, FOCAL_Y - 0.1, 0.12),
          new THREE.Vector3(FOCAL_X - halfWidth, FOCAL_Y - 0.48, 0.12),
          new THREE.Vector3(FOCAL_X + halfWidth, FOCAL_Y - 0.48, 0.12),
          new THREE.Vector3(FOCAL_X + halfWidth, FOCAL_Y - 0.1, 0.12),
        ])
      );
      const mat = this.trackMaterial(
        new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.82 })
      );
      const line = new THREE.Line(geo, mat);
      this.partGroups.get('focalTrack')!.add(line);
      return line;
    };

    const guideSmall = makeGuideLine(0.035, '#22d3ee');
    const guideLarge = makeGuideLine(0.075, '#f59e0b');

    return { ringMat, spotPatch, spotMat, guideSmall, guideLarge };
  }

  private buildWindowAndFilter(): THREE.Mesh {
    // Low-absorption exit window bezel
    const bezelMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      metalness: 0.72,
      roughness: 0.35,
    });
    const frame = this.addPartMesh('windowFilter', new THREE.BoxGeometry(0.86, 0.09, 0.74), bezelMat);
    frame.position.set(FOCAL_X, -1.07, 0);

    // Thin beryllium / glass inherent exit port disk
    const portMat = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.55,
      metalness: 0.15,
      roughness: 0.08,
    });
    const port = this.addPartMesh('windowFilter', new THREE.BoxGeometry(0.56, 0.045, 0.50), portMat);
    port.position.set(FOCAL_X, -1.11, 0);

    // Adjustable Added Aluminum Filtration sheet (thickness scales with addedFilterMm)
    const alMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.88,
      roughness: 0.22,
      emissive: '#0ea5e9',
      emissiveIntensity: 0.05,
    });
    const alPlate = this.addPartMesh('windowFilter', new THREE.BoxGeometry(0.64, 0.06, 0.58), alMat);
    alPlate.position.set(FOCAL_X, -1.21, 0);
    return alPlate;
  }

  private buildCollimator(
    heelConeTex: THREE.Texture,
    heelBarTex: THREE.Texture
  ): {
    bladeLeft: THREE.Mesh;
    bladeRight: THREE.Mesh;
    bladeFront: THREE.Mesh;
    bladeBack: THREE.Mesh;
    beamConeMesh: THREE.Mesh;
    beamConeMat: THREE.MeshBasicMaterial;
    heelBarMesh: THREE.Mesh;
    heelBarMat: THREE.MeshBasicMaterial;
    lightFieldRay: THREE.Mesh;
  } {
    const housingMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      metalness: 0.45,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });

    // Cutaway collimator box: back wall + left/right side rails so front view sees blades & mirror
    const backWall = this.addPartMesh('collimator', new THREE.BoxGeometry(1.06, 0.72, 0.06), housingMat);
    backWall.position.set(FOCAL_X, -1.66, -0.44);
    const leftWall = this.addPartMesh('collimator', new THREE.BoxGeometry(0.06, 0.72, 0.88), housingMat);
    leftWall.position.set(FOCAL_X - 0.51, -1.66, 0);
    const rightWall = this.addPartMesh('collimator', new THREE.BoxGeometry(0.06, 0.72, 0.88), housingMat);
    rightWall.position.set(FOCAL_X + 0.51, -1.66, 0);

    // 45° silvered light-field mirror inside collimator
    const mirrorMat = new THREE.MeshStandardMaterial({
      color: '#e2e8f0',
      metalness: 0.96,
      roughness: 0.08,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
    });
    const mirror = this.addPartMesh('collimator', new THREE.BoxGeometry(0.56, 0.025, 0.46), mirrorMat);
    mirror.position.set(FOCAL_X, -1.56, 0);
    mirror.rotation.z = -Math.PI / 4;

    // Pilot lamp mounted on the left collimator wall shining warm light onto mirror
    const lampMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#facc15',
      emissiveIntensity: 1.4,
    });
    const lamp = this.addPartMesh('collimator', new THREE.SphereGeometry(0.055, 14, 12), lampMat);
    lamp.position.set(FOCAL_X - 0.44, -1.56, 0);

    const lightRayMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: '#fef08a',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    const lightFieldRay = new THREE.Mesh(
      this.trackGeometry(new THREE.CylinderGeometry(0.05, 0.14, 0.42, 12, 1, true)),
      lightRayMat
    );
    lightFieldRay.rotation.z = Math.PI / 2;
    lightFieldRay.position.set(FOCAL_X - 0.22, -1.56, 0);
    this.partGroups.get('collimator')!.add(lightFieldRay);

    // Lead shutter blades (2 pairs: left/right for W, front/back cutaway for H)
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#64748b',
      metalness: 0.72,
      roughness: 0.35,
    });
    const bladeLeft = this.addPartMesh('collimator', new THREE.BoxGeometry(0.46, 0.075, 0.72), bladeMat);
    bladeLeft.position.set(FOCAL_X - 0.35, -1.94, 0);

    const bladeRight = this.addPartMesh('collimator', new THREE.BoxGeometry(0.46, 0.075, 0.72), bladeMat);
    bladeRight.position.set(FOCAL_X + 0.35, -1.94, 0);

    const bladeBack = this.addPartMesh('collimator', new THREE.BoxGeometry(0.86, 0.065, 0.28), bladeMat);
    bladeBack.position.set(FOCAL_X, -1.84, -0.26);

    const bladeFront = this.addPartMesh('collimator', new THREE.BoxGeometry(0.86, 0.065, 0.18), bladeMat);
    bladeFront.position.set(FOCAL_X, -1.84, 0.30);

    // Exiting X-ray cone tinted with Anode Heel-Effect gradient
    const coneMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: heelConeTex,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const coneGeo = this.trackGeometry(new THREE.PlaneGeometry(1.0, 1.32));
    const beamConeMesh = new THREE.Mesh(coneGeo, coneMat);
    beamConeMesh.position.set(FOCAL_X, -2.66, 0);
    this.scene.add(beamConeMesh);

    // Heel-effect visual intensity bar beneath the cone
    const heelBarMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        map: heelBarTex,
        transparent: true,
        opacity: 0.92,
      })
    );
    const heelBarMesh = new THREE.Mesh(this.trackGeometry(new THREE.PlaneGeometry(1.5, 0.19)), heelBarMat);
    heelBarMesh.position.set(FOCAL_X, -3.18, 0.18);
    this.scene.add(heelBarMesh);

    return {
      bladeLeft,
      bladeRight,
      bladeFront,
      bladeBack,
      beamConeMesh,
      beamConeMat: coneMat,
      heelBarMesh,
      heelBarMat,
      lightFieldRay,
    };
  }

  private applyParamVisuals(): void {
    const p = this.params;
    const isSmall = p.focalSpot === 'small';

    // Line-focus filaments & focal spot patch
    this.filamentSmallMat.emissiveIntensity = isSmall ? 2.8 : 0.45;
    this.filamentLargeMat.emissiveIntensity = isSmall ? 0.45 : 2.8;
    this.focalSpotPatch.scale.set(1, isSmall ? 0.65 : 1.35, isSmall ? 0.62 : 1.25);
    this.focalGuideSmall.visible = isSmall;
    this.focalGuideLarge.visible = !isSmall;

    // Aluminum filtration thickness scales clearly with addedFilterMm (1..6 mm)
    const filterThickness = 0.03 + ((p.addedFilterMm - 1) / 5) * 0.13;
    this.alFilterPlate.scale.y = filterThickness / 0.06;
    this.alFilterPlate.position.y = -1.17 - filterThickness * 0.5;

    // Collimator blade opening synced to collimationWCm / collimationHCm (5..43 cm)
    const wNorm = (p.collimationWCm - 5) / 38;
    const hNorm = (p.collimationHCm - 5) / 38;
    const halfGapX = 0.055 + wNorm * 0.34;
    const halfGapZ = 0.055 + hNorm * 0.25;

    this.bladeLeft.position.x = FOCAL_X - halfGapX - 0.23;
    this.bladeRight.position.x = FOCAL_X + halfGapX + 0.23;
    this.bladeBack.position.z = -halfGapZ - 0.14;
    this.bladeFront.position.z = halfGapZ + 0.09;

    // Update exiting heel-effect X-ray cone trapezoid geometry dynamically
    const topHalfW = Math.max(0.05, halfGapX * 0.88);
    const botHalfW = Math.max(0.14, halfGapX * 2.15);
    const coneHeight = 1.26;
    const pos = this.beamConeMesh.geometry.attributes.position as THREE.BufferAttribute;
    // PlaneGeometry vertex order: TL(0), TR(1), BL(2), BR(3)
    pos.setXYZ(0, -topHalfW, coneHeight * 0.5, 0);
    pos.setXYZ(1, topHalfW, coneHeight * 0.5, 0);
    pos.setXYZ(2, -botHalfW, -coneHeight * 0.5, 0);
    pos.setXYZ(3, botHalfW, -coneHeight * 0.5, 0);
    pos.needsUpdate = true;
    this.beamConeMesh.geometry.computeBoundingSphere();

    this.heelBarMesh.scale.x = Math.max(0.45, (botHalfW * 2) / 1.5);
  }

  private applyPartHighlight(): void {
    // Restore all materials first
    for (const [mat, snap] of this.emissiveSnapshots.entries()) {
      mat.emissive.copy(snap.color);
      mat.emissiveIntensity = snap.intensity;
    }

    if (!this.selectedPart) {
      this.haloMesh.visible = false;
      return;
    }

    const group = this.partGroups.get(this.selectedPart);
    if (!group) {
      this.haloMesh.visible = false;
      return;
    }

    const box = new THREE.Box3();
    group.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
        const snap = this.emissiveSnapshots.get(child.material);
        if (snap) {
          child.material.emissive.copy(snap.color).lerp(new THREE.Color('#22d3ee'), 0.48);
          child.material.emissiveIntensity = Math.max(snap.intensity, 0.42);
        }
      }
      if (child instanceof THREE.Mesh || child instanceof THREE.InstancedMesh) {
        box.expandByObject(child);
      }
    });

    if (!box.isEmpty()) {
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      const radius = Math.max(0.24, Math.min(2.6, size.length() * 0.54));
      this.haloMesh.position.copy(center);
      this.haloMesh.scale.setScalar(radius * 2);
      this.haloMesh.visible = true;
    }
  }

  private readonly handleUserOrbitStart = (): void => {
    this.cameraLerpActive = false;
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.pointerDownPos) return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    this.pointerDownPos = null;
    if (Math.hypot(dx, dy) > 6) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickableMeshes, false);
    for (const hit of hits) {
      const partId = hit.object.userData.tubePartId as TubePartId | undefined;
      if (partId) {
        this.focusPart(partId);
        this.callbacks.onSelectPart(partId);
        return;
      }
    }
  };

  public syncParams(params: MachineParams): void {
    this.params = { ...params };
    this.applyParamVisuals();
  }

  public focusPart(part: TubePartId | null): void {
    this.selectedPart = part;
    const pose = part ? PART_CAMERA_POSES[part] : DEFAULT_CAMERA_POSE;
    this.desiredCamPos.copy(pose.position);
    this.desiredTarget.copy(pose.target);
    this.cameraLerpActive = true;
    this.applyPartHighlight();
  }

  public triggerTestFire(): void {
    this.testFireTimeLeft = 1.1;
  }

  public resize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
  }

  private updateAnimations(dt: number): void {
    this.elapsedSec += dt;
    if (this.testFireTimeLeft > 0) {
      this.testFireTimeLeft = Math.max(0, this.testFireTimeLeft - dt);
    }
    const pulse = this.testFireTimeLeft > 0 ? Math.sin((this.testFireTimeLeft / 1.1) * Math.PI) : 0;

    const p = this.params;
    const kvpNorm = Math.max(0, Math.min(1, (p.kvp - 40) / 110));
    const masNorm = Math.max(0, Math.min(1, Math.log10(p.mas + 0.5) / Math.log10(400.5)));
    const isSmall = p.focalSpot === 'small';

    // Rotating tungsten anode speed & thermal glow
    const spinSpeed = 3.2 + kvpNorm * 4.5 + pulse * 14.0;
    this.anodeRotorGroup.rotation.x += spinSpeed * dt;

    const heatLevel = Math.min(1, kvpNorm * 0.45 + masNorm * 0.55 + pulse * 0.85);
    this.anodeDiskMat.emissiveIntensity = 0.04 + heatLevel * 0.24;
    this.focalTrackRingMat.emissiveIntensity = 0.16 + heatLevel * 0.95;
    this.focalSpotMat.emissiveIntensity = 1.5 + masNorm * 1.4 + pulse * 2.8;

    // Animated electron beam scaled by kVp (velocity) and mAs (density/opacity)
    const startX = CATHODE_X + 0.08;
    const endX = FOCAL_X - 0.02;
    const beamSpeed = 0.55 + kvpNorm * 1.45 + pulse * 1.6;
    const activeCount = Math.max(12, Math.round((0.28 + masNorm * 0.72) * ELECTRON_COUNT));
    const spreadScale = isSmall ? 0.55 : 1.15;

    this.electronMat.opacity = Math.min(1, 0.45 + masNorm * 0.45 + pulse * 0.35);
    this.electronMat.color.setHSL(0.55 - kvpNorm * 0.07, 0.9, 0.68 + pulse * 0.22);
    this.beamEnvelopeMat.opacity = 0.08 + masNorm * 0.12 + pulse * 0.26;

    for (let i = 0; i < ELECTRON_COUNT; i++) {
      const seed = this.electronSeeds[i];
      if (i >= activeCount) {
        this.dummy.scale.setScalar(0.0001);
        this.dummy.position.set(0, -100, 0);
        this.dummy.updateMatrix();
        this.electronMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      seed.progress = (seed.progress + beamSpeed * seed.speedJitter * dt) % 1;
      const t = seed.progress;
      // Accelerating parabolic motion across vacuum gap
      const easedT = 0.35 * t + 0.65 * t * t;
      const x = startX + (endX - startX) * easedT;
      const focusFactor = 1 - easedT * 0.48;
      const y = FOCAL_Y + seed.offsetY * spreadScale * focusFactor + seed.curveFactor * Math.sin(t * Math.PI);
      const z = seed.offsetZ * spreadScale * focusFactor;
      const stretch = 0.7 + kvpNorm * 0.9 + t * 0.5;
      this.dummy.position.set(x, y, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(stretch, 1, 1);
      this.dummy.updateMatrix();
      this.electronMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.electronMesh.instanceMatrix.needsUpdate = true;

    // Exiting heel-effect cone intensity synced to kVp, mAs, filtration & test fire
    const filterFactor = Math.max(0.55, 1.0 - (p.addedFilterMm - 1) * 0.06);
    this.beamConeMat.opacity = Math.min(0.95, (0.28 + masNorm * 0.38 + kvpNorm * 0.14) * filterFactor + pulse * 0.42);
    this.heelBarMat.opacity = 0.72 + pulse * 0.25;
    this.pulseLight.intensity = 0.65 + masNorm * 0.7 + pulse * 4.5;
    (this.lightFieldRay.material as THREE.MeshBasicMaterial).opacity = 0.14 + Math.sin(this.elapsedSec * 3) * 0.03;

    // Selection halo gentle pulse
    if (this.haloMesh.visible) {
      this.haloMat.opacity = 0.14 + 0.09 * Math.sin(this.elapsedSec * 4.2);
    }

    // Smooth camera focus transition
    if (this.cameraLerpActive) {
      const alpha = Math.min(1, dt * 5.2);
      this.camera.position.lerp(this.desiredCamPos, alpha);
      this.controls.target.lerp(this.desiredTarget, alpha);
      if (
        this.camera.position.distanceTo(this.desiredCamPos) < 0.015 &&
        this.controls.target.distanceTo(this.desiredTarget) < 0.015
      ) {
        this.cameraLerpActive = false;
      }
    }

    this.controls.update();
  }

  private readonly loop = (timestamp: number): void => {
    if (this.disposed) return;
    this.rafId = window.requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;
    this.updateAnimations(dt);
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.resizeObserver?.disconnect();
    this.controls.removeEventListener('start', this.handleUserOrbitStart);
    this.controls.dispose();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);

    const uniqueGeos = new Set(this.disposableGeometries);
    for (const geo of uniqueGeos) geo.dispose();
    const uniqueMats = new Set(this.disposableMaterials);
    for (const mat of uniqueMats) mat.dispose();
    const uniqueTexs = new Set(this.disposableTextures);
    for (const tex of uniqueTexs) tex.dispose();

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
