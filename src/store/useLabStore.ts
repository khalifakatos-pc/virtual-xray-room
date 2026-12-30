import { create } from 'zustand';
import type {
  CameraPreset,
  CaptureSlot,
  DragMode,
  ExamId,
  LabMode,
  Language,
  MachineParams,
  ProjectionId,
  ScenarioId,
  StationId,
  TubePartId,
} from '../types/lab';

export const EXAM_PROJECTIONS: Record<ExamId, ProjectionId[]> = {
  chest: ['PA', 'AP'],
  hand: ['PA'],
  knee: ['AP', 'LAT'],
  skull: ['AP', 'LAT'],
  stepWedge: ['AP'],
  shoulder: ['AP'],
  elbow: ['AP', 'LAT'],
  ankle: ['AP', 'LAT'],
  pelvis: ['AP'],
  abdomen: ['AP'],
  cSpine: ['AP', 'LAT'],
  lSpine: ['AP', 'LAT'],
};

export const EXAM_DEFAULTS: Record<ExamId, Partial<MachineParams>> = {
  chest: {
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
    implantEnabled: false,
  },
  hand: {
    station: 'table',
    exam: 'hand',
    projection: 'PA',
    kvp: 52,
    mas: 2.5,
    sidCm: 100,
    oidCm: 2,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 18,
    collimationHCm: 24,
    addedFilterMm: 1.0,
    grid: 'off',
    focalSpot: 'small',
    implantEnabled: false,
  },
  knee: {
    station: 'table',
    exam: 'knee',
    projection: 'AP',
    kvp: 70,
    mas: 6.3,
    sidCm: 100,
    oidCm: 6,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 20,
    collimationHCm: 24,
    addedFilterMm: 1.5,
    grid: 'off',
    focalSpot: 'small',
    implantEnabled: false,
  },
  skull: {
    station: 'bucky',
    exam: 'skull',
    projection: 'AP',
    kvp: 80,
    mas: 16,
    sidCm: 100,
    oidCm: 8,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 24,
    collimationHCm: 28,
    addedFilterMm: 1.5,
    grid: '12:1',
    focalSpot: 'small',
    implantEnabled: false,
  },
  stepWedge: {
    station: 'table',
    exam: 'stepWedge',
    projection: 'AP',
    kvp: 80,
    mas: 8,
    sidCm: 100,
    oidCm: 3,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 32,
    collimationHCm: 32,
    addedFilterMm: 1.5,
    grid: 'off',
    focalSpot: 'small',
    implantEnabled: false,
  },
  shoulder: {
    station: 'bucky',
    exam: 'shoulder',
    projection: 'AP',
    kvp: 70,
    mas: 12,
    sidCm: 115,
    oidCm: 6,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 24,
    collimationHCm: 24,
    addedFilterMm: 1.5,
    grid: '8:1',
    focalSpot: 'large',
    implantEnabled: false,
  },
  elbow: {
    station: 'table',
    exam: 'elbow',
    projection: 'AP',
    kvp: 56,
    mas: 4,
    sidCm: 100,
    oidCm: 3,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 18,
    collimationHCm: 24,
    addedFilterMm: 1.0,
    grid: 'off',
    focalSpot: 'small',
    implantEnabled: false,
  },
  ankle: {
    station: 'table',
    exam: 'ankle',
    projection: 'AP',
    kvp: 58,
    mas: 4.5,
    sidCm: 100,
    oidCm: 3,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 18,
    collimationHCm: 24,
    addedFilterMm: 1.0,
    grid: 'off',
    focalSpot: 'small',
    implantEnabled: false,
  },
  pelvis: {
    station: 'table',
    exam: 'pelvis',
    projection: 'AP',
    kvp: 80,
    mas: 28,
    sidCm: 100,
    oidCm: 8,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 42,
    collimationHCm: 34,
    addedFilterMm: 2.0,
    grid: '12:1',
    focalSpot: 'large',
    implantEnabled: false,
  },
  abdomen: {
    station: 'table',
    exam: 'abdomen',
    projection: 'AP',
    kvp: 78,
    mas: 32,
    sidCm: 100,
    oidCm: 8,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 35,
    collimationHCm: 42,
    addedFilterMm: 2.0,
    grid: '12:1',
    focalSpot: 'large',
    implantEnabled: false,
  },
  cSpine: {
    station: 'bucky',
    exam: 'cSpine',
    projection: 'AP',
    kvp: 74,
    mas: 12,
    sidCm: 150,
    oidCm: 10,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 18,
    collimationHCm: 24,
    addedFilterMm: 1.5,
    grid: '8:1',
    focalSpot: 'small',
    implantEnabled: false,
  },
  lSpine: {
    station: 'table',
    exam: 'lSpine',
    projection: 'AP',
    kvp: 84,
    mas: 40,
    sidCm: 100,
    oidCm: 8,
    offsetXCm: 0,
    offsetYCm: 0,
    angleCCDeg: 0,
    angleMLDeg: 0,
    collimationWCm: 24,
    collimationHCm: 40,
    addedFilterMm: 2.0,
    grid: '12:1',
    focalSpot: 'large',
    implantEnabled: false,
  },
};

export const DEFAULT_MACHINE_PARAMS: MachineParams = {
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

const MAX_CAPTURES = 4;

function clamp(value: number, min: number, max: number, fallback: number): number {
  const safe = Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, safe));
}

export function clampMachineParams(params: MachineParams): MachineParams {
  const sidCm = clamp(params.sidCm, 70, 200, DEFAULT_MACHINE_PARAMS.sidCm);
  const maxOid = Math.min(40, sidCm - 15);
  const allowedProjections = EXAM_PROJECTIONS[params.exam];
  const projection = allowedProjections.includes(params.projection)
    ? params.projection
    : allowedProjections[0];

  return {
    ...params,
    projection,
    kvp: clamp(params.kvp, 40, 150, DEFAULT_MACHINE_PARAMS.kvp),
    mas: clamp(params.mas, 0.5, 400, DEFAULT_MACHINE_PARAMS.mas),
    sidCm,
    oidCm: clamp(params.oidCm, 0, maxOid, DEFAULT_MACHINE_PARAMS.oidCm),
    offsetXCm: clamp(params.offsetXCm, -25, 25, 0),
    offsetYCm: clamp(params.offsetYCm, -25, 25, 0),
    angleCCDeg: clamp(params.angleCCDeg, -45, 45, 0),
    angleMLDeg: clamp(params.angleMLDeg, -25, 25, 0),
    collimationWCm: clamp(params.collimationWCm, 5, 43, DEFAULT_MACHINE_PARAMS.collimationWCm),
    collimationHCm: clamp(params.collimationHCm, 5, 43, DEFAULT_MACHINE_PARAMS.collimationHCm),
    addedFilterMm: clamp(params.addedFilterMm, 1, 6, DEFAULT_MACHINE_PARAMS.addedFilterMm),
  };
}

export interface LabState {
  params: MachineParams;
  mode: LabMode;
  language: Language;
  projectorMode: boolean;
  audioEnabled: boolean;
  dragMode: DragMode;
  cameraPreset: CameraPreset;
  selectedTubePart: TubePartId | null;
  captures: CaptureSlot[];
  activeSlotId: string | null;
  compareSlots: [string | null, string | null];
  activeScenarioId: ScenarioId | null;

  updateParams: (patch: Partial<MachineParams>) => void;
  setExam: (exam: ExamId) => void;
  setProjection: (projection: ProjectionId) => void;
  setStation: (station: StationId) => void;
  autoCenterTube: () => void;
  resetExam: () => void;
  setMode: (mode: LabMode) => void;
  setLanguage: (language: Language) => void;
  toggleProjectorMode: () => void;
  toggleAudio: () => void;
  setDragMode: (dragMode: DragMode) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  setSelectedTubePart: (part: TubePartId | null) => void;
  addCapture: (slot: CaptureSlot) => void;
  setCompareSlots: (slots: [string | null, string | null]) => void;
  setActiveSlot: (id: string | null) => void;
  updateSlotWindow: (id: string, windowWidth: number, windowLevel: number) => void;
  toggleSlotInvert: (id: string) => void;
  setActiveScenario: (id: ScenarioId | null) => void;
}

export const useLabStore = create<LabState>((set) => ({
  params: clampMachineParams({ ...DEFAULT_MACHINE_PARAMS }),
  mode: 'room',
  language: 'ar',
  projectorMode: false,
  audioEnabled: false,
  dragMode: 'orbit',
  cameraPreset: 'room',
  selectedTubePart: null,
  captures: [],
  activeSlotId: null,
  compareSlots: [null, null],
  activeScenarioId: null,

  updateParams: (patch) =>
    set((state) => ({
      params: clampMachineParams({ ...state.params, ...patch }),
    })),

  setExam: (exam) =>
    set((state) => ({
      params: clampMachineParams({
        ...state.params,
        ...EXAM_DEFAULTS[exam],
        exam,
      }),
    })),

  setProjection: (projection) =>
    set((state) => {
      const allowed = EXAM_PROJECTIONS[state.params.exam];
      if (!allowed.includes(projection)) return state;
      return {
        params: clampMachineParams({
          ...state.params,
          projection,
        }),
      };
    }),

  setStation: (station) =>
    set((state) => {
      const sidCm =
        station === 'bucky' && state.params.exam === 'chest'
          ? 180
          : station === 'table' && state.params.sidCm > 130
            ? 100
            : state.params.sidCm;
      return {
        params: clampMachineParams({
          ...state.params,
          station,
          sidCm,
        }),
      };
    }),

  autoCenterTube: () =>
    set((state) => ({
      params: clampMachineParams({
        ...state.params,
        offsetXCm: 0,
        offsetYCm: 0,
        angleCCDeg: 0,
        angleMLDeg: 0,
      }),
    })),

  resetExam: () =>
    set((state) => ({
      params: clampMachineParams({
        ...state.params,
        ...EXAM_DEFAULTS[state.params.exam],
        exam: state.params.exam,
      }),
    })),

  setMode: (mode) => set({ mode }),

  setLanguage: (language) => set({ language }),

  toggleProjectorMode: () => set((state) => ({ projectorMode: !state.projectorMode })),

  toggleAudio: () => set((state) => ({ audioEnabled: !state.audioEnabled })),

  setDragMode: (dragMode) => set({ dragMode }),

  setCameraPreset: (cameraPreset) => set({ cameraPreset }),

  setSelectedTubePart: (selectedTubePart) => set({ selectedTubePart }),

  addCapture: (slot) =>
    set((state) => {
      const nextCaptures = [...state.captures, slot];
      const trimmed =
        nextCaptures.length > MAX_CAPTURES
          ? nextCaptures.slice(nextCaptures.length - MAX_CAPTURES)
          : nextCaptures;
      const validIds = new Set(trimmed.map((c) => c.id));
      const nextCompare: [string | null, string | null] = [
        state.compareSlots[0] && validIds.has(state.compareSlots[0]) ? state.compareSlots[0] : null,
        state.compareSlots[1] && validIds.has(state.compareSlots[1]) ? state.compareSlots[1] : null,
      ];
      return {
        captures: trimmed,
        activeSlotId: slot.id,
        compareSlots: nextCompare,
      };
    }),

  setCompareSlots: (compareSlots) => set({ compareSlots }),

  setActiveSlot: (activeSlotId) => set({ activeSlotId }),

  updateSlotWindow: (id, windowWidth, windowLevel) =>
    set((state) => ({
      captures: state.captures.map((slot) =>
        slot.id === id
          ? {
              ...slot,
              windowWidth: clamp(windowWidth, 0.05, 2, 1),
              windowLevel: clamp(windowLevel, 0, 1, 0.5),
            }
          : slot
      ),
    })),

  toggleSlotInvert: (id) =>
    set((state) => ({
      captures: state.captures.map((slot) =>
        slot.id === id ? { ...slot, inverted: !slot.inverted } : slot
      ),
    })),

  setActiveScenario: (activeScenarioId) => set({ activeScenarioId }),
}));
