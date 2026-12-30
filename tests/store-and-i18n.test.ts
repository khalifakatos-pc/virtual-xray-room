import { beforeEach, describe, expect, it } from 'vitest';
import {
  EXAM_DEFAULTS,
  EXAM_PROJECTIONS,
  clampMachineParams,
  useLabStore,
} from '../src/store/useLabStore';
import { ar, en, getDictionary } from '../src/i18n';
import { POSITIONING_GUIDES, getPositioningGuide } from '../src/physics/positioningGuides';
import {
  EVALUATION_POINT_IDS,
  computeEvaluationScore,
  getAutoHintsForSimulation,
} from '../src/physics/imageEvaluation';
import { shouldRegisterServiceWorker } from '../src/utils/registerSW';
import type { CaptureSlot, DoseMetrics, EvaluationStatus, ExamId, MachineParams } from '../src/types/lab';

function collectLeafKeyPaths(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const paths: string[] = [];
  for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
    const next = prefix ? `${prefix}.${key}` : key;
    paths.push(...collectLeafKeyPaths((obj as Record<string, unknown>)[key], next));
  }
  return paths;
}

function makeCapture(id: string, params: MachineParams): CaptureSlot {
  const metrics: DoseMetrics = {
    esdMgy: 0.15,
    dapUGym2: 20,
    ei: 300,
    eiStatus: 'optimal',
    magnification: 1.05,
    unsharpnessMm: 0.1,
    effectiveBlurPx: 0.3,
    ssdCm: 150,
    sodCm: 175,
    fieldWidthCm: 35,
    fieldHeightCm: 40,
    hvlMmAl: 3.4,
    gridCutoffFactor: 1,
    coneCutRatio: 0,
    isGridCutoff: false,
    isConeCut: false,
  };
  return {
    id,
    label: `Shot ${id}`,
    params: { ...params },
    metrics,
    width: 4,
    height: 4,
    normalized: new Float32Array(16),
    rawDose: new Float32Array(16),
    saturatedMask: new Uint8Array(16),
    starvedMask: new Uint8Array(16),
    windowWidth: 1,
    windowLevel: 0.5,
    inverted: false,
    timestamp: Date.now(),
  };
}

describe('store defaults, clamping, projections, and captures', () => {
  beforeEach(() => {
    useLabStore.setState({
      params: clampMachineParams({
        ...EXAM_DEFAULTS.chest,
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
      }),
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
    });
  });

  it('starts with clinical Chest PA Arabic defaults', () => {
    const state = useLabStore.getState();
    expect(state.language).toBe('ar');
    expect(state.audioEnabled).toBe(false);
    expect(state.dragMode).toBe('orbit');
    expect(state.params.exam).toBe('chest');
    expect(state.params.projection).toBe('PA');
    expect(state.params.station).toBe('bucky');
    expect(state.params.sidCm).toBe(180);
    expect(state.params.kvp).toBe(115);
    expect(state.params.mas).toBe(3.2);
    expect(state.params.grid).toBe('8:1');
    expect(state.params.displayMode).toBe('fixed');
    expect(state.params.blurScale).toBe('educational');
  });

  it('clamps all machine parameter bounds strictly', () => {
    const base = useLabStore.getState().params;
    const clampedHigh = clampMachineParams({
      ...base,
      kvp: 240,
      mas: 900,
      sidCm: 350,
      oidCm: 80,
      offsetXCm: 99,
      offsetYCm: 50,
      angleCCDeg: 90,
      angleMLDeg: 60,
      collimationWCm: 80,
      collimationHCm: 120,
      addedFilterMm: 12,
    });

    expect(clampedHigh.kvp).toBe(150);
    expect(clampedHigh.mas).toBe(400);
    expect(clampedHigh.sidCm).toBe(200);
    expect(clampedHigh.oidCm).toBe(40);
    expect(clampedHigh.offsetXCm).toBe(25);
    expect(clampedHigh.offsetYCm).toBe(25);
    expect(clampedHigh.angleCCDeg).toBe(45);
    expect(clampedHigh.angleMLDeg).toBe(25);
    expect(clampedHigh.collimationWCm).toBe(43);
    expect(clampedHigh.collimationHCm).toBe(43);
    expect(clampedHigh.addedFilterMm).toBe(6);

    const clampedLow = clampMachineParams({
      ...base,
      kvp: 10,
      mas: 0.05,
      sidCm: 30,
      oidCm: -10,
      offsetXCm: -99,
      offsetYCm: -50,
      angleCCDeg: -90,
      angleMLDeg: -60,
      collimationWCm: 1,
      collimationHCm: 2,
      addedFilterMm: 0.1,
    });

    expect(clampedLow.kvp).toBe(40);
    expect(clampedLow.mas).toBe(0.5);
    expect(clampedLow.sidCm).toBe(70);
    expect(clampedLow.oidCm).toBe(0);
    expect(clampedLow.offsetXCm).toBe(-25);
    expect(clampedLow.offsetYCm).toBe(-25);
    expect(clampedLow.angleCCDeg).toBe(-45);
    expect(clampedLow.angleMLDeg).toBe(-25);
    expect(clampedLow.collimationWCm).toBe(5);
    expect(clampedLow.collimationHCm).toBe(5);
    expect(clampedLow.addedFilterMm).toBe(1);
  });

  it('prevents OID from exceeding min(40, sidCm - 15)', () => {
    const base = useLabStore.getState().params;
    const clamped = clampMachineParams({ ...base, sidCm: 70, oidCm: 65 });
    expect(clamped.sidCm).toBe(70);
    expect(clamped.oidCm).toBe(40);
    expect(clamped.sidCm - clamped.oidCm).toBeGreaterThanOrEqual(15);
  });

  it('enforces valid projections per exam', () => {
    expect(EXAM_PROJECTIONS.hand).toEqual(['PA']);
    expect(EXAM_PROJECTIONS.chest).toEqual(['PA', 'AP']);
    expect(EXAM_PROJECTIONS.knee).toEqual(['AP', 'LAT']);
    expect(EXAM_PROJECTIONS.skull).toEqual(['AP', 'LAT']);
    expect(EXAM_PROJECTIONS.stepWedge).toEqual(['AP']);

    useLabStore.getState().setExam('hand');
    expect(useLabStore.getState().params.station).toBe('table');
    expect(useLabStore.getState().params.sidCm).toBe(100);
    expect(useLabStore.getState().params.projection).toBe('PA');

    useLabStore.getState().setProjection('LAT');
    expect(useLabStore.getState().params.projection).toBe('PA');

    useLabStore.getState().setExam('chest');
    expect(useLabStore.getState().params.station).toBe('bucky');
    expect(useLabStore.getState().params.sidCm).toBe(180);
    expect(useLabStore.getState().params.projection).toBe('PA');

    useLabStore.getState().setProjection('AP');
    expect(useLabStore.getState().params.projection).toBe('AP');
  });

  it('supports autoCenterTube, resetExam, and UI state toggles', () => {
    const store = useLabStore.getState();
    store.updateParams({ offsetXCm: 12, offsetYCm: -8, angleCCDeg: 15, angleMLDeg: -10 });
    store.autoCenterTube();
    const centered = useLabStore.getState().params;
    expect(centered.offsetXCm).toBe(0);
    expect(centered.offsetYCm).toBe(0);
    expect(centered.angleCCDeg).toBe(0);
    expect(centered.angleMLDeg).toBe(0);

    store.updateParams({ kvp: 90, mas: 20 });
    store.resetExam();
    expect(useLabStore.getState().params.kvp).toBe(115);
    expect(useLabStore.getState().params.mas).toBe(3.2);

    store.toggleProjectorMode();
    store.toggleAudio();
    store.setDragMode('tube');
    store.setCameraPreset('beamEye');
    store.setSelectedTubePart('anode');
    store.setMode('tube');
    store.setLanguage('en');

    const updated = useLabStore.getState();
    expect(updated.projectorMode).toBe(true);
    expect(updated.audioEnabled).toBe(true);
    expect(updated.dragMode).toBe('tube');
    expect(updated.cameraPreset).toBe('beamEye');
    expect(updated.selectedTubePart).toBe('anode');
    expect(updated.mode).toBe('tube');
    expect(updated.language).toBe('en');
  });

  it('keeps at most 4 capture slots using FIFO eviction', () => {
    const store = useLabStore.getState();
    const base = store.params;
    store.addCapture(makeCapture('1', base));
    store.addCapture(makeCapture('2', base));
    store.addCapture(makeCapture('3', base));
    store.addCapture(makeCapture('4', base));
    store.setCompareSlots(['1', '4']);
    store.addCapture(makeCapture('5', base));

    const state = useLabStore.getState();
    expect(state.captures.map((c) => c.id)).toEqual(['2', '3', '4', '5']);
    expect(state.activeSlotId).toBe('5');
    expect(state.compareSlots).toEqual([null, '4']);

    store.updateSlotWindow('5', 0.8, 0.42);
    store.toggleSlotInvert('5');
    const slot5 = useLabStore.getState().captures.find((c) => c.id === '5');
    expect(slot5?.windowWidth).toBe(0.8);
    expect(slot5?.windowLevel).toBe(0.42);
    expect(slot5?.inverted).toBe(true);
  });
});

describe('bilingual i18n parity', () => {
  it('has identical deep key structure between ar and en dictionaries', () => {
    const arKeys = collectLeafKeyPaths(ar);
    const enKeys = collectLeafKeyPaths(en);
    expect(arKeys).toEqual(enKeys);
    expect(getDictionary('ar')).toBe(ar);
    expect(getDictionary('en')).toBe(en);
  });

  it('covers all 10 tube parts, 12 exams, 3 projections, 5 modes, and 5 scenarios', () => {
    expect(Object.keys(ar.tube.parts)).toHaveLength(10);
    expect(Object.keys(ar.exams)).toHaveLength(12);
    expect(Object.keys(ar.modes)).toEqual(['room', 'tube', 'physics', 'scenarios', 'dicom']);
    expect(Object.keys(ar.projections)).toEqual(['PA', 'AP', 'LAT']);
    expect(Object.keys(ar.scenarios.items)).toEqual([
      'chest-pa',
      'hand-pa',
      'knee-implant',
      'grid-scatter',
      'alara-sharpness',
    ]);
  });

  it('provides positioning guides for every exam × projection with valid AR/EN keys', () => {
    const getPath = (obj: unknown, path: string): unknown =>
      path.split('.').reduce<unknown>((acc, key) => {
        if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
          return (acc as Record<string, unknown>)[key];
        }
        return undefined;
      }, obj);

    const expectedPairs: string[] = [];
    for (const exam of Object.keys(EXAM_PROJECTIONS) as ExamId[]) {
      for (const proj of EXAM_PROJECTIONS[exam]) {
        expectedPairs.push(`${exam}_${proj}`);
        const guide = getPositioningGuide(exam, proj);
        expect(guide.exam).toBe(exam);
        expect(guide.projection).toBe(proj);
        for (const key of [
          guide.positionKey,
          guide.crKey,
          guide.collimationKey,
          guide.respirationKey,
          ...guide.criteriaKeys,
          ...guide.commonErrorsKeys,
        ]) {
          expect(typeof getPath(ar, key)).toBe('string');
          expect(typeof getPath(en, key)).toBe('string');
        }
      }
    }
    expect(POSITIONING_GUIDES).toHaveLength(expectedPairs.length);
  });
});

describe('10-point image evaluation helpers', () => {
  it('computes score excluding N/A points while counting unchecked against total', () => {
    const statuses = Object.fromEntries(
      EVALUATION_POINT_IDS.map((id) => [id, 'unchecked' as EvaluationStatus])
    ) as Record<(typeof EVALUATION_POINT_IDS)[number], EvaluationStatus>;

    statuses.identification = 'pass';
    statuses.projection = 'pass';
    statuses.artifacts = 'na';
    statuses.anatomy = 'na';

    const score = computeEvaluationScore(statuses);
    expect(score).toEqual({ passed: 2, totalApplicable: 8, percent: 25 });
  });

  it('generates objective simulation auto-hints for optimal and cone-cut/cutoff cases', () => {
    const base = useLabStore.getState().params;
    const goodMetrics: DoseMetrics = {
      esdMgy: 0.15,
      dapUGym2: 20,
      ei: 300,
      eiStatus: 'optimal',
      magnification: 1.03,
      unsharpnessMm: 0.04,
      effectiveBlurPx: 0.2,
      ssdCm: 155,
      sodCm: 175,
      fieldWidthCm: 35,
      fieldHeightCm: 40,
      hvlMmAl: 3.4,
      gridCutoffFactor: 1,
      coneCutRatio: 0,
      isGridCutoff: false,
      isConeCut: false,
    };

    const goodHints = getAutoHintsForSimulation(base, goodMetrics);
    expect(goodHints.exposure?.status).toBe('pass');
    expect(goodHints.collimation?.status).toBe('pass');
    expect(goodHints.centering?.status).toBe('pass');
    expect(goodHints.sharpness?.status).toBe('pass');
    expect(goodHints.artifacts?.status).toBe('pass');
    expect(goodHints.alara?.status).toBe('pass');

    const badHints = getAutoHintsForSimulation(
      { ...base, offsetXCm: 20, angleMLDeg: 18 },
      {
        ...goodMetrics,
        ei: 800,
        eiStatus: 'over',
        unsharpnessMm: 0.35,
        coneCutRatio: 0.25,
        isConeCut: true,
        isGridCutoff: true,
        gridCutoffFactor: 0.55,
      }
    );
    expect(badHints.exposure?.status).toBe('needsWork');
    expect(badHints.collimation?.status).toBe('needsWork');
    expect(badHints.centering?.status).toBe('needsWork');
    expect(badHints.sharpness?.status).toBe('needsWork');
    expect(badHints.artifacts?.status).toBe('needsWork');
    expect(badHints.alara?.status).toBe('needsWork');
  });
});

describe('service worker registration guard', () => {
  it('allows only https, localhost, and 127.0.0.1', () => {
    expect(shouldRegisterServiceWorker({ protocol: 'https:', hostname: 'example.github.io' })).toBe(true);
    expect(shouldRegisterServiceWorker({ protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(shouldRegisterServiceWorker({ protocol: 'http:', hostname: '127.0.0.1' })).toBe(true);
    expect(shouldRegisterServiceWorker({ protocol: 'http:', hostname: '192.168.1.10' })).toBe(false);
    expect(shouldRegisterServiceWorker({ protocol: 'file:', hostname: '' })).toBe(false);
  });
});
