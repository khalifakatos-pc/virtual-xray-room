import { describe, expect, it } from 'vitest';
import { ar } from '../src/i18n/ar';
import { en } from '../src/i18n/en';
import { computeDoseMetrics } from '../src/physics/dosimetry';
import { evaluateScenario, SCENARIOS } from '../src/physics/scenarios';
import { generateSpectrum } from '../src/physics/spectrum';
import type { MachineParams } from '../src/types/lab';

function metricsFor(params: MachineParams) {
  return computeDoseMetrics(
    params,
    generateSpectrum(params.kvp, params.mas, params.addedFilterMm, 'high-frequency')
  );
}

function getByPath(obj: Record<string, unknown>, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in acc) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

describe('Clinical Scenarios (scenarios.ts)', () => {
  it('defines 5 unique scenarios whose keys exist in both ar and en dictionaries', () => {
    expect(SCENARIOS).toHaveLength(5);
    const ids = new Set(SCENARIOS.map((s) => s.id));
    expect(ids.size).toBe(5);

    for (const s of SCENARIOS) {
      expect(typeof getByPath(ar as unknown as Record<string, unknown>, s.titleKey)).toBe('string');
      expect(typeof getByPath(en as unknown as Record<string, unknown>, s.titleKey)).toBe('string');
      expect(typeof getByPath(ar as unknown as Record<string, unknown>, s.promptKey)).toBe('string');
      expect(typeof getByPath(en as unknown as Record<string, unknown>, s.promptKey)).toBe('string');
      expect(typeof getByPath(ar as unknown as Record<string, unknown>, s.patientNoteKey)).toBe('string');
      expect(typeof getByPath(en as unknown as Record<string, unknown>, s.patientNoteKey)).toBe('string');

      for (const c of s.criteria) {
        expect(typeof getByPath(ar as unknown as Record<string, unknown>, c.labelKey)).toBe('string');
        expect(typeof getByPath(en as unknown as Record<string, unknown>, c.labelKey)).toBe('string');
        expect(typeof getByPath(ar as unknown as Record<string, unknown>, c.feedbackKey)).toBe('string');
        expect(typeof getByPath(en as unknown as Record<string, unknown>, c.feedbackKey)).toBe('string');
      }
    }
  });

  it('scores 100 on idealParams with every criterion passing', () => {
    for (const s of SCENARIOS) {
      const ev = evaluateScenario(s, s.idealParams, metricsFor(s.idealParams));
      expect(ev.score, `scenario ${s.id} ideal score`).toBe(100);
      expect(ev.passed, `scenario ${s.id} ideal passed`).toBe(true);
      expect(ev.criteria.every((c) => c.passed)).toBe(true);
    }
  });

  it('scores below 70 on initialParams for every scenario', () => {
    for (const s of SCENARIOS) {
      const ev = evaluateScenario(s, s.initialParams, metricsFor(s.initialParams));
      expect(ev.score, `scenario ${s.id} initial score`).toBeLessThan(70);
      expect(ev.passed).toBe(false);
    }
  });

  it('flags exact failed criteria with feedback keys on grid-scatter and alara-sharpness', () => {
    const gridScenario = SCENARIOS.find((s) => s.id === 'grid-scatter')!;
    const gridOffParams: MachineParams = { ...gridScenario.idealParams, grid: 'off' };
    const gridEval = evaluateScenario(gridScenario, gridOffParams, metricsFor(gridOffParams));
    const gridCrit = gridEval.criteria.find((c) => c.id === 'grid')!;
    expect(gridCrit.passed).toBe(false);
    expect(gridCrit.feedbackKey.length).toBeGreaterThan(0);

    const alaraScenario = SCENARIOS.find((s) => s.id === 'alara-sharpness')!;
    const openColParams: MachineParams = {
      ...alaraScenario.idealParams,
      collimationWCm: 43,
      collimationHCm: 43,
    };
    const alaraEval = evaluateScenario(alaraScenario, openColParams, metricsFor(openColParams));
    const colCrit = alaraEval.criteria.find((c) => c.id === 'collimation')!;
    expect(colCrit.passed).toBe(false);
    expect(colCrit.feedbackKey.length).toBeGreaterThan(0);
  });
});
