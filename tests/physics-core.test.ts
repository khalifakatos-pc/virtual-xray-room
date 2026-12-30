import { describe, expect, it } from 'vitest';
import { computeDoseMetrics } from '../src/physics/dosimetry';
import { getLinearAttenuation, getMassAttenuation } from '../src/physics/materials';
import { generateSpectrum } from '../src/physics/spectrum';
import { DEFAULT_MACHINE_PARAMS } from '../src/store/useLabStore';
import type { MachineParams } from '../src/types/lab';

describe('NIST Materials (materials.ts)', () => {
  it('orders linear attenuation correctly at 60 keV', () => {
    const e = 60;
    expect(getLinearAttenuation('lead', e)).toBeGreaterThan(getLinearAttenuation('titanium', e));
    expect(getLinearAttenuation('titanium', e)).toBeGreaterThan(getLinearAttenuation('aluminum', e));
    expect(getLinearAttenuation('aluminum', e)).toBeGreaterThan(getLinearAttenuation('bone', e));
    expect(getLinearAttenuation('bone', e)).toBeGreaterThan(getLinearAttenuation('softTissue', e));
    expect(getLinearAttenuation('softTissue', e)).toBeGreaterThan(getLinearAttenuation('adipose', e));
    expect(getLinearAttenuation('adipose', e)).toBeGreaterThan(getLinearAttenuation('lung', e));
    expect(getLinearAttenuation('lung', e)).toBeGreaterThan(getLinearAttenuation('air', e));
  });

  it('captures sharp K-edge jumps for iodine, barium, and lead', () => {
    expect(getMassAttenuation('iodine', 33.3) / getMassAttenuation('iodine', 33.1)).toBeGreaterThan(4);
    expect(getMassAttenuation('barium', 37.6) / getMassAttenuation('barium', 37.3)).toBeGreaterThan(4);
    expect(getMassAttenuation('lead', 88.2) / getMassAttenuation('lead', 87.8)).toBeGreaterThan(3);
  });

  it('clamps energy lookups cleanly to [15, 150] keV', () => {
    expect(getMassAttenuation('softTissue', 1)).toBeCloseTo(getMassAttenuation('softTissue', 15), 6);
    expect(getMassAttenuation('softTissue', 500)).toBeCloseTo(getMassAttenuation('softTissue', 150), 6);
  });
});

describe('X-Ray Spectrum (spectrum.ts)', () => {
  it('omits tungsten characteristic K lines at or below 69.5 kVp', () => {
    const s60 = generateSpectrum(60, 10, 1.5);
    expect(s60.maxEnergyKeV).toBe(60);
    expect(s60.kAlphaFluence).toBe(0);
    expect(s60.kBetaFluence).toBe(0);
    expect(s60.bins.every((b) => b.energyKeV <= 60)).toBe(true);

    const sEdge = generateSpectrum(69.5, 10, 1.5);
    expect(sEdge.kAlphaFluence).toBe(0);
    expect(sEdge.kBetaFluence).toBe(0);
  });

  it('produces tungsten Kα and Kβ characteristic lines above 69.5 kVp', () => {
    const s100 = generateSpectrum(100, 10, 1.5);
    expect(s100.kAlphaFluence).toBeGreaterThan(0);
    expect(s100.kBetaFluence).toBeGreaterThan(0);
    expect(s100.kAlphaFluence).toBeGreaterThan(s100.kBetaFluence);
  });

  it('models beam hardening with added aluminum filtration', () => {
    const thin = generateSpectrum(80, 10, 1.0);
    const thick = generateSpectrum(80, 10, 5.0);
    expect(thick.meanEnergyKeV).toBeGreaterThan(thin.meanEnergyKeV);
    expect(thick.hvlMmAl).toBeGreaterThan(thin.hvlMmAl);
    expect(thick.totalFluence).toBeLessThan(thin.totalFluence);
  });

  it('yields realistic HVL at 80 kVp and 3.0 mm Al total filtration', () => {
    const s80 = generateSpectrum(80, 10, 1.5);
    expect(s80.hvlMmAl).toBeGreaterThanOrEqual(2.0);
    expect(s80.hvlMmAl).toBeLessThanOrEqual(4.5);
  });

  it('scales total fluence linearly with mAs and reduces single-phase output', () => {
    const s10 = generateSpectrum(90, 10, 1.5, 'high-frequency');
    const s20 = generateSpectrum(90, 20, 1.5, 'high-frequency');
    const sSingle = generateSpectrum(90, 10, 1.5, 'single-phase');
    expect(s20.totalFluence / s10.totalFluence).toBeCloseTo(2, 5);
    expect(sSingle.totalFluence / s10.totalFluence).toBeCloseTo(0.65, 5);
  });
});

describe('Dosimetry & Geometry (dosimetry.ts)', () => {
  it('doubles fluence, ESD, DAP, and EI when mAs doubles', () => {
    const p1: MachineParams = { ...DEFAULT_MACHINE_PARAMS, mas: 4 };
    const p2: MachineParams = { ...DEFAULT_MACHINE_PARAMS, mas: 8 };
    const s1 = generateSpectrum(p1.kvp, p1.mas, p1.addedFilterMm);
    const s2 = generateSpectrum(p2.kvp, p2.mas, p2.addedFilterMm);
    const m1 = computeDoseMetrics(p1, s1);
    const m2 = computeDoseMetrics(p2, s2);

    expect(s2.totalFluence / s1.totalFluence).toBeCloseTo(2, 5);
    expect(m2.esdMgy / m1.esdMgy).toBeCloseTo(2, 5);
    expect(m2.dapUGym2 / m1.dapUGym2).toBeCloseTo(2, 5);
    expect(m2.ei / m1.ei).toBeCloseTo(2, 5);
  });

  it('follows the inverse square law when doubling SID (accounting for SSD)', () => {
    const base: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      exam: 'hand',
      station: 'table',
      kvp: 60,
      mas: 4,
      oidCm: 0,
      sidCm: 100,
    };
    const far: MachineParams = { ...base, sidCm: 200 };
    const m1 = computeDoseMetrics(base, generateSpectrum(base.kvp, base.mas, base.addedFilterMm));
    const m2 = computeDoseMetrics(far, generateSpectrum(far.kvp, far.mas, far.addedFilterMm));

    const expectedRatio = Math.pow(m2.ssdCm / m1.ssdCm, 2);
    expect(m1.esdMgy / m2.esdMgy).toBeCloseTo(expectedRatio, 4);
    expect(m1.esdMgy / m2.esdMgy).toBeGreaterThan(3.5);
    expect(m1.esdMgy / m2.esdMgy).toBeLessThan(5.0);
  });

  it('drops DAP by 4x when halving collimation W and H while leaving ESD unchanged', () => {
    const wide: MachineParams = { ...DEFAULT_MACHINE_PARAMS, collimationWCm: 40, collimationHCm: 40 };
    const tight: MachineParams = { ...DEFAULT_MACHINE_PARAMS, collimationWCm: 20, collimationHCm: 20 };
    const spec = generateSpectrum(wide.kvp, wide.mas, wide.addedFilterMm);
    const mw = computeDoseMetrics(wide, spec);
    const mt = computeDoseMetrics(tight, spec);

    expect(mw.dapUGym2 / mt.dapUGym2).toBeCloseTo(4, 5);
    expect(mt.esdMgy).toBeCloseTo(mw.esdMgy, 6);
  });

  it('guards extreme OID >= SID inputs without NaN or Infinity', () => {
    const extreme: MachineParams = { ...DEFAULT_MACHINE_PARAMS, sidCm: 70, oidCm: 69 };
    const extremeOver: MachineParams = { ...DEFAULT_MACHINE_PARAMS, sidCm: 70, oidCm: 85 };
    const spec = generateSpectrum(extreme.kvp, extreme.mas, extreme.addedFilterMm);

    for (const p of [extreme, extremeOver]) {
      const m = computeDoseMetrics(p, spec);
      expect(Number.isFinite(m.sodCm) && m.sodCm >= 5).toBe(true);
      expect(Number.isFinite(m.ssdCm) && m.ssdCm >= 5).toBe(true);
      expect(Number.isFinite(m.magnification) && m.magnification > 0).toBe(true);
      expect(Number.isFinite(m.unsharpnessMm) && m.unsharpnessMm >= 0).toBe(true);
      expect(Number.isFinite(m.effectiveBlurPx) && m.effectiveBlurPx >= 0).toBe(true);
      expect(Number.isFinite(m.esdMgy) && m.esdMgy > 0).toBe(true);
      expect(Number.isFinite(m.dapUGym2) && m.dapUGym2 > 0).toBe(true);
      expect(Number.isFinite(m.ei) && m.ei >= 0).toBe(true);
    }
  });

  it('detects grid cutoff when tilted across grid lines and leaves off-grid unaffected', () => {
    const withGrid: MachineParams = { ...DEFAULT_MACHINE_PARAMS, grid: '12:1', angleMLDeg: 20 };
    const noGrid: MachineParams = { ...DEFAULT_MACHINE_PARAMS, grid: 'off', angleMLDeg: 20 };
    const spec = generateSpectrum(withGrid.kvp, withGrid.mas, withGrid.addedFilterMm);

    const mg = computeDoseMetrics(withGrid, spec);
    const mn = computeDoseMetrics(noGrid, spec);
    expect(mg.gridCutoffFactor).toBeLessThan(0.7);
    expect(mg.isGridCutoff).toBe(true);
    expect(mn.gridCutoffFactor).toBe(1);
    expect(mn.isGridCutoff).toBe(false);
  });

  it('detects off-detector cone-cut accurately', () => {
    const off: MachineParams = {
      ...DEFAULT_MACHINE_PARAMS,
      offsetXCm: 24,
      angleMLDeg: 22,
    };
    const m = computeDoseMetrics(off, generateSpectrum(off.kvp, off.mas, off.addedFilterMm));
    expect(m.coneCutRatio).toBeGreaterThan(0.1);
    expect(m.isConeCut).toBe(true);
  });
});
