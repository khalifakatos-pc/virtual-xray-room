import type { ExamId, MachineParams, PositioningGuide, ProjectionId } from '../types/lab';
import { EXAM_DEFAULTS, EXAM_PROJECTIONS } from '../store/useLabStore';

type GuideKey = `${ExamId}_${ProjectionId}`;

function makeGuide(
  exam: ExamId,
  projection: ProjectionId,
  overrideRecommended?: Partial<MachineParams>
): PositioningGuide {
  const key: GuideKey = `${exam}_${projection}`;
  const baseDefaults = EXAM_DEFAULTS[exam];
  const recommended: Partial<MachineParams> = {
    ...baseDefaults,
    exam,
    projection,
    ...overrideRecommended,
  };
  return {
    exam,
    projection,
    recommended,
    positionKey: `guides.items.${key}.position`,
    crKey: `guides.items.${key}.cr`,
    collimationKey: `guides.items.${key}.collimation`,
    respirationKey: `guides.items.${key}.respiration`,
    criteriaKeys: [
      `guides.items.${key}.criteria.c1`,
      `guides.items.${key}.criteria.c2`,
      `guides.items.${key}.criteria.c3`,
    ],
    commonErrorsKeys: [
      `guides.items.${key}.commonErrors.e1`,
      `guides.items.${key}.commonErrors.e2`,
    ],
  };
}

/**
 * Original educational positioning reference guides inspired by standard
 * radiographic practice (all 12 exams × supported projections = 19 entries).
 */
export const POSITIONING_GUIDES: PositioningGuide[] = [
  makeGuide('chest', 'PA'),
  makeGuide('chest', 'AP', { sidCm: 115, station: 'table' }),
  makeGuide('hand', 'PA'),
  makeGuide('knee', 'AP'),
  makeGuide('knee', 'LAT', { collimationWCm: 18, collimationHCm: 24, mas: 5.6 }),
  makeGuide('skull', 'AP'),
  makeGuide('skull', 'LAT', { kvp: 76, mas: 12, collimationWCm: 24, collimationHCm: 26 }),
  makeGuide('stepWedge', 'AP'),
  makeGuide('shoulder', 'AP'),
  makeGuide('elbow', 'AP'),
  makeGuide('elbow', 'LAT', { kvp: 54, mas: 3.6, collimationWCm: 18, collimationHCm: 20 }),
  makeGuide('ankle', 'AP'),
  makeGuide('ankle', 'LAT', { kvp: 56, mas: 4.0, collimationWCm: 18, collimationHCm: 22 }),
  makeGuide('pelvis', 'AP'),
  makeGuide('abdomen', 'AP'),
  makeGuide('cSpine', 'AP', { angleCCDeg: 15 }),
  makeGuide('cSpine', 'LAT', { sidCm: 180, kvp: 76, mas: 14, collimationWCm: 18, collimationHCm: 24 }),
  makeGuide('lSpine', 'AP'),
  makeGuide('lSpine', 'LAT', { kvp: 90, mas: 63, collimationWCm: 20, collimationHCm: 40 }),
];

const GUIDE_MAP = new Map<GuideKey, PositioningGuide>(
  POSITIONING_GUIDES.map((guide) => [`${guide.exam}_${guide.projection}`, guide])
);

export function getPositioningGuide(exam: ExamId, projection: ProjectionId): PositioningGuide {
  const exact = GUIDE_MAP.get(`${exam}_${projection}`);
  if (exact) return exact;
  const fallbackProj = EXAM_PROJECTIONS[exam][0];
  return GUIDE_MAP.get(`${exam}_${fallbackProj}`) ?? POSITIONING_GUIDES[0];
}
