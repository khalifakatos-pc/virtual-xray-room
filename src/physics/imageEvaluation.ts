import type {
  DoseMetrics,
  EvaluationPointId,
  EvaluationStatus,
  ExamId,
  MachineParams,
} from '../types/lab';

export const EVALUATION_POINT_IDS: readonly EvaluationPointId[] = [
  'identification',
  'projection',
  'exposure',
  'contrast',
  'collimation',
  'centering',
  'sharpness',
  'artifacts',
  'anatomy',
  'alara',
] as const;

export interface EvaluationHint {
  status: 'pass' | 'needsWork';
  detailKey: string;
  value?: string;
}

const MAX_AREA_CM2_BY_EXAM: Record<ExamId, number> = {
  chest: 1680,
  hand: 540,
  knee: 660,
  skull: 800,
  stepWedge: 1200,
  shoulder: 720,
  elbow: 540,
  ankle: 560,
  pelvis: 1620,
  abdomen: 1680,
  cSpine: 600,
  lSpine: 1120,
};

const MAX_DAP_BY_EXAM: Record<ExamId, number> = {
  chest: 35,
  hand: 6,
  knee: 22,
  skull: 75,
  stepWedge: 50,
  shoulder: 40,
  elbow: 10,
  ankle: 12,
  pelvis: 260,
  abdomen: 290,
  cSpine: 45,
  lSpine: 280,
};

const EXTREMITY_NO_GRID_EXAMS = new Set<ExamId>(['hand', 'elbow', 'ankle']);

/**
 * Generates objective educational auto-hints for the subset of 10-point
 * image evaluation criteria that can be measured directly from simulation state.
 */
export function getAutoHintsForSimulation(
  params: MachineParams,
  metrics: DoseMetrics
): Partial<Record<EvaluationPointId, EvaluationHint>> {
  const hints: Partial<Record<EvaluationPointId, EvaluationHint>> = {};

  // Exposure Index
  const eiVal = Math.round(metrics.ei);
  if (metrics.eiStatus === 'optimal') {
    hints.exposure = {
      status: 'pass',
      detailKey: 'evaluation.hints.exposureOptimal',
      value: `EI ${eiVal}`,
    };
  } else if (metrics.eiStatus === 'under') {
    hints.exposure = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.exposureUnder',
      value: `EI ${eiVal}`,
    };
  } else {
    hints.exposure = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.exposureOver',
      value: `EI ${eiVal}`,
    };
  }

  // Collimation
  const areaCm2 = metrics.fieldWidthCm * metrics.fieldHeightCm;
  const maxArea = MAX_AREA_CM2_BY_EXAM[params.exam];
  if (metrics.isConeCut) {
    hints.collimation = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.collimationConeCut',
      value: `${Math.round(metrics.coneCutRatio * 100)}%`,
    };
  } else if (areaCm2 <= maxArea) {
    hints.collimation = {
      status: 'pass',
      detailKey: 'evaluation.hints.collimationGood',
      value: `${Math.round(metrics.fieldWidthCm)}×${Math.round(metrics.fieldHeightCm)} cm`,
    };
  } else {
    hints.collimation = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.collimationWide',
      value: `${Math.round(metrics.fieldWidthCm)}×${Math.round(metrics.fieldHeightCm)} cm`,
    };
  }

  // Centering & Tube Alignment
  const centeredOk =
    !metrics.isConeCut &&
    Math.abs(params.offsetXCm) <= 4 &&
    Math.abs(params.offsetYCm) <= 4 &&
    Math.abs(params.angleMLDeg) <= 5;
  hints.centering = {
    status: centeredOk ? 'pass' : 'needsWork',
    detailKey: centeredOk ? 'evaluation.hints.centeringGood' : 'evaluation.hints.centeringOff',
    value: `X:${params.offsetXCm} Y:${params.offsetYCm} cm`,
  };

  // Geometric Sharpness (Ug)
  const sharpOk = metrics.unsharpnessMm <= 0.18;
  hints.sharpness = {
    status: sharpOk ? 'pass' : 'needsWork',
    detailKey: sharpOk ? 'evaluation.hints.sharpnessGood' : 'evaluation.hints.sharpnessBlur',
    value: `Ug ${metrics.unsharpnessMm.toFixed(2)} mm`,
  };

  // Artifacts (Grid Cutoff / Metal Implant)
  if (metrics.isGridCutoff) {
    hints.artifacts = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.artifactsGridCutoff',
      value: `${metrics.gridCutoffFactor.toFixed(2)}×`,
    };
  } else if (params.implantEnabled) {
    hints.artifacts = {
      status: 'needsWork',
      detailKey: 'evaluation.hints.artifactsImplant',
    };
  } else {
    hints.artifacts = {
      status: 'pass',
      detailKey: 'evaluation.hints.artifactsNone',
    };
  }

  // ALARA Dose Optimization
  const unnecessaryGrid = EXTREMITY_NO_GRID_EXAMS.has(params.exam) && params.grid !== 'off';
  const dapHigh = metrics.dapUGym2 > MAX_DAP_BY_EXAM[params.exam];
  const alaraOk = !metrics.isConeCut && metrics.eiStatus !== 'over' && !unnecessaryGrid && !dapHigh;
  hints.alara = {
    status: alaraOk ? 'pass' : 'needsWork',
    detailKey: unnecessaryGrid
      ? 'evaluation.hints.alaraGridExtremity'
      : alaraOk
        ? 'evaluation.hints.alaraGood'
        : 'evaluation.hints.alaraReview',
    value: `${metrics.dapUGym2 < 10 ? metrics.dapUGym2.toFixed(1) : Math.round(metrics.dapUGym2)} µGy·m²`,
  };

  return hints;
}

/**
 * Computes checklist score excluding points marked 'na' (Not Applicable).
 * Unchecked points still count toward totalApplicable so partial checklists
 * do not artificially report 100%.
 */
export function computeEvaluationScore(
  statuses: Record<EvaluationPointId, EvaluationStatus>
): { passed: number; totalApplicable: number; percent: number } {
  let passed = 0;
  let totalApplicable = 0;

  for (const id of EVALUATION_POINT_IDS) {
    const status = statuses[id] ?? 'unchecked';
    if (status === 'na') continue;
    totalApplicable += 1;
    if (status === 'pass') passed += 1;
  }

  const percent = totalApplicable > 0 ? Math.round((passed / totalApplicable) * 100) : 0;
  return { passed, totalApplicable, percent };
}
