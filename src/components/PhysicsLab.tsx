import { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Layers,
  Maximize2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { computeDoseMetrics } from '../physics/dosimetry';
import {
  MATERIAL_IDS,
  MATERIALS,
  getLinearAttenuation,
  getMassAttenuation,
  type MaterialId,
} from '../physics/materials';
import { generateSpectrum, type GeneratorType } from '../physics/spectrum';
import { useLabStore } from '../store/useLabStore';

const MAS_MIN = 0.5;
const MAS_MAX = 400;
const MAS_LOG_MIN = Math.log10(MAS_MIN);
const MAS_LOG_MAX = Math.log10(MAS_MAX);

function masToSlider(mas: number): number {
  const clamped = Math.max(MAS_MIN, Math.min(MAS_MAX, mas));
  return ((Math.log10(clamped) - MAS_LOG_MIN) / (MAS_LOG_MAX - MAS_LOG_MIN)) * 100;
}

function sliderToMas(sliderVal: number): number {
  const t = Math.max(0, Math.min(1, sliderVal / 100));
  const raw = Math.pow(10, MAS_LOG_MIN + t * (MAS_LOG_MAX - MAS_LOG_MIN));
  if (raw < 10) return Math.round(raw * 10) / 10;
  if (raw < 100) return Math.round(raw);
  return Math.round(raw / 5) * 5;
}

const DEFAULT_VISIBLE_MATERIALS: MaterialId[] = [
  'softTissue',
  'bone',
  'aluminum',
  'iodine',
  'lead',
];

const MM_UNIT_MATERIALS = new Set<MaterialId>([
  'aluminum',
  'titanium',
  'iodine',
  'barium',
  'lead',
]);

// Build energy grid capturing smooth curves plus sharp K-edge steps
const ATTENUATION_ENERGIES: number[] = (() => {
  const pts = new Set<number>();
  for (let e = 15; e <= 150; e += 3) pts.add(e);
  for (const id of MATERIAL_IDS) {
    for (const e of MATERIALS[id].energiesKeV) pts.add(e);
  }
  return Array.from(pts).sort((a, b) => a - b);
})();

const MU_MIN = 0.08;
const MU_MAX = 200;
const LOG_MU_MIN = Math.log10(MU_MIN);
const LOG_MU_MAX = Math.log10(MU_MAX);

export function PhysicsLab() {
  const language = useLabStore((s) => s.language);
  const params = useLabStore((s) => s.params);
  const updateParams = useLabStore((s) => s.updateParams);

  const dict = getDictionary(language);

  const [generator, setGenerator] = useState<GeneratorType>('high-frequency');
  const [visibleMaterials, setVisibleMaterials] = useState<Set<MaterialId>>(
    () => new Set(DEFAULT_VISIBLE_MATERIALS)
  );
  const [slabMaterial, setSlabMaterial] = useState<MaterialId>('bone');
  const [slabThickness, setSlabThickness] = useState<number>(4);

  const spectrum = useMemo(
    () => generateSpectrum(params.kvp, params.mas, params.addedFilterMm, generator),
    [params.kvp, params.mas, params.addedFilterMm, generator]
  );

  const currentMetrics = useMemo(
    () => computeDoseMetrics(params, spectrum),
    [params, spectrum]
  );

  // 15% Rule projection
  const rule15NextKvp = Math.min(150, Math.round(params.kvp * 1.15));
  const rule15RawMas = Math.max(0.5, params.mas * 0.5);
  const rule15NextMas =
    rule15RawMas < 10 ? Math.round(rule15RawMas * 10) / 10 : Math.round(rule15RawMas);
  const rule15CanApply = params.kvp < 145;

  const rule15AfterParams = useMemo(
    () => ({ ...params, kvp: rule15NextKvp, mas: rule15NextMas }),
    [params, rule15NextKvp, rule15NextMas]
  );
  const rule15AfterSpectrum = useMemo(
    () => generateSpectrum(rule15NextKvp, rule15NextMas, params.addedFilterMm, generator),
    [rule15NextKvp, rule15NextMas, params.addedFilterMm, generator]
  );
  const rule15AfterMetrics = useMemo(
    () => computeDoseMetrics(rule15AfterParams, rule15AfterSpectrum),
    [rule15AfterParams, rule15AfterSpectrum]
  );

  const toggleMaterial = (id: MaterialId) => {
    setVisibleMaterials((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Spectrum SVG coordinates
  const specW = 600;
  const specH = 240;
  const specPad = { left: 44, right: 18, top: 22, bottom: 32 };
  const specPlotW = specW - specPad.left - specPad.right;
  const specPlotH = specH - specPad.top - specPad.bottom;
  const maxSpecEnergy = 155;

  const specMaxFluence = useMemo(() => {
    let maxVal = 0.0001;
    for (const b of spectrum.unfilteredBins) if (b.fluence > maxVal) maxVal = b.fluence;
    for (const b of spectrum.bins) if (b.fluence > maxVal) maxVal = b.fluence;
    return maxVal * 1.12;
  }, [spectrum]);

  const sx = (keV: number) => specPad.left + (Math.min(maxSpecEnergy, Math.max(0, keV)) / maxSpecEnergy) * specPlotW;
  const sy = (fluence: number) => specPad.top + specPlotH - Math.min(1, Math.max(0, fluence / specMaxFluence)) * specPlotH;

  const buildSpecPath = (bins: typeof spectrum.bins, closeFill: boolean): string => {
    if (bins.length === 0) return '';
    let d = `M ${sx(bins[0].energyKeV).toFixed(1)} ${sy(bins[0].fluence).toFixed(1)}`;
    for (let i = 1; i < bins.length; i++) {
      d += ` L ${sx(bins[i].energyKeV).toFixed(1)} ${sy(bins[i].fluence).toFixed(1)}`;
    }
    if (closeFill) {
      const last = bins[bins.length - 1];
      d += ` L ${sx(last.energyKeV).toFixed(1)} ${sy(0).toFixed(1)} L ${sx(bins[0].energyKeV).toFixed(1)} ${sy(0).toFixed(1)} Z`;
    }
    return d;
  };

  // Attenuation SVG coordinates
  const attW = 600;
  const attH = 260;
  const attPad = { left: 48, right: 18, top: 22, bottom: 34 };
  const attPlotW = attW - attPad.left - attPad.right;
  const attPlotH = attH - attPad.top - attPad.bottom;

  const ax = (keV: number) => attPad.left + ((keV - 15) / (150 - 15)) * attPlotW;
  const ay = (muRho: number) => {
    const clamped = Math.max(MU_MIN, Math.min(MU_MAX, muRho));
    const norm = (Math.log10(clamped) - LOG_MU_MIN) / (LOG_MU_MAX - LOG_MU_MIN);
    return attPad.top + attPlotH - norm * attPlotH;
  };

  // Beer-Lambert polychromatic transmission
  const slabIsMm = MM_UNIT_MATERIALS.has(slabMaterial);
  const effectiveThicknessCm = slabIsMm ? slabThickness * 0.1 : slabThickness;
  const transmissionFraction = useMemo(() => {
    let incident = 0;
    let transmitted = 0;
    for (const band of spectrum.bands) {
      if (band.fluence <= 0) continue;
      const weight = band.fluence * band.energyKeV;
      incident += weight;
      const mu = getLinearAttenuation(slabMaterial, band.energyKeV);
      transmitted += weight * Math.exp(-mu * effectiveThicknessCm);
    }
    if (incident <= 0) return 0;
    return Math.max(0, Math.min(1, transmitted / incident));
  }, [spectrum.bands, slabMaterial, effectiveThicknessCm]);

  const transmissionPct = transmissionFraction * 100;
  const muAtEff = getLinearAttenuation(slabMaterial, spectrum.effectiveEnergyKeV);
  const opticalDensity = transmissionFraction > 1e-6 ? -Math.log10(transmissionFraction) : 6;

  // Inverse Square Law
  const refSid = 100;
  const relIntensity = Math.pow(refSid / Math.max(10, params.sidCm), 2);
  const relArea = Math.pow(params.sidCm / refSid, 2);
  const masDisplay = params.mas < 10 ? params.mas.toFixed(1) : Math.round(params.mas).toString();
  const hasTungstenLines = params.kvp > 69.5;

  return (
    <div className="clinical-scroll h-full w-full overflow-y-auto overflow-x-hidden p-3 lg:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header & Live Technique Strip */}
        <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 lg:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true" />
              <h2 className="truncate text-base font-semibold text-slate-100 lg:text-lg">
                {dict.physics.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/80 p-1">
              {(['high-frequency', 'single-phase'] as const).map((g) => {
                const active = generator === g;
                const primaryLabel =
                  g === 'high-frequency'
                    ? language === 'ar'
                      ? 'تردد عالٍ'
                      : 'High-Frequency'
                    : language === 'ar'
                      ? 'أحادي الطور'
                      : 'Single-Phase';
                const techTag = g === 'high-frequency' ? '(HF)' : '(1-Phase)';
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenerator(g)}
                    aria-pressed={active}
                    className={`flex min-h-8 flex-wrap items-center justify-center gap-x-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className="whitespace-nowrap">{primaryLabel}</span>
                    {language === 'ar' && (
                      <span dir="ltr" className="ltr-unit whitespace-nowrap text-[10px] opacity-80">
                        {techTag}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{dict.controls.kvp}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                  {params.kvp} {dict.metrics.units.kVp}
                </span>
              </div>
              <input
                type="range"
                min={40}
                max={150}
                step={1}
                value={params.kvp}
                onChange={(e) => updateParams({ kvp: Number(e.target.value) })}
                className="clinical-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{dict.controls.mas}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                  {masDisplay} {dict.metrics.units.mAs}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={masToSlider(params.mas)}
                onChange={(e) => updateParams({ mas: sliderToMas(Number(e.target.value)) })}
                className="clinical-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{dict.controls.addedFilter}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                  {params.addedFilterMm.toFixed(1)} {dict.metrics.units.mmAl}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={6}
                step={0.5}
                value={params.addedFilterMm}
                onChange={(e) => updateParams({ addedFilterMm: Number(e.target.value) })}
                className="clinical-slider w-full"
              />
            </label>
          </div>
        </section>

        {/* Primary Charts Grid */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* 1. X-Ray Spectrum Plot */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 lg:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{dict.physics.spectrumTitle}</h3>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1.5 text-amber-300">
                  <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-400" />
                  {dict.physics.unfiltered}
                </span>
                <span className="flex items-center gap-1.5 text-cyan-300">
                  <span className="h-2 w-4 rounded-sm bg-cyan-400/50 ring-1 ring-cyan-300" />
                  {dict.physics.filtered}
                </span>
              </div>
            </div>

            <div dir="ltr" className="w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/95 p-1">
              <svg viewBox={`0 0 ${specW} ${specH}`} className="h-auto w-full" role="img" aria-label={dict.physics.spectrumTitle}>
                <defs>
                  <linearGradient id="spec-filtered-fill" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.03" />
                  </linearGradient>
                </defs>

                {/* Gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = specPad.top + specPlotH * (1 - frac);
                  return (
                    <line
                      key={frac}
                      x1={specPad.left}
                      y1={y}
                      x2={specW - specPad.right}
                      y2={y}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                  );
                })}
                {[0, 30, 60, 90, 120, 150].map((keV) => (
                  <g key={keV}>
                    <line
                      x1={sx(keV)}
                      y1={specPad.top}
                      x2={sx(keV)}
                      y2={specPad.top + specPlotH}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <text
                      x={sx(keV)}
                      y={specH - 10}
                      textAnchor="middle"
                      fill="#94a3b8"
                      fontSize="10"
                    >
                      {keV}
                    </text>
                  </g>
                ))}
                <text x={specW - specPad.right} y={specH - 2} textAnchor="end" fill="#64748b" fontSize="9">
                  keV
                </text>
                <text
                  x={12}
                  y={specPad.top + specPlotH / 2}
                  transform={`rotate(-90 12 ${specPad.top + specPlotH / 2})`}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="9"
                >
                  Relative fluence
                </text>

                {/* Unfiltered curve */}
                <path
                  d={buildSpecPath(spectrum.unfilteredBins, false)}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                  opacity="0.85"
                />

                {/* Filtered curve */}
                <path d={buildSpecPath(spectrum.bins, true)} fill="url(#spec-filtered-fill)" />
                <path
                  d={buildSpecPath(spectrum.bins, false)}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="2.2"
                />

                {/* Tungsten characteristic lines when kVp > 69.5 */}
                {hasTungstenLines && (
                  <>
                    <line
                      x1={sx(59.3)}
                      y1={specPad.top}
                      x2={sx(59.3)}
                      y2={specPad.top + specPlotH}
                      stroke="#f472b6"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />
                    <text x={sx(59.3)} y={specPad.top - 5} textAnchor="middle" fill="#f9a8d4" fontSize="9">
                      Kα
                    </text>
                    <line
                      x1={sx(67.2)}
                      y1={specPad.top}
                      x2={sx(67.2)}
                      y2={specPad.top + specPlotH}
                      stroke="#f472b6"
                      strokeWidth="1"
                      strokeDasharray="2 3"
                    />
                    <text x={sx(67.2)} y={specPad.top - 5} textAnchor="middle" fill="#f9a8d4" fontSize="9">
                      Kβ
                    </text>
                  </>
                )}

                {/* E_avg marker */}
                <line
                  x1={sx(spectrum.meanEnergyKeV)}
                  y1={specPad.top}
                  x2={sx(spectrum.meanEnergyKeV)}
                  y2={specPad.top + specPlotH}
                  stroke="#10b981"
                  strokeWidth="1.6"
                  strokeDasharray="5 3"
                />
                <text
                  x={sx(spectrum.meanEnergyKeV) + 4}
                  y={specPad.top + 14}
                  fill="#6ee7b7"
                  fontSize="9.5"
                  fontWeight="600"
                >
                  Eavg {spectrum.meanEnergyKeV.toFixed(1)}
                </text>

                {/* E_max marker */}
                <line
                  x1={sx(spectrum.maxEnergyKeV)}
                  y1={specPad.top}
                  x2={sx(spectrum.maxEnergyKeV)}
                  y2={specPad.top + specPlotH}
                  stroke="#e2e8f0"
                  strokeWidth="1.2"
                  opacity="0.7"
                />
                <text
                  x={Math.min(specW - 36, sx(spectrum.maxEnergyKeV) - 4)}
                  y={specPad.top + 28}
                  textAnchor="end"
                  fill="#e2e8f0"
                  fontSize="9.5"
                >
                  Emax {spectrum.maxEnergyKeV}
                </text>
              </svg>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
                <div className="text-[10px] text-slate-400">{dict.physics.meanEnergy}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-emerald-300">
                  {spectrum.meanEnergyKeV.toFixed(1)} keV
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
                <div className="text-[10px] text-slate-400">{dict.physics.effectiveEnergy}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-sky-300">
                  {spectrum.effectiveEnergyKeV.toFixed(1)} keV
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
                <div className="text-[10px] text-slate-400">{dict.physics.maxEnergy}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-slate-100">
                  {spectrum.maxEnergyKeV} keV
                </div>
              </div>
              <div className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 p-2">
                <div className="text-[10px] text-cyan-200">{dict.physics.hvl}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-cyan-100">
                  {spectrum.hvlMmAl.toFixed(2)} mm Al
                </div>
              </div>
            </div>
            {hasTungstenLines && (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-pink-200/90">
                <span dir="ltr" className="ltr-unit">{dict.physics.kAlpha}</span>
                <span dir="ltr" className="ltr-unit">{dict.physics.kBeta}</span>
              </div>
            )}
          </section>

          {/* 2. NIST Mass Attenuation Curves (log-scale Y) */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 lg:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">{dict.physics.attenuationTitle}</h3>
              <span dir="ltr" className="ltr-unit text-[10px] text-slate-400">
                log₁₀ μ/ρ (cm²/g)
              </span>
            </div>

            <div dir="ltr" className="w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/95 p-1">
              <svg viewBox={`0 0 ${attW} ${attH}`} className="h-auto w-full" role="img" aria-label={dict.physics.attenuationTitle}>
                {/* Photoelectric vs Compton dominant region tints */}
                <rect
                  x={ax(15)}
                  y={attPad.top}
                  width={ax(45) - ax(15)}
                  height={attPlotH}
                  fill="#6366f1"
                  opacity="0.09"
                />
                <rect
                  x={ax(45)}
                  y={attPad.top}
                  width={ax(150) - ax(45)}
                  height={attPlotH}
                  fill="#0ea5e9"
                  opacity="0.05"
                />
                <text x={(ax(15) + ax(45)) / 2} y={attPad.top + 12} textAnchor="middle" fill="#a5b4fc" fontSize="8.5">
                  Photoelectric
                </text>
                <text x={(ax(45) + ax(150)) / 2} y={attPad.top + 12} textAnchor="middle" fill="#7dd3fc" fontSize="8.5">
                  Compton scatter
                </text>

                {/* Log Y gridlines */}
                {[0.1, 1, 10, 100].map((val) => (
                  <g key={val}>
                    <line
                      x1={attPad.left}
                      y1={ay(val)}
                      x2={attW - attPad.right}
                      y2={ay(val)}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <text
                      x={attPad.left - 6}
                      y={ay(val) + 3}
                      textAnchor="end"
                      fill="#94a3b8"
                      fontSize="9.5"
                    >
                      {val}
                    </text>
                  </g>
                ))}

                {/* Energy X ticks */}
                {[15, 30, 50, 70, 90, 120, 150].map((keV) => (
                  <g key={keV}>
                    <line
                      x1={ax(keV)}
                      y1={attPad.top}
                      x2={ax(keV)}
                      y2={attPad.top + attPlotH}
                      stroke="#1e293b"
                      strokeWidth="1"
                    />
                    <text x={ax(keV)} y={attH - 12} textAnchor="middle" fill="#94a3b8" fontSize="9.5">
                      {keV}
                    </text>
                  </g>
                ))}
                <text x={attW - attPad.right} y={attH - 2} textAnchor="end" fill="#64748b" fontSize="9">
                  keV
                </text>

                {/* Live E_eff line */}
                <line
                  x1={ax(Math.max(15, Math.min(150, spectrum.effectiveEnergyKeV)))}
                  y1={attPad.top}
                  x2={ax(Math.max(15, Math.min(150, spectrum.effectiveEnergyKeV)))}
                  y2={attPad.top + attPlotH}
                  stroke="#e2e8f0"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />

                {/* Material curves */}
                {MATERIAL_IDS.filter((id) => visibleMaterials.has(id)).map((id) => {
                  const spec = MATERIALS[id];
                  const d = ATTENUATION_ENERGIES.map((e, i) => {
                    const y = ay(getMassAttenuation(id, e));
                    return `${i === 0 ? 'M' : 'L'} ${ax(e).toFixed(1)} ${y.toFixed(1)}`;
                  }).join(' ');
                  return (
                    <g key={id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={spec.colorHex}
                        strokeWidth="2"
                        strokeLinejoin="round"
                      />
                      {spec.kEdgeKeV && (() => {
                        const kX = ax(spec.kEdgeKeV);
                        const labelText = `K:${spec.kEdgeKeV.toFixed(0)}`;
                        const labelOffsetX = id === 'iodine' ? -18 : id === 'barium' ? 18 : 0;
                        const labelCenterY =
                          id === 'barium'
                            ? attPad.top + attPlotH - 27
                            : attPad.top + attPlotH - 11;
                        return (
                          <g>
                            <line
                              x1={kX}
                              y1={attPad.top + 16}
                              x2={kX}
                              y2={attPad.top + attPlotH}
                              stroke={spec.colorHex}
                              strokeWidth="1"
                              strokeDasharray="2 3"
                              opacity="0.58"
                            />
                            <rect
                              x={kX + labelOffsetX - 15}
                              y={labelCenterY - 7}
                              width="30"
                              height="13"
                              rx="3"
                              fill="#020617"
                              fillOpacity="0.9"
                              stroke={spec.colorHex}
                              strokeWidth="0.7"
                              strokeOpacity="0.65"
                            />
                            <text
                              x={kX + labelOffsetX}
                              y={labelCenterY + 2.5}
                              textAnchor="middle"
                              fill={spec.colorHex}
                              fontSize="8.5"
                              fontWeight="600"
                            >
                              {labelText}
                            </text>
                          </g>
                        );
                      })()}
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Toggleable Material Chips */}
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_IDS.map((id) => {
                const active = visibleMaterials.has(id);
                const spec = MATERIALS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggleMaterial(id)}
                    aria-pressed={active}
                    className={`flex min-h-8 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition cursor-pointer ${
                      active
                        ? 'border-slate-500 bg-slate-800 text-slate-100'
                        : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: spec.colorHex, opacity: active ? 1 : 0.35 }}
                      aria-hidden="true"
                    />
                    <span>{dict.physics.materials[id]}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
              <span>
                {dict.physics.photoelectricRegion}{' '}
                <span dir="ltr" className="ltr-unit">(15–45 keV)</span> · {dict.physics.comptonRegion}{' '}
                <span dir="ltr" className="ltr-unit">(45–150 keV)</span>
              </span>
              <span dir="ltr" className="ltr-unit">I: 33.2 · Ba: 37.4 · Pb: 88.0 keV</span>
            </div>
          </section>
        </div>

        {/* Secondary Interactive Lab Widgets */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* 3. Beer-Lambert Transmission Meter */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                {dict.physics.beerLambertTitle}
              </h3>
            </div>

            <div className="space-y-2">
              <select
                value={slabMaterial}
                onChange={(e) => {
                  const next = e.target.value as MaterialId;
                  setSlabMaterial(next);
                  setSlabThickness(MM_UNIT_MATERIALS.has(next) ? 3 : 5);
                }}
                className="min-h-9 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {MATERIAL_IDS.map((id) => (
                  <option key={id} value={id}>
                    {dict.physics.materials[id]}
                  </option>
                ))}
              </select>

              <label className="block space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{dict.physics.slabThickness}</span>
                  <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                    {slabThickness.toFixed(1)} {slabIsMm ? 'mm' : 'cm'}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={slabIsMm ? 15 : 25}
                  step={0.5}
                  value={slabThickness}
                  onChange={(e) => setSlabThickness(Number(e.target.value))}
                  className="clinical-slider w-full"
                />
              </label>
            </div>

            {/* Visual Beam Attenuation Diagram */}
            <div dir="ltr" className="rounded-xl border border-slate-800 bg-slate-950/90 p-2">
              <svg viewBox="0 0 260 66" className="h-auto w-full" aria-hidden="true">
                {/* Incident beam */}
                <rect x="10" y="18" width="90" height="30" fill="#22d3ee" opacity="0.82" rx="2" />
                <text x="55" y="37" textAnchor="middle" fill="#082f49" fontSize="11" fontWeight="700">
                  I₀ 100%
                </text>
                {/* Slab */}
                <rect
                  x={100}
                  y="8"
                  width={Math.max(4, (slabThickness / (slabIsMm ? 15 : 25)) * 52)}
                  height="50"
                  fill={MATERIALS[slabMaterial].colorHex}
                  rx="2"
                  opacity="0.9"
                />
                {/* Transmitted beam */}
                <rect
                  x={100 + Math.max(4, (slabThickness / (slabIsMm ? 15 : 25)) * 52)}
                  y="18"
                  width={150 - Math.max(4, (slabThickness / (slabIsMm ? 15 : 25)) * 52)}
                  height="30"
                  fill="#22d3ee"
                  opacity={Math.max(0.05, transmissionFraction * 0.85)}
                  rx="2"
                />
                <text x="242" y="37" textAnchor="end" fill="#e2e8f0" fontSize="10.5" fontWeight="700">
                  {transmissionPct < 1 ? transmissionPct.toFixed(2) : transmissionPct.toFixed(1)}%
                </text>
              </svg>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{dict.physics.transmission}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-bold text-teal-300">
                  {transmissionPct < 1 ? transmissionPct.toFixed(2) : transmissionPct.toFixed(1)}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-teal-400 transition-all duration-200"
                  style={{ width: `${Math.max(1, transmissionPct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span dir="ltr" className="ltr-unit">μ(Eeff) = {muAtEff.toFixed(3)} cm⁻¹</span>
                <span dir="ltr" className="ltr-unit">OD = {opticalDensity.toFixed(2)}</span>
              </div>
            </div>
          </section>

          {/* 4. Inverse Square Law Visualizer */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <Maximize2 className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                {dict.physics.inverseSquareTitle}
              </h3>
            </div>

            <div dir="ltr" className="rounded-lg border border-slate-800 bg-slate-950/85 px-2.5 py-1.5 text-center font-mono text-xs text-cyan-200">
              I₂ = I₁ × (d₁ / d₂)² = ({refSid} / {params.sidCm})²
            </div>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">{dict.physics.currentSid}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                  {params.sidCm} {dict.metrics.units.cm}
                </span>
              </div>
              <input
                type="range"
                min={70}
                max={200}
                step={1}
                value={params.sidCm}
                onChange={(e) => updateParams({ sidCm: Number(e.target.value) })}
                className="clinical-slider w-full"
              />
            </label>

            <div className="space-y-2 pt-1">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">{dict.physics.referenceSid}</span>
                  <span dir="ltr" className="tabular-nums ltr-unit text-slate-200">100%</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full w-1/2 rounded-full bg-slate-400" />
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300">{dict.physics.relativeIntensity}</span>
                  <span dir="ltr" className="tabular-nums ltr-unit font-bold text-sky-300">
                    {(relIntensity * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full rounded-full bg-sky-400 transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.max(5, relIntensity * 50))}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-1.5 text-[11px] text-slate-300">
                <span>{language === 'ar' ? 'المساحة النسبية للحقل' : 'Relative Field Area'}</span>
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-amber-200">
                  {relArea.toFixed(2)}×
                </span>
              </div>
            </div>
          </section>

          {/* 5. 15% Rule Helper */}
          <section className="rounded-2xl border border-slate-800 bg-slate-900/85 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">{dict.physics.rule15Title}</h3>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-300">
              {dict.physics.rule15Explain}
            </p>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-2 text-center space-y-0.5">
                <div className="text-[10px] font-semibold text-slate-400">{dict.physics.before}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-slate-100">
                  {params.kvp} kVp
                </div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs text-slate-300">
                  {masDisplay} mAs
                </div>
                <div dir="ltr" className="tabular-nums ltr-unit text-[10px] text-amber-300">
                  {currentMetrics.esdMgy.toFixed(3)} mGy
                </div>
              </div>

              <ArrowRight className="h-4 w-4 text-cyan-300 shrink-0 rtl:rotate-180" aria-hidden="true" />

              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2 text-center space-y-0.5">
                <div className="text-[10px] font-semibold text-emerald-300">{dict.physics.after}</div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-emerald-100">
                  {rule15NextKvp} kVp
                </div>
                <div dir="ltr" className="tabular-nums ltr-unit text-xs text-emerald-200">
                  {rule15NextMas} mAs
                </div>
                <div dir="ltr" className="tabular-nums ltr-unit text-[10px] text-emerald-300">
                  {rule15AfterMetrics.esdMgy.toFixed(3)} mGy
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span dir="ltr" className="ltr-unit">ΔDAP</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-emerald-300">
                {(rule15AfterMetrics.dapUGym2 - currentMetrics.dapUGym2).toFixed(2)} µGy·m²
              </span>
            </div>

            <button
              type="button"
              disabled={!rule15CanApply}
              onClick={() => updateParams({ kvp: rule15NextKvp, mas: rule15NextMas })}
              className="flex min-h-10 w-full flex-wrap items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-300 active:scale-[0.99] transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {language === 'ar' ? (
                  <>
                    تطبيق قاعدة <span dir="ltr" className="ltr-unit">15%</span>
                  </>
                ) : (
                  'Apply 15% Rule'
                )}
              </span>
              <span
                dir="ltr"
                className="ltr-unit whitespace-nowrap rounded bg-slate-950/15 px-1.5 py-0.5 text-[10px] font-bold"
              >
                +15% kVp, ÷2 mAs
              </span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
