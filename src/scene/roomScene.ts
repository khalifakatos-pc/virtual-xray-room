import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraPreset, DragMode, MachineParams, Vec3 } from '../types/lab';
import { getPhantomPrimitives, type PhantomPrimitive } from '../physics/phantoms';
import {
  ROOM_DIMS,
  clampValue,
  computeLightFieldQuad,
  computeTubeWorldPose,
  getStationFrame,
  projectDragToTubeOffset,
  type TubeWorldPose,
} from './controls';
import {
  createConsoleMonitorTexture,
  createDetectorPlateTexture,
  createFloorTileTexture,
  createRadiationSignTexture,
  createRulerTexture,
  createTubeReadoutBadge,
  createWallPanelTexture,
  type TubeReadoutHandle,
} from './textures';

export interface RoomSceneCallbacks {
  onDragTubeParams: (patch: Partial<MachineParams>) => void;
}

const DEFAULT_PARAMS: MachineParams = {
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

interface ActiveDragState {
  mode: 'xy' | 'sid';
  plane: THREE.Plane;
  anchorWorldPoint: Vec3;
  anchorOffsetXCm: number;
  anchorOffsetYCm: number;
  anchorSidCm: number;
  pointerId: number;
}

interface MannequinRefs {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  torsoMesh: THREE.Mesh;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftShinPivot: THREE.Group;
  rightShinPivot: THREE.Group;
  skinMaterials: THREE.MeshStandardMaterial[];
  gownMaterials: THREE.MeshStandardMaterial[];
}

function v3ToThree(v: Vec3, target = new THREE.Vector3()): THREE.Vector3 {
  return target.set(v[0], v[1], v[2]);
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material;
      if (Array.isArray(mat)) {
        for (const m of mat) m.dispose();
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

function buildMannequin(): MannequinRefs {
  const skinMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.58,
    metalness: 0.04,
  });
  const gownMat = new THREE.MeshStandardMaterial({
    color: '#3b82f6',
    roughness: 0.72,
    metalness: 0.02,
  });
  const jointMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    roughness: 0.45,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    roughness: 0.5,
  });

  const root = new THREE.Group();
  root.name = 'patientMannequin';

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Pelvis base at local y=0.88 when standing
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.08, 8, 16), gownMat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.position.set(0, 0.89, 0);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  bodyGroup.add(pelvis);

  // Torso (slightly wider laterally, flatter AP)
  const torsoGeo = new THREE.CylinderGeometry(0.165, 0.132, 0.44, 20);
  torsoGeo.scale(1.12, 1, 0.68);
  const torsoMesh = new THREE.Mesh(torsoGeo, gownMat);
  torsoMesh.position.set(0, 1.15, 0);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = true;
  bodyGroup.add(torsoMesh);

  // Shoulder bar rounding
  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.28, 8, 16), gownMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.set(0, 1.35, 0);
  shoulders.castShadow = true;
  bodyGroup.add(shoulders);

  // Front marker (subtle sternum ribbon / collar V facing +Z local)
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.015), jointMat);
  collar.position.set(0, 1.33, 0.112);
  bodyGroup.add(collar);

  // Neck + Head group (local +Z is patient front / face!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.42, 0);
  bodyGroup.add(headGroup);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.1, 14), skinMat);
  neck.position.set(0, 0.04, 0);
  neck.castShadow = true;
  headGroup.add(neck);

  const headGeo = new THREE.SphereGeometry(0.105, 24, 18);
  headGeo.scale(0.86, 1.08, 0.98);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.set(0, 0.175, 0.008);
  head.castShadow = true;
  headGroup.add(head);

  // Subtle nose & brow bar so facing direction reads unambiguously at a glance
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.045, 8), skinMat);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0.165, 0.112);
  headGroup.add(nose);

  const brow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.012, 0.018), accentMat);
  brow.position.set(0, 0.195, 0.098);
  headGroup.add(brow);

  // Helper to construct articulated arm
  const makeArm = (side: -1 | 1): { pivot: THREE.Group; forearm: THREE.Group } => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.215, 1.34, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 6, 12), gownMat);
    upper.position.set(0, -0.14, 0);
    upper.castShadow = true;
    pivot.add(upper);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.28, 0);
    pivot.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 10), jointMat);
    forearm.add(elbow);

    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.033, 0.2, 6, 12), skinMat);
    lower.position.set(0, -0.13, 0);
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.115, 0.022), skinMat);
    hand.position.set(0, -0.28, 0.005);
    hand.castShadow = true;
    forearm.add(hand);

    bodyGroup.add(pivot);
    return { pivot, forearm };
  };

  // Helper to construct articulated leg
  const makeLeg = (side: -1 | 1): { pivot: THREE.Group; shin: THREE.Group } => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.095, 0.85, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.3, 8, 12), skinMat);
    thigh.position.set(0, -0.2, 0);
    thigh.castShadow = true;
    pivot.add(thigh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.41, 0);
    pivot.add(shin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 12), jointMat);
    shin.add(knee);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.29, 8, 12), skinMat);
    calf.position.set(0, -0.2, 0);
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.055, 0.18), accentMat);
    foot.position.set(0, -0.41, 0.055);
    foot.castShadow = true;
    shin.add(foot);

    bodyGroup.add(pivot);
    return { pivot, shin };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    bodyGroup,
    headGroup,
    torsoMesh,
    leftArmPivot: leftArm.pivot,
    rightArmPivot: rightArm.pivot,
    leftForearmPivot: leftArm.forearm,
    rightForearmPivot: rightArm.forearm,
    leftLegPivot: leftLeg.pivot,
    rightLegPivot: rightLeg.pivot,
    leftShinPivot: leftLeg.shin,
    rightShinPivot: rightLeg.shin,
    skinMaterials: [skinMat, jointMat, accentMat],
    gownMaterials: [gownMat],
  };
}

function makeGhostMaterial(prim: PhantomPrimitive): THREE.MeshStandardMaterial {
  if (prim.tag === 'implant') {
    return new THREE.MeshStandardMaterial({
      color: '#facc15',
      emissive: '#a16207',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.85,
      transparent: true,
      opacity: 0.92,
    });
  }
  if (prim.tag === 'apron' || prim.material === 'lead') {
    return new THREE.MeshStandardMaterial({
      color: '#f97316',
      emissive: '#7c2d12',
      emissiveIntensity: 0.25,
      roughness: 0.5,
      transparent: true,
      opacity: 0.72,
    });
  }
  if (prim.tag === 'lung' || prim.material === 'lung') {
    return new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0369a1',
      emissiveIntensity: 0.35,
      roughness: 0.4,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
  }
  if (prim.tag === 'airway' || prim.material === 'air') {
    return new THREE.MeshStandardMaterial({
      color: '#818cf8',
      emissive: '#3730a3',
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
  }
  if (prim.tag === 'bone' || prim.material === 'bone' || prim.material === 'aluminum' || prim.material === 'titanium') {
    return new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#d6c38d',
      emissiveIntensity: 0.22,
      roughness: 0.45,
      transparent: true,
      opacity: 0.76,
    });
  }
  return new THREE.MeshStandardMaterial({
    color: '#93c5fd',
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
}

function buildGhostGeometry(prim: PhantomPrimitive): THREE.BufferGeometry {
  // Convert cm -> meters
  const hx = Math.max(0.002, prim.halfExtents[0] * 0.01);
  const hy = Math.max(0.002, prim.halfExtents[1] * 0.01);
  const hz = Math.max(0.002, prim.halfExtents[2] * 0.01);

  if (prim.shape === 'box') {
    return new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
  }
  if (prim.shape === 'capsule') {
    const r = Math.max(0.002, Math.min(hx, hz));
    const straight = Math.max(0.001, (hy - r) * 2);
    const geo = new THREE.CapsuleGeometry(r, straight, 5, 10);
    if (Math.abs(hx - hz) > 0.002) {
      geo.scale(hx / r, 1, hz / r);
    }
    return geo;
  }
  const geo = new THREE.SphereGeometry(1, 14, 12);
  geo.scale(hx, hy, hz);
  return geo;
}

export class RoomSceneController {
  private container: HTMLElement;
  private callbacks: RoomSceneCallbacks;
  private params: MachineParams = { ...DEFAULT_PARAMS };
  private dragMode: DragMode = 'orbit';

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId = 0;
  private disposed = false;

  // Dynamic rig references
  private craneBridge!: THREE.Group;
  private craneCarriage!: THREE.Group;
  private columnOuter!: THREE.Mesh;
  private columnInner!: THREE.Mesh;
  private tubePivot!: THREE.Group;
  private tubeReadout: TubeReadoutHandle | null = null;
  private collimLeftBlade!: THREE.Mesh;
  private collimRightBlade!: THREE.Mesh;
  private collimTopBlade!: THREE.Mesh;
  private collimBottomBlade!: THREE.Mesh;

  // Direct dragging handles (shown when dragMode === 'tube')
  private handlesGroup!: THREE.Group;
  private xyHandle!: THREE.Mesh;
  private sidHandle!: THREE.Mesh;
  private xyHandleMat!: THREE.MeshStandardMaterial;
  private sidHandleMat!: THREE.MeshStandardMaterial;

  // Light field & exposure beam cone
  private lightFieldMesh!: THREE.Mesh;
  private lightFieldGeom!: THREE.BufferGeometry;
  private lightFieldMat!: THREE.MeshBasicMaterial;
  private lightFieldBorder!: THREE.LineLoop;
  private lightFieldCross!: THREE.LineSegments;
  private beamConeMesh!: THREE.Mesh;
  private beamConeGeom!: THREE.BufferGeometry;
  private beamConeMat!: THREE.MeshBasicMaterial;

  // Warning beacon above door
  private warningBeaconMat!: THREE.MeshStandardMaterial;
  private pulseStartTime = -1;
  private pulseDurationMs = 900;

  // Patient, stool, step-wedge & anatomy ghost
  private mannequin!: MannequinRefs;
  private stoolGroup!: THREE.Group;
  private stepWedgeGroup!: THREE.Group;
  private ghostGroup!: THREE.Group;
  private lastGhostKey = '';

  // Camera preset lerp state
  private cameraLerp: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLook: THREE.Vector3;
    startTime: number;
    durationMs: number;
  } = {
    active: false,
    targetPos: new THREE.Vector3(),
    targetLook: new THREE.Vector3(),
    startTime: 0,
    durationMs: 650,
  };

  // Dragging interaction
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private activeDrag: ActiveDragState | null = null;
  private currentPose: TubeWorldPose;

  // Bound event listeners
  private onPointerDownBound = (e: PointerEvent): void => this.handlePointerDown(e);
  private onPointerMoveBound = (e: PointerEvent): void => this.handlePointerMove(e);
  private onPointerUpBound = (e: PointerEvent): void => this.handlePointerUp(e);
  private onWindowResizeBound = (): void => this.resize();
  private onControlsStartBound = (): void => {
    this.cameraLerp.active = false;
  };

  // Textures to dispose cleanly
  private ownedTextures: THREE.Texture[] = [];

  constructor(container: HTMLElement, callbacks: RoomSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentPose = computeTubeWorldPose(this.params);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#c8d5e3');
    this.scene.fog = new THREE.Fog('#c8d5e3', 9.5, 19);

    const width = Math.max(1, container.clientWidth || 640);
    const height = Math.max(1, container.clientHeight || 420);
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.08, 40);
    this.camera.position.set(-2.75, 2.28, 3.05);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      this.renderer = null;
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    this.container.appendChild(canvas);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.target.set(0.1, 1.15, -0.35);
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 6.2;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.minPolarAngle = 0.15;
    this.controls.addEventListener('start', this.onControlsStartBound);
    this.controls.update();

    this.buildLighting();
    this.buildRoomShell();
    this.buildOperatorBooth();
    this.buildStations();
    this.buildCraneAndTube();
    this.buildLightFieldAndBeam();
    this.buildPatientAndProps();

    this.syncParams(this.params);
    this.setDragMode('orbit');

    canvas.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
    window.addEventListener('resize', this.onWindowResizeBound);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this.startLoop();
  }

  private buildLighting(): void {
    // Bright balanced studio-hospital lighting for clear silhouettes on projectors
    const hemi = new THREE.HemisphereLight('#f8fbff', '#8ea0b5', 1.25);
    hemi.position.set(0, ROOM_DIMS.height, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fffdf9', 1.45);
    key.position.set(-2.4, 3.3, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 11;
    key.shadow.camera.left = -3.8;
    key.shadow.camera.right = 3.8;
    key.shadow.camera.top = 3.6;
    key.shadow.camera.bottom = -3.6;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const fill = new THREE.DirectionalLight('#dbeafe', 0.65);
    fill.position.set(2.8, 2.4, -1.8);
    this.scene.add(fill);

    const rim = new THREE.PointLight('#e0f2fe', 2.6, 8, 1.5);
    rim.position.set(0, 2.85, -1.2);
    this.scene.add(rim);
  }

  private buildRoomShell(): void {
    const { width, height, depth } = ROOM_DIMS;
    const floorTex = createFloorTileTexture();
    const wallTex = createWallPanelTexture();
    const signTex = createRadiationSignTexture();
    this.ownedTextures.push(floorTex.map, floorTex.roughnessMap, wallTex, signTex);

    // Floor
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex.map,
      roughnessMap: floorTex.roughnessMap,
      roughness: 0.42,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Ceiling
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.85,
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = height;
    this.scene.add(ceiling);

    // Recessed LED ceiling panels
    const panelMat = new THREE.MeshStandardMaterial({
      color: '#f8fafc',
      emissive: '#f8fbff',
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    const panelPositions: Array<[number, number]> = [
      [-1.55, -1.0],
      [1.25, -1.0],
      [-1.55, 1.2],
      [1.25, 1.2],
    ];
    for (const [px, pz] of panelPositions) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.03, 0.56), panelMat);
      panel.position.set(px, height - 0.015, pz);
      this.scene.add(panel);
    }

    // Walls (Back -Z, Left -X, Right +X, keep +Z open for wide camera sightlines)
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.78,
      metalness: 0.02,
    });

    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(width, height), wallMat);
    backWall.position.set(0, height / 2, -depth / 2);
    backWall.receiveShadow = true;
    this.scene.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, height), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-width / 2, height / 2, 0);
    leftWall.receiveShadow = true;
    this.scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(depth, height), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(width / 2, height / 2, 0);
    rightWall.receiveShadow = true;
    this.scene.add(rightWall);

    // Baseboard trim
    const trimMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.55 });
    const backTrim = new THREE.Mesh(new THREE.BoxGeometry(width, 0.11, 0.03), trimMat);
    backTrim.position.set(0, 0.055, -depth / 2 + 0.015);
    this.scene.add(backTrim);
    const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, depth), trimMat);
    leftTrim.position.set(-width / 2 + 0.015, 0.055, 0);
    this.scene.add(leftTrim);
    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, depth), trimMat);
    rightTrim.position.set(width / 2 - 0.015, 0.055, 0);
    this.scene.add(rightTrim);

    // Lead-lined patient entrance door on the left wall (-X)
    const doorGroup = new THREE.Group();
    doorGroup.position.set(-width / 2 + 0.025, 0, -1.25);
    doorGroup.rotation.y = Math.PI / 2;

    const frameMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.45, metalness: 0.4 });
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.28, 0.08), frameMat);
    doorFrame.position.set(0, 1.14, 0);
    doorGroup.add(doorFrame);

    const doorLeafMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.52, metalness: 0.18 });
    const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.04, 2.18, 0.06), doorLeafMat);
    doorLeaf.position.set(0, 1.09, 0.025);
    doorGroup.add(doorLeaf);

    // Brushed steel kickplate & handle
    const steelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.25, metalness: 0.8 });
    const kick = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.28, 0.012), steelMat);
    kick.position.set(0, 0.16, 0.06);
    doorGroup.add(kick);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.06), steelMat);
    handle.position.set(0.36, 1.06, 0.07);
    doorGroup.add(handle);

    // Radiation trefoil caution sign
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.37),
      new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 })
    );
    signMesh.position.set(0, 1.56, 0.062);
    doorGroup.add(signMesh);

    // "X-RAY IN USE" illuminated warning beacon above the door
    const beaconHousing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.13, 0.1), frameMat);
    beaconHousing.position.set(0, 2.42, 0.04);
    doorGroup.add(beaconHousing);

    this.warningBeaconMat = new THREE.MeshStandardMaterial({
      color: '#451a03',
      emissive: '#f59e0b',
      emissiveIntensity: 0.18,
      roughness: 0.3,
    });
    const beaconLens = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.07, 0.02), this.warningBeaconMat);
    beaconLens.position.set(0, 2.42, 0.095);
    doorGroup.add(beaconLens);

    this.scene.add(doorGroup);

    // Subtle wall-mounted exam protocol lightbox / clinical poster on back wall
    const boardFrame = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.56, 0.03), frameMat);
    boardFrame.position.set(-1.65, 1.72, -depth / 2 + 0.02);
    this.scene.add(boardFrame);
    const boardScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.74, 0.48),
      new THREE.MeshStandardMaterial({
        color: '#e0f2fe',
        emissive: '#bae6fd',
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })
    );
    boardScreen.position.set(-1.65, 1.72, -depth / 2 + 0.038);
    this.scene.add(boardScreen);

    // Hanging lead apron rack on left-back wall
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.05, 0.09), steelMat);
    rack.position.set(1.68, 1.56, -depth / 2 + 0.05);
    this.scene.add(rack);
    const apronMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.65 });
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.88, 0.04), apronMat);
    apron.position.set(1.68, 1.1, -depth / 2 + 0.06);
    apron.castShadow = true;
    this.scene.add(apron);
  }

  private buildOperatorBooth(): void {
    const boothGroup = new THREE.Group();
    boothGroup.name = 'operatorBooth';
    boothGroup.position.set(2.22, 0, 1.45);

    const lowerWallMat = new THREE.MeshStandardMaterial({ color: '#d5dde7', roughness: 0.72 });
    const frameMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.45 });
    const leadGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#bae6fd',
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.2,
    });

    // Shielded lead partition facing the room (-X side of booth)
    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.08, 2.35), lowerWallMat);
    lowerWall.position.set(0, 0.54, 0);
    lowerWall.castShadow = true;
    lowerWall.receiveShadow = true;
    boothGroup.add(lowerWall);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 2.38), frameMat);
    topCap.position.set(0, 1.09, 0);
    boothGroup.add(topCap);

    // Posts framing the lead-glass observation window
    const postNorth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.38, 0.09), frameMat);
    postNorth.position.set(0, 1.78, -1.14);
    boothGroup.add(postNorth);
    const postSouth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.38, 0.09), frameMat);
    postSouth.position.set(0, 1.78, 1.14);
    boothGroup.add(postSouth);
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 2.38), frameMat);
    header.position.set(0, 2.46, 0);
    boothGroup.add(header);

    // Lead-glass window pane
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.025, 1.3, 2.2), leadGlassMat);
    glass.position.set(0, 1.76, 0);
    boothGroup.add(glass);

    // Operator console desk behind the barrier
    const deskTop = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.05, 1.85),
      new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.45 })
    );
    deskTop.position.set(0.46, 0.78, 0);
    deskTop.castShadow = true;
    deskTop.receiveShadow = true;
    boothGroup.add(deskTop);

    const legMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.5, metalness: 0.4 });
    const legN = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.76, 0.06), legMat);
    legN.position.set(0.46, 0.38, -0.82);
    boothGroup.add(legN);
    const legS = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.76, 0.06), legMat);
    legS.position.set(0.46, 0.38, 0.82);
    boothGroup.add(legS);

    // Dual glowing console monitors facing operator (+X) and angled slightly
    const controlTex = createConsoleMonitorTexture('control');
    const imageTex = createConsoleMonitorTexture('image');
    this.ownedTextures.push(controlTex, imageTex);

    const addMonitor = (zPos: number, rotY: number, tex: THREE.CanvasTexture): void => {
      const mGroup = new THREE.Group();
      mGroup.position.set(0.32, 1.07, zPos);
      mGroup.rotation.y = rotY;
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.035, 0.34, 0.52),
        new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.3 })
      );
      mGroup.add(bezel);
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.48, 0.3),
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: '#ffffff',
          emissiveIntensity: 0.55,
          roughness: 0.25,
        })
      );
      screen.rotation.y = Math.PI / 2;
      screen.position.x = 0.02;
      mGroup.add(screen);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.12), frameMat);
      stand.position.set(-0.01, -0.22, 0);
      mGroup.add(stand);
      boothGroup.add(mGroup);
    };

    addMonitor(-0.34, -0.14, controlTex);
    addMonitor(0.34, 0.14, imageTex);

    // Handheld exposure button cord placeholder on desk
    const switchBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.05, 0.18),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45 })
    );
    switchBox.position.set(0.58, 0.83, 0.56);
    boothGroup.add(switchBox);
    const greenBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.024, 0.02, 16),
      new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#16a34a', emissiveIntensity: 0.6 })
    );
    greenBtn.position.set(0.58, 0.86, 0.56);
    boothGroup.add(greenBtn);

    this.scene.add(boothGroup);
  }

  private buildStations(): void {
    const detectorTex = createDetectorPlateTexture();
    this.ownedTextures.push(detectorTex);

    const chassisWhite = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.38,
      metalness: 0.12,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.42,
      metalness: 0.55,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.22,
      metalness: 0.86,
    });
    const detectorMat = new THREE.MeshStandardMaterial({
      map: detectorTex,
      roughness: 0.35,
      metalness: 0.15,
    });

    // === Floating Radiolucent Examination Table ===
    const tableFrame = getStationFrame('table');
    const tableGroup = new THREE.Group();
    tableGroup.name = 'examinationTable';
    tableGroup.position.set(tableFrame.detectorCenter[0], 0, tableFrame.detectorCenter[2]);

    const pedestalBase = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.08, 0.66), darkMetal);
    pedestalBase.position.set(0, 0.04, 0);
    pedestalBase.castShadow = true;
    pedestalBase.receiveShadow = true;
    tableGroup.add(pedestalBase);

    const pedestalBody = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.54, 0.48), chassisWhite);
    pedestalBody.position.set(0, 0.35, 0);
    pedestalBody.castShadow = true;
    pedestalBody.receiveShadow = true;
    tableGroup.add(pedestalBody);

    const bellows = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.4), darkMetal);
    bellows.position.set(0, 0.62, 0);
    tableGroup.add(bellows);

    // Radiolucent tabletop (top surface at Y = 0.78 m)
    const tableTopMat = new THREE.MeshStandardMaterial({
      color: '#e6edf5',
      roughness: 0.42,
      metalness: 0.06,
    });
    const tableTop = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_DIMS.tableWidthX, 0.056, ROOM_DIMS.tableDepthZ),
      tableTopMat
    );
    tableTop.position.set(0, ROOM_DIMS.tableTopY - 0.028, 0);
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);

    // Tabletop dark framing edge & Bucky active area marking
    const tableEdge = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_DIMS.tableWidthX + 0.02, 0.022, ROOM_DIMS.tableDepthZ + 0.02),
      darkMetal
    );
    tableEdge.position.set(0, ROOM_DIMS.tableTopY - 0.048, 0);
    tableGroup.add(tableEdge);

    // Recessed Bucky tray crosshair visible cleanly under the table center
    const tableDetector = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.48), detectorMat);
    tableDetector.rotation.x = -Math.PI / 2;
    tableDetector.position.set(0, ROOM_DIMS.tableTopY + 0.002, 0);
    tableGroup.add(tableDetector);

    // Side accessory rails
    for (const sz of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(ROOM_DIMS.tableWidthX - 0.1, 0.025, 0.02), chromeMat);
      rail.position.set(0, ROOM_DIMS.tableTopY - 0.04, sz * (ROOM_DIMS.tableDepthZ / 2 + 0.02));
      tableGroup.add(rail);
    }

    // Bucky drawer pull knob on front side
    const buckyDrawer = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.04), darkMetal);
    buckyDrawer.position.set(0, 0.695, ROOM_DIMS.tableDepthZ / 2 - 0.05);
    tableGroup.add(buckyDrawer);
    const pullBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.04), chromeMat);
    pullBar.position.set(0, 0.695, ROOM_DIMS.tableDepthZ / 2 - 0.015);
    tableGroup.add(pullBar);

    // Cyan status accent strip along pedestal
    const accentMat = new THREE.MeshStandardMaterial({
      color: '#0ea5e9',
      emissive: '#0284c7',
      emissiveIntensity: 0.45,
    });
    const tableAccent = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.018, 0.01), accentMat);
    tableAccent.position.set(0, 0.56, 0.242);
    tableGroup.add(tableAccent);

    this.scene.add(tableGroup);

    // === Upright Chest Bucky Stand ===
    const buckyFrame = getStationFrame('bucky');
    const buckyGroup = new THREE.Group();
    buckyGroup.name = 'uprightBucky';
    buckyGroup.position.set(buckyFrame.detectorCenter[0], 0, 0);

    const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.54), darkMetal);
    floorPlate.position.set(0, 0.02, -2.35);
    floorPlate.receiveShadow = true;
    buckyGroup.add(floorPlate);

    const standColumn = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.38, 0.22), chassisWhite);
    standColumn.position.set(0, 1.19, -2.36);
    standColumn.castShadow = true;
    standColumn.receiveShadow = true;
    buckyGroup.add(standColumn);

    const columnTrack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.28, 0.025), chromeMat);
    columnTrack.position.set(0, 1.19, -2.24);
    buckyGroup.add(columnTrack);

    // Receptor housing whose front face sits exactly at buckyFrame.detectorCenter[2] (-2.10 m)
    const receptorBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.14), chassisWhite);
    receptorBody.position.set(0, buckyFrame.detectorCenter[1], buckyFrame.detectorCenter[2] - 0.072);
    receptorBody.castShadow = true;
    receptorBody.receiveShadow = true;
    buckyGroup.add(receptorBody);

    const receptorPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.48), detectorMat);
    receptorPlate.position.set(0, buckyFrame.detectorCenter[1], buckyFrame.detectorCenter[2] + 0.002);
    buckyGroup.add(receptorPlate);

    // Chin rest dip hint + side patient hand-grips
    const topHandle = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.36, 6, 12), chromeMat);
    topHandle.rotation.z = Math.PI / 2;
    topHandle.position.set(0, buckyFrame.detectorCenter[1] + 0.31, buckyFrame.detectorCenter[2] - 0.04);
    buckyGroup.add(topHandle);

    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.18), darkMetal);
      arm.position.set(sx * 0.31, buckyFrame.detectorCenter[1] + 0.18, buckyFrame.detectorCenter[2] - 0.03);
      buckyGroup.add(arm);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 12), chromeMat);
      grip.position.set(sx * 0.32, buckyFrame.detectorCenter[1] + 0.06, buckyFrame.detectorCenter[2] + 0.05);
      buckyGroup.add(grip);
    }

    this.scene.add(buckyGroup);
  }

  private buildCraneAndTube(): void {
    const rulerTex = createRulerTexture('cm');
    this.ownedTextures.push(rulerTex);

    const railMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.32, metalness: 0.72 });
    const bridgeMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.35, metalness: 0.35 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.4, metalness: 0.55 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.2, metalness: 0.88 });
    const whiteMedical = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.32, metalness: 0.1 });
    const rulerMat = new THREE.MeshStandardMaterial({ map: rulerTex, roughness: 0.55 });

    // Fixed ceiling longitudinal rails running along Z
    for (const rx of [-1.25, 1.25]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 4.9), railMat);
      rail.position.set(rx, ROOM_DIMS.railY, -0.05);
      this.scene.add(rail);
    }

    // Ruler decal strip beside the right rail
    const railRuler = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.07), rulerMat);
    railRuler.rotation.x = Math.PI / 2;
    railRuler.rotation.z = Math.PI / 2;
    railRuler.position.set(1.16, ROOM_DIMS.railY - 0.058, -0.05);
    this.scene.add(railRuler);

    // Bridge sliding along Z
    this.craneBridge = new THREE.Group();
    this.craneBridge.position.set(0, ROOM_DIMS.bridgeY, 0);
    const bridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(2.68, 0.11, 0.16), bridgeMat);
    bridgeBeam.castShadow = true;
    this.craneBridge.add(bridgeBeam);

    const bridgeRuler = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.065), rulerMat);
    bridgeRuler.position.set(0, 0, 0.082);
    this.craneBridge.add(bridgeRuler);

    // End truck brackets on bridge
    for (const bx of [-1.25, 1.25]) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.36), darkMetal);
      truck.position.set(bx, 0.06, 0);
      this.craneBridge.add(truck);
    }
    this.scene.add(this.craneBridge);

    // Carriage sliding along X on bridge (Y relative to craneBridge!)
    this.craneCarriage = new THREE.Group();
    this.craneCarriage.position.set(0, ROOM_DIMS.carriageY - ROOM_DIMS.bridgeY, 0);
    const carriageBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.34), darkMetal);
    this.craneCarriage.add(carriageBox);

    // Telescoping vertical column stages
    this.columnOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.5, 18), bridgeMat);
    this.columnOuter.castShadow = true;
    this.craneCarriage.add(this.columnOuter);

    this.columnInner = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.046, 0.5, 16), chromeMat);
    this.columnInner.castShadow = true;
    this.craneCarriage.add(this.columnInner);

    this.craneBridge.add(this.craneCarriage);

    // Tube head pivot oriented directly from TubeWorldPose orthonormal basis (axisU, axisV, axisBack)
    this.tubePivot = new THREE.Group();
    this.tubePivot.name = 'xrayTubeHead';

    // Horizontal X-ray tube drum (along local X axis)
    const housingDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.38, 24), whiteMedical);
    housingDrum.rotation.z = Math.PI / 2;
    housingDrum.position.set(0, 0, 0.02);
    housingDrum.castShadow = true;
    this.tubePivot.add(housingDrum);

    // End caps with cooling louver rings
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.112, 0.055, 20), darkMetal);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(sx * 0.215, 0, 0.02);
      this.tubePivot.add(cap);

      const cableBoot = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.11, 10), darkMetal);
      cableBoot.position.set(sx * 0.17, 0.13, 0.02);
      this.tubePivot.add(cableBoot);
    }

    // Twin yoke arms hugging the tube drum
    const yokeBar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.055, 0.09), darkMetal);
    yokeBar.position.set(0, 0.17, 0.02);
    this.tubePivot.add(yokeBar);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.19, 0.085), darkMetal);
      arm.position.set(sx * 0.245, 0.09, 0.02);
      this.tubePivot.add(arm);
    }

    // Collimator box sitting on the beam exit side (-Z local = beamDir!)
    const collimBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.15), whiteMedical);
    collimBody.position.set(0, 0, -0.155);
    collimBody.castShadow = true;
    this.tubePivot.add(collimBody);

    const collimTrim = new THREE.Mesh(new THREE.BoxGeometry(0.252, 0.252, 0.028), darkMetal);
    collimTrim.position.set(0, 0, -0.22);
    this.tubePivot.add(collimTrim);

    // Rotary collimator adjustment knobs
    const knobMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.35, metalness: 0.3 });
    const knobL = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.036, 16), knobMat);
    knobL.position.set(-0.07, -0.135, -0.155);
    this.tubePivot.add(knobL);
    const knobR = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.036, 16), knobMat);
    knobR.position.set(0.07, -0.135, -0.155);
    this.tubePivot.add(knobR);

    // Glowing collimator lamp aperture + moving lead blades
    const lampMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#facc15',
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const lampPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), lampMat);
    lampPlate.rotation.y = Math.PI;
    lampPlate.position.set(0, 0, -0.233);
    this.tubePivot.add(lampPlate);

    const bladeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4, metalness: 0.7 });
    this.collimLeftBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.19, 0.012), bladeMat);
    this.collimRightBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.19, 0.012), bladeMat);
    this.collimTopBlade = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.08, 0.012), bladeMat);
    this.collimBottomBlade = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.08, 0.012), bladeMat);
    this.collimLeftBlade.position.set(-0.08, 0, -0.236);
    this.collimRightBlade.position.set(0.08, 0, -0.236);
    this.collimTopBlade.position.set(0, 0.08, -0.238);
    this.collimBottomBlade.position.set(0, -0.08, -0.238);
    this.tubePivot.add(
      this.collimLeftBlade,
      this.collimRightBlade,
      this.collimTopBlade,
      this.collimBottomBlade
    );

    // Positioning handlebar frame around front of collimator
    const handleMat = new THREE.MeshStandardMaterial({ color: '#0ea5e9', roughness: 0.35, metalness: 0.4 });
    const handleBottom = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.26, 6, 12), handleMat);
    handleBottom.rotation.z = Math.PI / 2;
    handleBottom.position.set(0, -0.155, -0.21);
    this.tubePivot.add(handleBottom);

    // Live canvas digital SID/angle readout badge on the collimator faceplate (+Y and -Y accessible)
    this.tubeReadout = createTubeReadoutBadge();
    this.ownedTextures.push(this.tubeReadout.texture);
    const badgeMat = new THREE.MeshBasicMaterial({ map: this.tubeReadout.texture });
    const badgeFront = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), badgeMat);
    badgeFront.position.set(0, 0.01, 0.135);
    this.tubePivot.add(badgeFront);

    const badgeBottom = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.105), badgeMat);
    badgeBottom.rotation.x = Math.PI / 2;
    badgeBottom.position.set(0, -0.123, -0.155);
    this.tubePivot.add(badgeBottom);

    const badgeSide = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), badgeMat);
    badgeSide.rotation.y = Math.PI / 2;
    badgeSide.position.set(0.123, 0, -0.155);
    this.tubePivot.add(badgeSide);

    const badgeTop = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), badgeMat);
    badgeTop.rotation.x = -Math.PI / 2;
    badgeTop.position.set(0, 0.123, -0.155);
    this.tubePivot.add(badgeTop);

    // Direct 3D tube drag handles (visible clearly when dragMode === 'tube')
    this.handlesGroup = new THREE.Group();
    this.xyHandleMat = new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: '#06b6d4',
      emissiveIntensity: 0.9,
      roughness: 0.25,
      transparent: true,
      opacity: 0.88,
    });
    this.xyHandle = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.022, 12, 36), this.xyHandleMat);
    this.xyHandle.position.set(0, 0, -0.02);
    this.xyHandle.userData.dragHandle = 'xy';
    this.handlesGroup.add(this.xyHandle);

    // Small directional chevrons around X/Y ring
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.075, 10), this.xyHandleMat);
      arrow.position.set(Math.cos(angle) * 0.34, Math.sin(angle) * 0.34, -0.02);
      arrow.rotation.z = angle - Math.PI / 2;
      arrow.userData.dragHandle = 'xy';
      this.handlesGroup.add(arrow);
    }

    // Amber SID distance handle ring along the tube back axis
    this.sidHandleMat = new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#d97706',
      emissiveIntensity: 0.85,
      roughness: 0.25,
      transparent: true,
      opacity: 0.9,
    });
    this.sidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 12, 28), this.sidHandleMat);
    this.sidHandle.position.set(0, 0, 0.22);
    this.sidHandle.userData.dragHandle = 'sid';
    this.handlesGroup.add(this.sidHandle);

    const sidKnob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 14), this.sidHandleMat);
    sidKnob.position.set(0, 0, 0.25);
    sidKnob.userData.dragHandle = 'sid';
    this.handlesGroup.add(sidKnob);

    this.tubePivot.add(this.handlesGroup);
    this.scene.add(this.tubePivot);
  }

  private buildLightFieldAndBeam(): void {
    // Dynamic warm-yellow collimator light-field rectangle projected onto patient/detector
    this.lightFieldGeom = new THREE.BufferGeometry();
    this.lightFieldGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(12), 3)
    );
    this.lightFieldGeom.setIndex([0, 1, 2, 0, 2, 3]);
    this.lightFieldMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lightFieldMesh = new THREE.Mesh(this.lightFieldGeom, this.lightFieldMat);
    this.lightFieldMesh.renderOrder = 3;
    this.scene.add(this.lightFieldMesh);

    const borderGeom = new THREE.BufferGeometry();
    borderGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.lightFieldBorder = new THREE.LineLoop(
      borderGeom,
      new THREE.LineBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.92 })
    );
    this.lightFieldBorder.renderOrder = 4;
    this.scene.add(this.lightFieldBorder);

    const crossGeom = new THREE.BufferGeometry();
    crossGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    this.lightFieldCross = new THREE.LineSegments(
      crossGeom,
      new THREE.LineBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.9 })
    );
    this.lightFieldCross.renderOrder = 5;
    this.scene.add(this.lightFieldCross);

    // Volumetric collimator light / X-ray exposure cone frustum (5 verts: apex + 4 corners)
    this.beamConeGeom = new THREE.BufferGeometry();
    this.beamConeGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(15), 3));
    this.beamConeGeom.setIndex([
      0, 1, 2,
      0, 2, 3,
      0, 3, 4,
      0, 4, 1,
    ]);
    this.beamConeMat = new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.055,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beamConeMesh = new THREE.Mesh(this.beamConeGeom, this.beamConeMat);
    this.beamConeMesh.renderOrder = 2;
    this.scene.add(this.beamConeMesh);
  }

  private buildPatientAndProps(): void {
    this.mannequin = buildMannequin();
    this.scene.add(this.mannequin.root);

    // Internal anatomy ghost overlay group positioned in active detector frame
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.name = 'anatomyGhostOverlay';
    this.scene.add(this.ghostGroup);

    // Clinical rolling stool (used for seated Hand PA & upright Skull exams)
    this.stoolGroup = new THREE.Group();
    const steelMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.28, metalness: 0.82 });
    const seatMat = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.55 });
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.18, 0.075, 22), seatMat);
    seat.position.set(0, 0.5, 0);
    seat.castShadow = true;
    this.stoolGroup.add(seat);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.44, 14), steelMat);
    stem.position.set(0, 0.27, 0);
    this.stoolGroup.add(stem);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.03), steelMat);
      spoke.position.set(Math.cos(a) * 0.11, 0.055, Math.sin(a) * 0.11);
      spoke.rotation.y = -a;
      this.stoolGroup.add(spoke);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 10), seatMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(Math.cos(a) * 0.22, 0.026, Math.sin(a) * 0.22);
      this.stoolGroup.add(wheel);
    }
    this.stoolGroup.visible = false;
    this.scene.add(this.stoolGroup);

    // Physics Calibration 5×5 Step-Wedge block (shown for exam === 'stepWedge')
    this.stepWedgeGroup = new THREE.Group();
    const rowColors = ['#cbd5e1', '#38bdf8', '#f5e6c8', '#94a3b8', '#475569'];
    const basePlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.01, 0.26),
      new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5 })
    );
    basePlate.position.set(0, 0.005, 0);
    this.stepWedgeGroup.add(basePlate);
    for (let r = 0; r < 5; r++) {
      const mat = new THREE.MeshStandardMaterial({
        color: rowColors[r],
        roughness: r === 1 ? 0.25 : 0.45,
        metalness: r === 0 || r === 3 || r === 4 ? 0.72 : 0.08,
      });
      for (let s = 0; s < 5; s++) {
        const h = 0.012 + s * 0.014;
        const block = new THREE.Mesh(new THREE.BoxGeometry(0.052, h, 0.038), mat);
        block.position.set(-0.112 + s * 0.056, 0.01 + h / 2, -0.09 + r * 0.045);
        block.castShadow = true;
        block.receiveShadow = true;
        this.stepWedgeGroup.add(block);
      }
    }
    this.stepWedgeGroup.visible = false;
    this.scene.add(this.stepWedgeGroup);
  }

  public syncParams(params: MachineParams): void {
    this.params = { ...params };
    if (!this.renderer || this.disposed) return;

    this.currentPose = computeTubeWorldPose(this.params);
    this.updateCraneAndTubeVisuals();
    this.updateLightFieldVisuals();
    this.updatePatientPose();
    this.updateGhostOverlay();
    this.tubeReadout?.update(this.params);
  }

  private updateCraneAndTubeVisuals(): void {
    const pose = this.currentPose;

    // Position ceiling crane bridge (Z) & carriage (X)
    this.craneBridge.position.z = pose.craneZ;
    this.craneCarriage.position.x = pose.craneX;

    // Resize telescoping vertical column between carriage (world Y=3.08) and tube head
    const topY = ROOM_DIMS.carriageY - 0.06;
    const bottomY = pose.focalSpot[1] + 0.12;
    const span = Math.max(0.22, topY - bottomY);
    const outerLen = span * 0.56;
    const innerLen = span * 0.56;
    this.columnOuter.scale.set(1, outerLen / 0.5, 1);
    this.columnOuter.position.set(0, -0.06 - outerLen / 2, 0);
    this.columnInner.scale.set(1, innerLen / 0.5, 1);
    this.columnInner.position.set(0, -0.06 - span + innerLen / 2, 0);

    // Orient tube pivot directly using right-handed orthonormal basis (axisU, axisV, axisBack)
    this.tubePivot.position.set(pose.focalSpot[0], pose.focalSpot[1], pose.focalSpot[2]);
    const rotMat = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(pose.axisU[0], pose.axisU[1], pose.axisU[2]),
      new THREE.Vector3(pose.axisV[0], pose.axisV[1], pose.axisV[2]),
      new THREE.Vector3(pose.axisBack[0], pose.axisBack[1], pose.axisBack[2])
    );
    this.tubePivot.quaternion.setFromRotationMatrix(rotMat);

    // Update collimator dual-blade opening
    const openW = clampValue(this.params.collimationWCm / 43, 0.12, 1) * 0.088;
    const openH = clampValue(this.params.collimationHCm / 43, 0.12, 1) * 0.088;
    this.collimLeftBlade.position.x = -openW - 0.025;
    this.collimRightBlade.position.x = openW + 0.025;
    this.collimTopBlade.position.y = openH + 0.025;
    this.collimBottomBlade.position.y = -openH - 0.025;
  }

  private updateLightFieldVisuals(): void {
    const pose = this.currentPose;
    const oidM = clampValue(this.params.oidCm, 0, 40) / 100;
    // Project onto approximate patient entrance surface or tabletop/bucky front face
    const planeOffset =
      this.params.station === 'table' ? 0.065 + oidM : 0.02 + oidM;

    const proj = computeLightFieldQuad(
      pose,
      this.params.collimationWCm,
      this.params.collimationHCm,
      planeOffset
    );

    const nOff = scaleOffsetVec(pose.detectorNormal, 0.008);
    const c = proj.corners.map((p) => [p[0] + nOff[0], p[1] + nOff[1], p[2] + nOff[2]] as Vec3);

    const lfPos = this.lightFieldGeom.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) {
      lfPos.setXYZ(i, c[i][0], c[i][1], c[i][2]);
    }
    lfPos.needsUpdate = true;
    this.lightFieldGeom.computeVertexNormals();

    const borderPos = this.lightFieldBorder.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 4; i++) {
      borderPos.setXYZ(i, c[i][0], c[i][1], c[i][2]);
    }
    borderPos.needsUpdate = true;

    // Crosshair lines connecting midpoints of opposite edges
    const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
    const mLeft = mid(c[0], c[3]);
    const mRight = mid(c[1], c[2]);
    const mBottom = mid(c[0], c[1]);
    const mTop = mid(c[2], c[3]);
    const crossPos = this.lightFieldCross.geometry.getAttribute('position') as THREE.BufferAttribute;
    crossPos.setXYZ(0, mLeft[0], mLeft[1], mLeft[2]);
    crossPos.setXYZ(1, mRight[0], mRight[1], mRight[2]);
    crossPos.setXYZ(2, mBottom[0], mBottom[1], mBottom[2]);
    crossPos.setXYZ(3, mTop[0], mTop[1], mTop[2]);
    crossPos.needsUpdate = true;

    // Beam cone frustum from collimator face to light-field corners
    const apex = [
      pose.focalSpot[0] + pose.beamDir[0] * 0.23,
      pose.focalSpot[1] + pose.beamDir[1] * 0.23,
      pose.focalSpot[2] + pose.beamDir[2] * 0.23,
    ];
    const conePos = this.beamConeGeom.getAttribute('position') as THREE.BufferAttribute;
    conePos.setXYZ(0, apex[0], apex[1], apex[2]);
    for (let i = 0; i < 4; i++) {
      conePos.setXYZ(i + 1, c[i][0], c[i][1], c[i][2]);
    }
    conePos.needsUpdate = true;
    this.beamConeGeom.computeVertexNormals();
  }

  private resetMannequinJoints(): void {
    const m = this.mannequin;
    m.root.position.set(0, 0, 0);
    m.root.rotation.set(0, 0, 0);
    // Check whether beam points toward table or bucky for seated/standing reset
    m.bodyGroup.rotation.order = 'XYZ';
    m.bodyGroup.position.set(0, 0, 0);
    m.bodyGroup.rotation.set(0, 0, 0);
    m.bodyGroup.quaternion.identity();
    m.headGroup.rotation.set(0, 0, 0);
    m.leftArmPivot.rotation.set(0, 0, 0);
    m.rightArmPivot.rotation.set(0, 0, 0);
    m.leftForearmPivot.rotation.set(0, 0, 0);
    m.rightForearmPivot.rotation.set(0, 0, 0);
    m.leftLegPivot.rotation.set(0, 0, 0);
    m.rightLegPivot.rotation.set(0, 0, 0);
    m.leftShinPivot.rotation.set(0, 0, 0);
    m.rightShinPivot.rotation.set(0, 0, 0);
  }

  private updatePatientPose(): void {
    const { exam, projection, station, oidCm } = this.params;
    const oidM = clampValue(oidCm, 0, 40) / 100;
    const tableFrame = getStationFrame('table');
    const buckyFrame = getStationFrame('bucky');

    this.resetMannequinJoints();
    this.stoolGroup.visible = false;
    this.stepWedgeGroup.visible = false;

    if (exam === 'stepWedge') {
      this.mannequin.root.visible = false;
      this.stepWedgeGroup.visible = true;
      if (station === 'table') {
        this.stepWedgeGroup.rotation.set(0, 0, 0);
        this.stepWedgeGroup.position.set(
          tableFrame.detectorCenter[0],
          ROOM_DIMS.tableTopY + oidM,
          tableFrame.detectorCenter[2]
        );
      } else {
        this.stepWedgeGroup.rotation.set(Math.PI / 2, 0, 0);
        this.stepWedgeGroup.position.set(
          buckyFrame.detectorCenter[0],
          buckyFrame.detectorCenter[1],
          buckyFrame.detectorCenter[2] + 0.04 + oidM
        );
      }
      return;
    }

    this.mannequin.root.visible = true;
    const m = this.mannequin;

    if (station === 'bucky') {
      const zStand = buckyFrame.detectorCenter[2] + 0.145 + oidM;
      if (exam === 'skull' || exam === 'cSpine') {
        // Seated on clinical stool at the upright Bucky so head/neck align near Y = 1.32 m
        this.stoolGroup.visible = true;
        this.stoolGroup.position.set(0, 0, zStand + 0.04);
        m.root.position.set(0, exam === 'cSpine' ? -0.24 : -0.28, zStand + 0.04);
        m.bodyGroup.rotation.y =
          projection === 'PA' ? Math.PI : projection === 'LAT' ? -Math.PI / 2 : 0;
        // Seated legs
        m.leftLegPivot.rotation.x = -Math.PI / 2;
        m.rightLegPivot.rotation.x = -Math.PI / 2;
        m.leftShinPivot.rotation.x = Math.PI / 2;
        m.rightShinPivot.rotation.x = Math.PI / 2;
        if (exam === 'cSpine') {
          // Relaxed shoulders dropped slightly to clear C7 on lateral views
          m.leftArmPivot.rotation.set(0.06, 0, -0.14);
          m.rightArmPivot.rotation.set(0.06, 0, 0.14);
          if (projection === 'AP') {
            m.headGroup.rotation.x = -0.14;
          }
        } else {
          m.leftArmPivot.rotation.set(-0.45, 0, -0.1);
          m.rightArmPivot.rotation.set(-0.45, 0, 0.1);
          m.leftForearmPivot.rotation.x = -0.8;
          m.rightForearmPivot.rotation.x = -0.8;
        }
        return;
      }

      if (exam === 'shoulder') {
        // Standing with back to Bucky, shifted left so right shoulder centers at X = 0
        m.root.position.set(-0.2, -0.02, zStand);
        m.bodyGroup.rotation.y = 0;
        m.rightArmPivot.rotation.set(0, -0.18, 0.14);
        m.leftArmPivot.rotation.set(0, 0, -0.14);
        return;
      }

      if (exam === 'pelvis' || exam === 'abdomen' || exam === 'lSpine') {
        m.root.position.set(0, exam === 'pelvis' ? 0.34 : 0.24, zStand);
        m.bodyGroup.rotation.y = projection === 'LAT' ? -Math.PI / 2 : 0;
        m.leftArmPivot.rotation.set(projection === 'LAT' ? -0.9 : 0, 0, -0.22);
        m.rightArmPivot.rotation.set(projection === 'LAT' ? -0.9 : 0, 0, 0.22);
        return;
      }

      if (exam === 'elbow') {
        // Standing close beside Bucky with right arm positioned toward receptor center
        m.root.position.set(-0.215, 0.08, zStand + 0.12);
        m.bodyGroup.rotation.y = 0;
        m.rightArmPivot.rotation.set(-0.4, 0, 0.25);
        m.rightForearmPivot.rotation.set(projection === 'LAT' ? -1.45 : -0.15, 0, 0);
        return;
      }

      if (exam === 'ankle') {
        m.root.position.set(-0.095, 0.08, zStand + 0.1);
        m.bodyGroup.rotation.y = projection === 'LAT' ? -Math.PI / 2 : 0;
        return;
      }

      // Standing Chest (or general fallback at Bucky): PA faces wall (-Z), AP faces tube (+Z)
      m.root.position.set(0, 0.08, zStand);
      if (projection === 'PA') {
        m.bodyGroup.rotation.y = Math.PI;
        // Hands on hips, shoulders rolled forward against Bucky
        m.leftArmPivot.rotation.set(-0.35, 0, -0.58);
        m.rightArmPivot.rotation.set(-0.35, 0, 0.58);
        m.leftForearmPivot.rotation.set(-0.75, 0, 0.92);
        m.rightForearmPivot.rotation.set(-0.75, 0, -0.92);
      } else if (projection === 'LAT') {
        m.bodyGroup.rotation.y = -Math.PI / 2;
        m.leftArmPivot.rotation.set(-2.5, 0, -0.15);
        m.rightArmPivot.rotation.set(-2.5, 0, 0.15);
      } else {
        // AP: back against Bucky, facing tube (+Z)
        m.bodyGroup.rotation.y = 0;
        m.leftArmPivot.rotation.set(0, 0, -0.2);
        m.rightArmPivot.rotation.set(0, 0, 0.2);
      }
      return;
    }

    // === TABLE STATION ===
    const baseY = ROOM_DIMS.tableTopY + oidM;

    if (exam === 'hand' || exam === 'elbow') {
      // Seated beside front (+Z) edge of table; right shoulder aligns at X=0
      const stoolZ =
        exam === 'elbow' ? tableFrame.detectorCenter[2] + 0.42 : tableFrame.detectorCenter[2] + 0.54;
      this.stoolGroup.visible = true;
      this.stoolGroup.position.set(0.215, 0, stoolZ);
      m.root.position.set(0.215, -0.34, stoolZ);
      m.bodyGroup.rotation.order = 'YXZ';
      m.bodyGroup.rotation.y = Math.PI; // Facing table (-Z); right shoulder lands at X=0
      m.bodyGroup.rotation.x = exam === 'elbow' ? 0.24 : 0.2;
      m.leftLegPivot.rotation.x = -Math.PI / 2;
      m.rightLegPivot.rotation.x = -Math.PI / 2;
      m.leftShinPivot.rotation.x = Math.PI / 2;
      m.rightShinPivot.rotation.x = Math.PI / 2;
      if (exam === 'elbow' && projection === 'LAT') {
        // Right elbow flexed 90 deg resting on tabletop center
        m.rightArmPivot.rotation.set(-1.32, 0, 0);
        m.rightForearmPivot.rotation.set(-1.36, 0, -0.2);
      } else if (exam === 'elbow') {
        // Right elbow extended straight across tabletop crosshair
        m.rightArmPivot.rotation.set(-1.38, 0, 0);
        m.rightForearmPivot.rotation.set(-0.22, 0, 0);
      } else {
        // Hand PA: right arm extended forward resting palm flat on tabletop crosshair
        m.rightArmPivot.rotation.set(-1.32, 0, 0);
        m.rightForearmPivot.rotation.set(-0.28, 0, 0);
      }
      m.leftArmPivot.rotation.set(-0.35, 0, -0.15);
      m.leftForearmPivot.rotation.x = -0.9;
      return;
    }

    // Supine, prone (PA), or side-lying pose along the tabletop X axis using exact basis matrices
    const setLyingBasis = (mode: 'supine' | 'prone' | 'side'): void => {
      let bx: THREE.Vector3;
      const by = new THREE.Vector3(1, 0, 0); // head toward +X
      let bz: THREE.Vector3;
      if (mode === 'prone') {
        bx = new THREE.Vector3(0, 0, -1);
        bz = new THREE.Vector3(0, -1, 0); // face down toward table
      } else if (mode === 'side') {
        bx = new THREE.Vector3(0, -1, 0);
        bz = new THREE.Vector3(0, 0, 1); // face toward front room (+Z)
      } else {
        bx = new THREE.Vector3(0, 0, 1);
        bz = new THREE.Vector3(0, 1, 0); // face up toward tube (+Y)
      }
      m.bodyGroup.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(bx, by, bz));
    };

    m.root.position.set(0, baseY + 0.115, tableFrame.detectorCenter[2]);
    setLyingBasis('supine');

    if (exam === 'chest') {
      // Torso (local y ~ 1.15) centered at X = 0
      m.root.position.x = -1.15;
      if (projection === 'PA') {
        setLyingBasis('prone');
        m.root.position.y = baseY + 0.13;
      }
      m.leftArmPivot.rotation.z = -0.22;
      m.rightArmPivot.rotation.z = 0.22;
    } else if (exam === 'knee') {
      // Knee joint (local y ~ 0.44) centered at X = 0
      m.root.position.x = -0.44;
      if (projection === 'LAT') {
        setLyingBasis('side');
        m.root.position.y = baseY + 0.165;
        m.root.position.z = tableFrame.detectorCenter[2] - 0.04;
        m.rightLegPivot.rotation.x = -0.34;
        m.rightShinPivot.rotation.x = 0.62;
        m.leftLegPivot.rotation.x = -0.1;
        m.leftShinPivot.rotation.x = 0.2;
      } else {
        m.leftArmPivot.rotation.z = -0.14;
        m.rightArmPivot.rotation.z = 0.14;
      }
    } else if (exam === 'skull') {
      // Cranium (local y ~ 1.60) centered at X = 0
      m.root.position.x = -1.59;
      if (projection === 'LAT') {
        m.headGroup.rotation.y = Math.PI / 2;
      } else if (projection === 'PA') {
        setLyingBasis('prone');
        m.root.position.y = baseY + 0.13;
      }
    } else if (exam === 'shoulder') {
      // Right shoulder (local x=+0.215 -> world +Z, y=1.35) centered at (0, _, tableCenterZ)
      m.root.position.x = -1.35;
      m.root.position.z = tableFrame.detectorCenter[2] - 0.215;
      m.rightArmPivot.rotation.z = 0.16;
      m.leftArmPivot.rotation.z = -0.2;
    } else if (exam === 'ankle') {
      // Ankle/foot (local y ~ 0.05) centered at X = 0
      m.root.position.x = -0.05;
      if (projection === 'LAT') {
        setLyingBasis('side');
        m.root.position.y = baseY + 0.165;
        m.root.position.z = tableFrame.detectorCenter[2] - 0.05;
        m.rightLegPivot.rotation.x = -0.18;
        m.rightShinPivot.rotation.x = 0.25;
      } else {
        m.leftLegPivot.rotation.z = -0.06;
        m.rightLegPivot.rotation.z = 0.06;
      }
    } else if (exam === 'pelvis') {
      // Pelvis (local y ~ 0.89) centered at X = 0
      m.root.position.x = -0.89;
      m.leftArmPivot.rotation.z = -0.26;
      m.rightArmPivot.rotation.z = 0.26;
      m.leftLegPivot.rotation.z = -0.06;
      m.rightLegPivot.rotation.z = 0.06;
    } else if (exam === 'abdomen') {
      // Mid-abdomen (local y ~ 1.01) centered at X = 0
      m.root.position.x = -1.01;
      m.leftArmPivot.rotation.z = -0.28;
      m.rightArmPivot.rotation.z = 0.28;
    } else if (exam === 'cSpine') {
      // Neck/C-spine (local y ~ 1.46) centered at X = 0
      m.root.position.x = -1.46;
      if (projection === 'LAT') {
        m.headGroup.rotation.y = Math.PI / 2;
      } else {
        m.headGroup.rotation.x = -0.12;
      }
    } else if (exam === 'lSpine') {
      // Lumbar spine (local y ~ 1.00) centered at X = 0
      m.root.position.x = -1.0;
      if (projection === 'LAT') {
        setLyingBasis('side');
        m.root.position.y = baseY + 0.165;
        m.root.position.z = tableFrame.detectorCenter[2] - 0.04;
        m.leftLegPivot.rotation.x = -0.48;
        m.rightLegPivot.rotation.x = -0.48;
        m.leftShinPivot.rotation.x = 0.78;
        m.rightShinPivot.rotation.x = 0.78;
        m.leftArmPivot.rotation.x = -0.85;
        m.rightArmPivot.rotation.x = -0.85;
      } else {
        // Supine AP with knees gently flexed to flatten lumbar lordosis
        m.leftLegPivot.rotation.x = -0.45;
        m.rightLegPivot.rotation.x = -0.45;
        m.leftShinPivot.rotation.x = 0.9;
        m.rightShinPivot.rotation.x = 0.9;
        m.leftArmPivot.rotation.z = -0.26;
        m.rightArmPivot.rotation.z = 0.26;
      }
    }
  }

  private updateGhostOverlay(): void {
    const showGhost = this.params.ghostOverlay && this.params.exam !== 'stepWedge';
    this.ghostGroup.visible = showGhost;

    // Make mannequin exterior semi-transparent when anatomy ghost is on
    const targetOpacity = showGhost ? 0.28 : 1;
    for (const mat of [...this.mannequin.skinMaterials, ...this.mannequin.gownMaterials]) {
      mat.transparent = showGhost;
      mat.opacity = targetOpacity;
      mat.depthWrite = !showGhost;
      mat.needsUpdate = true;
    }

    if (!showGhost) return;

    const frame = getStationFrame(this.params.station);
    const oidM = clampValue(this.params.oidCm, 0, 40) / 100;
    const baseOffset = this.params.station === 'table' ? 0.09 + oidM : 0.14 + oidM;

    this.ghostGroup.position.set(
      frame.detectorCenter[0] + frame.detectorNormal[0] * baseOffset,
      frame.detectorCenter[1] + frame.detectorNormal[1] * baseOffset,
      frame.detectorCenter[2] + frame.detectorNormal[2] * baseOffset
    );
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(...frame.detectorU),
      new THREE.Vector3(...frame.detectorV),
      new THREE.Vector3(...frame.detectorNormal)
    );
    this.ghostGroup.quaternion.setFromRotationMatrix(basis);

    const key = `${this.params.exam}|${this.params.projection}|${this.params.implantEnabled}`;
    if (key === this.lastGhostKey) return;
    this.lastGhostKey = key;

    // Clear old ghost meshes cleanly
    while (this.ghostGroup.children.length > 0) {
      const child = this.ghostGroup.children[0];
      this.ghostGroup.remove(child);
      disposeObject3D(child);
    }

    try {
      const phantom = getPhantomPrimitives(
        this.params.exam,
        this.params.projection,
        this.params.implantEnabled
      );
      for (const prim of phantom.primitives) {
        // Skip full soft-tissue outer shells if large low-priority, keep internal structures crisp
        if (prim.tag === 'soft' && prim.priority <= 1) continue;
        const geo = buildGhostGeometry(prim);
        const mat = makeGhostMaterial(prim);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          prim.center[0] * 0.01,
          prim.center[1] * 0.01,
          prim.center[2] * 0.01
        );
        if (prim.rotationDeg) {
          mesh.rotation.set(
            (prim.rotationDeg[0] * Math.PI) / 180,
            (prim.rotationDeg[1] * Math.PI) / 180,
            (prim.rotationDeg[2] * Math.PI) / 180
          );
        }
        mesh.renderOrder = prim.priority + 1;
        this.ghostGroup.add(mesh);
      }
    } catch {
      // Safe guard while peer module is compiling or unavailable
    }
  }

  public setDragMode(mode: DragMode): void {
    this.dragMode = mode;
    const isTube = mode === 'tube';
    if (this.handlesGroup) {
      this.handlesGroup.visible = isTube;
    }
    if (this.renderer) {
      this.renderer.domElement.style.cursor = isTube ? 'grab' : 'default';
    }
    if (!isTube && this.activeDrag) {
      this.activeDrag = null;
      if (this.controls) this.controls.enabled = true;
    }
  }

  public setCameraPreset(preset: CameraPreset): void {
    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();

    if (preset === 'room') {
      pos.set(-2.75, 2.28, 3.05);
      look.set(0.1, 1.15, -0.35);
    } else if (preset === 'beamEye') {
      const pose = this.currentPose;
      pos.set(
        pose.focalSpot[0] + pose.axisBack[0] * 0.65,
        pose.focalSpot[1] + pose.axisBack[1] * 0.65 + (pose.station === 'bucky' ? 0.12 : 0),
        pose.focalSpot[2] + pose.axisBack[2] * 0.65
      );
      look.set(pose.detectorCenter[0], pose.detectorCenter[1], pose.detectorCenter[2]);
    } else if (preset === 'console') {
      pos.set(2.92, 1.56, 1.82);
      look.set(-0.25, 1.18, -0.55);
    } else {
      // side view perpendicular to active station
      if (this.params.station === 'bucky') {
        pos.set(-2.45, 1.52, -0.95);
        look.set(0, 1.3, -1.45);
      } else {
        pos.set(0.15, 1.48, 2.85);
        look.set(0, 1.12, 0.58);
      }
    }

    this.cameraLerp = {
      active: true,
      targetPos: pos,
      targetLook: look,
      startTime: performance.now(),
      durationMs: 650,
    };
  }

  public triggerExposurePulse(): void {
    this.pulseStartTime = performance.now();
  }

  private updatePointerNdc(e: PointerEvent): void {
    if (!this.renderer) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.dragMode !== 'tube' || !this.renderer) return;
    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const hits = this.raycaster.intersectObjects(this.handlesGroup.children, true);
    if (hits.length === 0) return;

    const handleType = hits[0].object.userData.dragHandle as 'xy' | 'sid' | undefined;
    if (!handleType) return;

    const pose = this.currentPose;
    const frame = getStationFrame(pose.station);
    const focalVec = v3ToThree(pose.focalSpot);

    let planeNormal: THREE.Vector3;
    if (handleType === 'xy') {
      // Plane parallel to detector passing through focalSpot
      planeNormal = v3ToThree(frame.detectorNormal);
    } else {
      // Plane containing detectorNormal facing the camera best
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      const uVec = v3ToThree(frame.detectorU);
      const vVec = v3ToThree(frame.detectorV);
      planeNormal = Math.abs(camDir.dot(uVec)) >= Math.abs(camDir.dot(vVec)) ? uVec : vVec;
    }

    const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, focalVec);
    const intersectPt = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(dragPlane, intersectPt)) return;

    this.activeDrag = {
      mode: handleType,
      plane: dragPlane,
      anchorWorldPoint: [intersectPt.x, intersectPt.y, intersectPt.z],
      anchorOffsetXCm: this.params.offsetXCm,
      anchorOffsetYCm: this.params.offsetYCm,
      anchorSidCm: this.params.sidCm,
      pointerId: e.pointerId,
    };

    if (this.controls) this.controls.enabled = false;
    this.cameraLerp.active = false;
    this.renderer.domElement.style.cursor = 'grabbing';
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    e.stopPropagation();
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.activeDrag || !this.renderer) return;
    if (e.pointerId !== this.activeDrag.pointerId) return;

    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const hitPt = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.activeDrag.plane, hitPt)) return;

    const patch = projectDragToTubeOffset({
      station: this.params.station,
      mode: this.activeDrag.mode,
      worldPoint: [hitPt.x, hitPt.y, hitPt.z],
      currentParams: this.params,
      anchorWorldPoint: this.activeDrag.anchorWorldPoint,
      anchorOffsetXCm: this.activeDrag.anchorOffsetXCm,
      anchorOffsetYCm: this.activeDrag.anchorOffsetYCm,
      anchorSidCm: this.activeDrag.anchorSidCm,
    });

    this.callbacks.onDragTubeParams(patch);
  }

  private handlePointerUp(e: PointerEvent): void {
    if (!this.activeDrag || e.pointerId !== this.activeDrag.pointerId) return;
    this.activeDrag = null;
    if (this.controls) this.controls.enabled = true;
    if (this.renderer) {
      this.renderer.domElement.style.cursor = this.dragMode === 'tube' ? 'grab' : 'default';
      if (this.renderer.domElement.hasPointerCapture?.(e.pointerId)) {
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      }
    }
  }

  private startLoop(): void {
    const tick = (now: number): void => {
      if (this.disposed || !this.renderer) return;
      this.rafId = requestAnimationFrame(tick);

      // Smooth camera preset transition
      if (this.cameraLerp.active && this.controls) {
        const t = Math.min(1, (now - this.cameraLerp.startTime) / this.cameraLerp.durationMs);
        const eased = 1 - Math.pow(1 - t, 3);
        this.camera.position.lerp(this.cameraLerp.targetPos, Math.max(0.08, eased * 0.28));
        this.controls.target.lerp(this.cameraLerp.targetLook, Math.max(0.08, eased * 0.28));
        if (t >= 1) {
          this.camera.position.copy(this.cameraLerp.targetPos);
          this.controls.target.copy(this.cameraLerp.targetLook);
          this.cameraLerp.active = false;
        }
      }

      // Brief translucent cyan/amber X-ray beam pulse + door beacon flash
      if (this.pulseStartTime >= 0) {
        const elapsed = now - this.pulseStartTime;
        const p = elapsed / this.pulseDurationMs;
        if (p >= 1) {
          this.pulseStartTime = -1;
          this.beamConeMat.color.set('#fde047');
          this.beamConeMat.opacity = 0.055;
          this.lightFieldMat.color.set('#fde047');
          this.lightFieldMat.opacity = 0.26;
          this.warningBeaconMat.emissiveIntensity = 0.18;
        } else {
          const envelope = Math.sin(p * Math.PI);
          this.beamConeMat.color.set(p < 0.55 ? '#22d3ee' : '#fbbf24');
          this.beamConeMat.opacity = 0.06 + envelope * 0.34;
          this.lightFieldMat.color.set('#22d3ee');
          this.lightFieldMat.opacity = 0.26 + envelope * 0.44;
          this.warningBeaconMat.emissiveIntensity = 0.2 + envelope * 2.4;
        }
      }

      // Subtle pulse on tube drag handles when drag mode is active
      if (this.dragMode === 'tube' && this.handlesGroup.visible) {
        const breath = 0.72 + Math.sin(now * 0.0045) * 0.18;
        this.xyHandleMat.opacity = this.activeDrag?.mode === 'xy' ? 1 : breath;
        this.sidHandleMat.opacity = this.activeDrag?.mode === 'sid' ? 1 : breath;
      }

      this.controls?.update();
      this.renderer.render(this.scene, this.camera);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public resize(): void {
    if (!this.renderer || this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || 640);
    const height = Math.max(1, this.container.clientHeight || 420);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    window.removeEventListener('resize', this.onWindowResizeBound);

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      canvas.removeEventListener('pointerdown', this.onPointerDownBound);
      if (canvas.parentElement === this.container) {
        this.container.removeChild(canvas);
      }
    }

    if (this.controls) {
      this.controls.removeEventListener('start', this.onControlsStartBound);
      this.controls.dispose();
      this.controls = null;
    }

    disposeObject3D(this.scene);
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures = [];
    this.tubeReadout = null;

    this.renderer?.dispose();
    this.renderer = null;
  }
}

function scaleOffsetVec(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}
