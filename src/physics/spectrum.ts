import { getLinearAttenuation } from './materials';

export interface SpectrumBin {
  energyKeV: number;
  fluence: number;
}

export type GeneratorType = 'high-frequency' | 'single-phase';

export interface XRaySpectrum {
  bins: SpectrumBin[];
  unfilteredBins: SpectrumBin[];
  bands: SpectrumBin[];
  meanEnergyKeV: number;
  effectiveEnergyKeV: number;
  maxEnergyKeV: number;
  totalFluence: number;
  hvlMmAl: number;
  kAlphaFluence: number;
  kBetaFluence: number;
}

const INHERENT_FILTER_MM_AL = 1.5;
const TUNGSTEN_Z = 74;
const W_K_EDGE_KEV = 69.5;
const W_K_ALPHA_KEV = 59.3;
const W_K_BETA_KEV = 67.2;
const NUM_BANDS = 24;

/**
 * Extrapolated aluminum linear attenuation (cm⁻¹) below 15 keV so very soft
 * Bremsstrahlung photons are strongly absorbed by inherent/added filtration.
 */
function alMuCmInv(energyKeV: number): number {
  if (energyKeV >= 15) return getLinearAttenuation('aluminum', energyKeV);
  const clamped = Math.max(1, energyKeV);
  return getLinearAttenuation('aluminum', 15) * Math.pow(15 / clamped, 2.8);
}

/**
 * NIST mass energy-absorption coefficient proxy μ_en/ρ (cm²/g) for dry air (15–150 keV)
 * so HVL reflects clinical air-kerma half-value layer rather than raw unweighted photon energy.
 */
function airMassEnergyAbsorption(energyKeV: number): number {
  const e = Math.max(15, Math.min(150, energyKeV));
  // Fits NIST dry air μ_en/ρ within ~5% across 15–150 keV (photoelectric falloff + Compton floor)
  return 1.33 * Math.pow(15 / e, 2.85) + 0.024;
}

/**
 * Compute Half-Value Layer (mm Al) for a photon spectrum in air-kerma equivalent
 * using numeric bisection.
 */
export function computeHVL(bins: SpectrumBin[]): number {
  let baseKerma = 0;
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i];
    if (b.fluence <= 0) continue;
    baseKerma += b.fluence * b.energyKeV * airMassEnergyAbsorption(b.energyKeV);
  }
  if (baseKerma <= 0) return 0;

  const target = baseKerma * 0.5;
  let lo = 0;
  let hi = 30;

  const transmit = (thicknessMm: number): number => {
    const thicknessCm = thicknessMm * 0.1;
    let sum = 0;
    for (let i = 0; i < bins.length; i++) {
      const b = bins[i];
      if (b.fluence <= 0) continue;
      sum +=
        b.fluence *
        b.energyKeV *
        airMassEnergyAbsorption(b.energyKeV) *
        Math.exp(-alMuCmInv(b.energyKeV) * thicknessCm);
    }
    return sum;
  };

  while (transmit(hi) > target && hi < 200) {
    hi *= 2;
  }

  for (let iter = 0; iter < 40; iter++) {
    const mid = 0.5 * (lo + hi);
    if (transmit(mid) > target) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return 0.5 * (lo + hi);
}

/**
 * Invert Aluminum μ(E) = ln(2) / HVL(cm) via bisection to yield effective energy (keV).
 */
function computeEffectiveEnergy(hvlMmAl: number, maxEnergyKeV: number): number {
  if (hvlMmAl <= 0) return 15;
  const targetMu = Math.LN2 / (hvlMmAl * 0.1);
  let lo = 15;
  let hi = Math.min(150, Math.max(15, maxEnergyKeV));

  if (targetMu >= getLinearAttenuation('aluminum', lo)) return lo;
  if (targetMu <= getLinearAttenuation('aluminum', hi)) return hi;

  for (let iter = 0; iter < 32; iter++) {
    const mid = 0.5 * (lo + hi);
    if (getLinearAttenuation('aluminum', mid) > targetMu) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return 0.5 * (lo + hi);
}

/**
 * Generate a 1 keV-binned polychromatic tungsten-target X-ray spectrum
 * (educational Kramers Bremsstrahlung + self-filtration + Kα/Kβ lines + Al filtration)
 * along with 24 energy-weighted bands for fast Beer-Lambert ray-casting.
 */
export function generateSpectrum(
  kvp: number,
  mas: number,
  addedFilterMm: number,
  generator: GeneratorType = 'high-frequency'
): XRaySpectrum {
  const safeKvp = Math.min(150, Math.max(40, Number.isFinite(kvp) ? kvp : 80));
  const safeMas = Math.min(400, Math.max(0.5, Number.isFinite(mas) ? mas : 10));
  const safeFilterMm = Math.min(6, Math.max(0, Number.isFinite(addedFilterMm) ? addedFilterMm : 1.5));
  const maxEnergyKeV = Math.round(safeKvp);

  const generatorFactor = generator === 'single-phase' ? 0.65 : 1.0;
  const totalFilterCm = (INHERENT_FILTER_MM_AL + safeFilterMm) * 0.1;
  // Normalize Kramers amplitude so fluence values sit in intuitive educational scale.
  const baseScale = 0.015 * safeMas * generatorFactor;

  const unfilteredBins: SpectrumBin[] = [];
  const bins: SpectrumBin[] = [];

  let totalFluence = 0;
  let weightedEnergySum = 0;
  let kAlphaFluence = 0;
  let kBetaFluence = 0;

  // Bremsstrahlung continuum from 1 keV up to maxEnergyKeV
  for (let e = 1; e <= maxEnergyKeV; e++) {
    const kramers = e < maxEnergyKeV ? TUNGSTEN_Z * ((maxEnergyKeV - e) / e) : 0;
    // Target self-filtration approximation (tungsten anode heel self-absorption)
    const selfFilter = Math.exp(-0.08 * Math.pow(20 / e, 2.3));
    const unfilt = baseScale * kramers * selfFilter;
    const filt = unfilt * Math.exp(-alMuCmInv(e) * totalFilterCm);

    unfilteredBins.push({ energyKeV: e, fluence: unfilt });
    bins.push({ energyKeV: e, fluence: filt });
  }

  // Tungsten characteristic lines strictly above K-edge (69.5 keV)
  if (safeKvp > W_K_EDGE_KEV) {
    const overVoltage = safeKvp - W_K_EDGE_KEV;
    const charStrength = baseScale * 0.62 * Math.pow(overVoltage, 1.65);
    const rawAlpha = charStrength;
    const rawBeta = charStrength * 0.28;

    const alphaIdx = Math.round(W_K_ALPHA_KEV) - 1;
    const betaIdx = Math.round(W_K_BETA_KEV) - 1;

    if (alphaIdx >= 0 && alphaIdx < bins.length) {
      const filtAlpha = rawAlpha * Math.exp(-alMuCmInv(W_K_ALPHA_KEV) * totalFilterCm);
      unfilteredBins[alphaIdx].fluence += rawAlpha;
      bins[alphaIdx].fluence += filtAlpha;
      kAlphaFluence = filtAlpha;
    }

    if (betaIdx >= 0 && betaIdx < bins.length) {
      const filtBeta = rawBeta * Math.exp(-alMuCmInv(W_K_BETA_KEV) * totalFilterCm);
      unfilteredBins[betaIdx].fluence += rawBeta;
      bins[betaIdx].fluence += filtBeta;
      kBetaFluence = filtBeta;
    }
  }

  for (let i = 0; i < bins.length; i++) {
    totalFluence += bins[i].fluence;
    weightedEnergySum += bins[i].energyKeV * bins[i].fluence;
  }

  const meanEnergyKeV = totalFluence > 0 ? weightedEnergySum / totalFluence : 0;
  const hvlMmAl = computeHVL(bins);
  const effectiveEnergyKeV = computeEffectiveEnergy(hvlMmAl, maxEnergyKeV);

  // Compress bins >= 15 keV into 24 energy-weighted bands preserving K-edge fidelity
  const minBandE = 15;
  const span = Math.max(1, maxEnergyKeV - minBandE);
  const step = span / NUM_BANDS;
  const bands: SpectrumBin[] = [];

  for (let b = 0; b < NUM_BANDS; b++) {
    const eLow = minBandE + b * step;
    const eHigh = b === NUM_BANDS - 1 ? maxEnergyKeV + 0.001 : minBandE + (b + 1) * step;
    let sumF = 0;
    let sumEF = 0;
    for (let i = Math.max(0, Math.floor(eLow) - 1); i < bins.length; i++) {
      const bin = bins[i];
      if (bin.energyKeV < eLow) continue;
      if (bin.energyKeV >= eHigh) break;
      sumF += bin.fluence;
      sumEF += bin.energyKeV * bin.fluence;
    }
    if (sumF > 0) {
      bands.push({ energyKeV: sumEF / sumF, fluence: sumF });
    }
  }

  return {
    bins,
    unfilteredBins,
    bands,
    meanEnergyKeV,
    effectiveEnergyKeV,
    maxEnergyKeV,
    totalFluence,
    hvlMmAl,
    kAlphaFluence,
    kBetaFluence,
  };
}
