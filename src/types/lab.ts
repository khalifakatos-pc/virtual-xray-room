export type Vec3 = [number, number, number];

export type StationId = 'table' | 'bucky';
export type ExamId =
  | 'chest'
  | 'hand'
  | 'knee'
  | 'skull'
  | 'stepWedge'
  | 'shoulder'
  | 'elbow'
  | 'ankle'
  | 'pelvis'
  | 'abdomen'
  | 'cSpine'
  | 'lSpine';
export type ProjectionId = 'PA' | 'AP' | 'LAT';
export type GridOption = 'off' | '8:1' | '12:1';
export type FocalSpotId = 'small' | 'large';
export type DisplayMode = 'fixed' | 'dr-auto';
export type BlurScaleMode = 'educational' | 'physical';
export type Language = 'ar' | 'en';
export type LabMode = 'room' | 'tube' | 'physics' | 'scenarios' | 'dicom';
export type DragMode = 'orbit' | 'tube';
export type CameraPreset = 'room' | 'beamEye' | 'console' | 'side';

export type TubePartId =
  | 'cathode'
  | 'focusingCup'
  | 'electronBeam'
  | 'anode'
  | 'stator'
  | 'focalTrack'
  | 'envelope'
  | 'housing'
  | 'windowFilter'
  | 'collimator';

export type ScenarioId =
  | 'chest-pa'
  | 'hand-pa'
  | 'knee-implant'
  | 'grid-scatter'
  | 'alara-sharpness';

export type EiStatus = 'under' | 'optimal' | 'over';

export interface MachineParams {
  station: StationId;
  exam: ExamId;
  projection: ProjectionId;
  kvp: number;
  mas: number;
  sidCm: number;
  oidCm: number;
  offsetXCm: number;
  offsetYCm: number;
  angleCCDeg: number;
  angleMLDeg: number;
  collimationWCm: number;
  collimationHCm: number;
  addedFilterMm: number;
  grid: GridOption;
  focalSpot: FocalSpotId;
  blurScale: BlurScaleMode;
  displayMode: DisplayMode;
  implantEnabled: boolean;
  ghostOverlay: boolean;
  proceduralDetail: boolean;
}

export interface DoseMetrics {
  esdMgy: number;
  dapUGym2: number;
  ei: number;
  eiStatus: EiStatus;
  magnification: number;
  unsharpnessMm: number;
  effectiveBlurPx: number;
  ssdCm: number;
  sodCm: number;
  fieldWidthCm: number;
  fieldHeightCm: number;
  hvlMmAl: number;
  gridCutoffFactor: number;
  coneCutRatio: number;
  isGridCutoff: boolean;
  isConeCut: boolean;
}

export interface CaptureSlot {
  id: string;
  label: string;
  params: MachineParams;
  metrics: DoseMetrics;
  width: number;
  height: number;
  normalized: Float32Array;
  rawDose: Float32Array;
  saturatedMask: Uint8Array;
  starvedMask: Uint8Array;
  windowWidth: number;
  windowLevel: number;
  inverted: boolean;
  timestamp: number;
}

export interface ScenarioCriterion {
  id: string;
  labelKey: string;
  weight: number;
  feedbackKey: string;
  check: (params: MachineParams, metrics: DoseMetrics) => boolean;
}

export interface ScenarioDefinition {
  id: ScenarioId;
  titleKey: string;
  promptKey: string;
  patientNoteKey: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  initialParams: MachineParams;
  idealParams: MachineParams;
  criteria: ScenarioCriterion[];
}

export interface ScenarioCriterionResult {
  id: string;
  labelKey: string;
  weight: number;
  passed: boolean;
  feedbackKey: string;
}

export interface ScenarioEvaluation {
  scenarioId: ScenarioId;
  score: number;
  passed: boolean;
  criteria: ScenarioCriterionResult[];
}

export type EvaluationStatus = 'pass' | 'needsWork' | 'na' | 'unchecked';

export type EvaluationPointId =
  | 'identification'
  | 'projection'
  | 'exposure'
  | 'contrast'
  | 'collimation'
  | 'centering'
  | 'sharpness'
  | 'artifacts'
  | 'anatomy'
  | 'alara';

export interface PositioningGuide {
  exam: ExamId;
  projection: ProjectionId;
  recommended: Partial<MachineParams>;
  respirationKey: string;
  positionKey: string;
  crKey: string;
  collimationKey: string;
  criteriaKeys: string[];
  commonErrorsKeys: string[];
}
