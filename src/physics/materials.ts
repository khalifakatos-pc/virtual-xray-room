export type MaterialId =
  | 'air'
  | 'lung'
  | 'adipose'
  | 'softTissue'
  | 'bone'
  | 'aluminum'
  | 'titanium'
  | 'iodine'
  | 'barium'
  | 'lead';

export interface MaterialSpec {
  id: MaterialId;
  densityGcm3: number;
  energiesKeV: number[];
  muOverRho: number[];
  colorHex: string;
  kEdgeKeV?: number;
}

export const MATERIAL_IDS: readonly MaterialId[] = [
  'air',
  'lung',
  'adipose',
  'softTissue',
  'bone',
  'aluminum',
  'titanium',
  'iodine',
  'barium',
  'lead',
] as const;

export const MATERIAL_INDEX: Record<MaterialId, number> = {
  air: 0,
  lung: 1,
  adipose: 2,
  softTissue: 3,
  bone: 4,
  aluminum: 5,
  titanium: 6,
  iodine: 7,
  barium: 8,
  lead: 9,
};

export const NUM_MATERIALS = MATERIAL_IDS.length;

/**
 * Mass attenuation coefficients (μ/ρ, cm²/g) from NIST Standard Reference Database 126
 * (X-Ray Mass Attenuation Coefficients, 15–150 keV) with explicit K-edge bracket points
 * for high-Z elements (Iodine ~33.17 keV, Barium ~37.44 keV, Lead ~88.00 keV).
 */
export const MATERIALS: Record<MaterialId, MaterialSpec> = {
  air: {
    id: 'air',
    densityGcm3: 0.001205,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [1.614, 0.7779, 0.3538, 0.2485, 0.208, 0.1875, 0.1662, 0.1541, 0.1456, 0.1356],
    colorHex: '#94a3b8',
  },
  lung: {
    id: 'lung',
    densityGcm3: 0.26,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [1.679, 0.8112, 0.3712, 0.2643, 0.2233, 0.2026, 0.1806, 0.1678, 0.1586, 0.1479],
    colorHex: '#38bdf8',
  },
  adipose: {
    id: 'adipose',
    densityGcm3: 0.95,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [1.132, 0.5681, 0.2908, 0.2266, 0.2026, 0.1899, 0.1743, 0.1636, 0.1553, 0.1452],
    colorHex: '#facc15',
  },
  softTissue: {
    id: 'softTissue',
    densityGcm3: 1.04,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [1.622, 0.785, 0.3652, 0.2624, 0.2226, 0.2023, 0.1808, 0.1681, 0.159, 0.1483],
    colorHex: '#f472b6',
  },
  bone: {
    id: 'bone',
    densityGcm3: 1.92,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [9.032, 4.001, 1.331, 0.6655, 0.4242, 0.3148, 0.2229, 0.1855, 0.1665, 0.148],
    colorHex: '#e2e8f0',
  },
  aluminum: {
    id: 'aluminum',
    densityGcm3: 2.7,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [7.955, 3.441, 1.128, 0.5685, 0.3681, 0.2778, 0.2018, 0.1704, 0.1537, 0.1378],
    colorHex: '#a1a1aa',
  },
  titanium: {
    id: 'titanium',
    densityGcm3: 4.5,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [40.38, 17.5, 5.565, 2.517, 1.387, 0.8755, 0.453, 0.2951, 0.2215, 0.167],
    colorHex: '#22d3ee',
  },
  iodine: {
    id: 'iodine',
    densityGcm3: 4.93,
    energiesKeV: [15, 20, 30, 33.1, 33.2, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [56.25, 25.56, 8.532, 6.62, 35.82, 22.41, 12.32, 7.579, 3.51, 1.942, 1.21, 0.6963],
    colorHex: '#c084fc',
    kEdgeKeV: 33.17,
  },
  barium: {
    id: 'barium',
    densityGcm3: 3.51,
    energiesKeV: [15, 20, 30, 37.4, 37.5, 40, 50, 60, 80, 100, 120, 150],
    muOverRho: [68.4, 31.14, 10.42, 5.83, 29.55, 25.03, 13.81, 8.504, 3.961, 2.196, 1.367, 0.781],
    colorHex: '#34d399',
    kEdgeKeV: 37.44,
  },
  lead: {
    id: 'lead',
    densityGcm3: 11.35,
    energiesKeV: [15, 20, 30, 40, 50, 60, 80, 87.9, 88.1, 100, 120, 150],
    muOverRho: [111.6, 86.36, 30.32, 14.36, 8.041, 5.021, 2.419, 1.915, 7.232, 5.549, 3.504, 2.014],
    colorHex: '#fb923c',
    kEdgeKeV: 88.0,
  },
};

const MIN_ENERGY_KEV = 15;
const MAX_ENERGY_KEV = 150;

/**
 * Log-log interpolation of NIST mass attenuation coefficient μ/ρ (cm²/g),
 * clamped to the tabulated [15, 150] keV diagnostic range.
 */
export function getMassAttenuation(id: MaterialId, energyKeV: number): number {
  const spec = MATERIALS[id];
  const energies = spec.energiesKeV;
  const values = spec.muOverRho;
  const e = Math.min(MAX_ENERGY_KEV, Math.max(MIN_ENERGY_KEV, energyKeV));

  if (e <= energies[0]) return values[0];
  const last = energies.length - 1;
  if (e >= energies[last]) return values[last];

  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (energies[mid] <= e) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const e0 = energies[lo];
  const e1 = energies[hi];
  const y0 = values[lo];
  const y1 = values[hi];
  const t = (Math.log(e) - Math.log(e0)) / (Math.log(e1) - Math.log(e0));
  return Math.exp(Math.log(y0) + t * (Math.log(y1) - Math.log(y0)));
}

/**
 * Linear attenuation coefficient μ(E) = (μ/ρ)(E) · ρ in cm⁻¹.
 */
export function getLinearAttenuation(id: MaterialId, energyKeV: number): number {
  return getMassAttenuation(id, energyKeV) * MATERIALS[id].densityGcm3;
}
