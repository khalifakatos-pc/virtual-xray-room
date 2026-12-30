import { Flame, RotateCcw, SlidersHorizontal, Zap } from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import type { TubePartId } from '../types/lab';

export interface TubeInspectorProps {
  onTestFire: () => void;
}

const TUBE_PARTS_ORDER: TubePartId[] = [
  'cathode',
  'focusingCup',
  'electronBeam',
  'anode',
  'stator',
  'focalTrack',
  'envelope',
  'housing',
  'windowFilter',
  'collimator',
];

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

export function TubeInspector({ onTestFire }: TubeInspectorProps) {
  const language = useLabStore((s) => s.language);
  const params = useLabStore((s) => s.params);
  const updateParams = useLabStore((s) => s.updateParams);
  const selectedTubePart = useLabStore((s) => s.selectedTubePart);
  const setSelectedTubePart = useLabStore((s) => s.setSelectedTubePart);

  const dict = getDictionary(language);
  const activeDetail = selectedTubePart ? dict.tube.parts[selectedTubePart] : null;

  // Educational single-exposure heat unit estimate (high-frequency ~1.35 * kVp * mAs)
  const heatUnits = Math.round(params.kvp * params.mas * 1.35);
  const thermalCapacityRef = 12000;
  const thermalPct = Math.min(100, Math.max(1, Math.round((heatUnits / thermalCapacityRef) * 100)));
  const thermalTone =
    thermalPct >= 80 ? 'bg-rose-500' : thermalPct >= 45 ? 'bg-amber-400' : 'bg-emerald-400';

  const masDisplay = params.mas < 10 ? params.mas.toFixed(1) : Math.round(params.mas).toString();

  return (
    <div className="clinical-scroll flex h-full flex-col gap-3.5 overflow-y-auto overflow-x-hidden p-3.5 lg:p-4">
      {/* Header + Test Fire */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Flame className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <h2 className="truncate text-sm font-semibold text-slate-100 lg:text-base">
            {dict.tube.title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {selectedTubePart && (
            <button
              type="button"
              onClick={() => setSelectedTubePart(null)}
              title={dict.viewer.resetView}
              aria-label={dict.viewer.resetView}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200 transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onTestFire}
            className="flex min-h-10 items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 text-xs font-bold text-slate-950 shadow-sm shadow-amber-500/30 hover:bg-amber-300 active:scale-[0.98] transition cursor-pointer"
          >
            <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{dict.tube.testFire}</span>
          </button>
        </div>
      </div>

      {/* 10 Clickable Part Chips */}
      <div className="grid grid-cols-2 gap-1.5">
        {TUBE_PARTS_ORDER.map((partId) => {
          const selected = selectedTubePart === partId;
          const part = dict.tube.parts[partId];
          return (
            <button
              key={partId}
              type="button"
              onClick={() => setSelectedTubePart(selected ? null : partId)}
              aria-pressed={selected}
              className={`min-h-9 rounded-lg border px-2.5 py-1.5 text-start text-xs font-medium transition cursor-pointer ${
                selected
                  ? 'border-cyan-400/80 bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/40'
                  : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-600 hover:text-slate-100'
              }`}
            >
              <span className="line-clamp-1">{part.shortName}</span>
            </button>
          );
        })}
      </div>

      {/* Bilingual Detail Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/85 p-3.5 space-y-2.5">
        {activeDetail ? (
          <>
            <h3 className="text-sm font-semibold text-cyan-200">{activeDetail.name}</h3>
            <p className="text-xs leading-relaxed text-slate-200">{activeDetail.description}</p>
            <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-100">
              <span className="mb-0.5 block font-semibold text-amber-300">
                {dict.tube.whyItMatters}
              </span>
              {activeDetail.clinicalNote}
            </div>
          </>
        ) : (
          <p className="text-xs leading-relaxed text-slate-300">{dict.tube.selectPartPrompt}</p>
        )}
      </div>

      {/* Estimated Thermal Load Bar */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-300">{dict.tube.thermalLoad}</span>
          <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-slate-100">
            {heatUnits} HU ({thermalPct}%)
          </span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-300 ${thermalTone}`}
            style={{ width: `${thermalPct}%` }}
          />
        </div>
        <p className="text-[11px] text-slate-400">{dict.metrics.educationalEstimate}</p>
      </div>

      {/* Mini SVG Anode Heel Effect Diagram */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">{dict.tube.heelEffect}</span>
          <span dir="ltr" className="tabular-nums ltr-unit text-[11px] text-cyan-300">
            120% → 75%
          </span>
        </div>
        <div dir="ltr" className="w-full">
          <svg
            viewBox="0 0 260 66"
            className="h-auto w-full rounded-lg border border-slate-800 bg-slate-950/90"
            role="img"
            aria-label={dict.tube.heelEffect}
          >
            <defs>
              <linearGradient id="heel-curve-fill" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.58" />
                <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#0284c7" stopOpacity="0.12" />
              </linearGradient>
              <linearGradient id="heel-curve-line" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#67e8f9" />
                <stop offset="100%" stopColor="#0369a1" />
              </linearGradient>
            </defs>
            {/* 100% dashed reference */}
            <line x1="16" y1="31" x2="244" y2="31" stroke="#475569" strokeWidth="1" strokeDasharray="3 3" />
            {/* Intensity curve (left=cathode 120%, center=100%, right=anode 75%) */}
            <path
              d="M16 14 C 72 19, 128 31, 168 38 C 202 44, 226 48, 244 50 L 244 58 L 16 58 Z"
              fill="url(#heel-curve-fill)"
            />
            <path
              d="M16 14 C 72 19, 128 31, 168 38 C 202 44, 226 48, 244 50"
              fill="none"
              stroke="url(#heel-curve-line)"
              strokeWidth="2.2"
            />
            <text x="20" y="12" fill="#67e8f9" fontSize="9" fontWeight="600">
              120% (−)
            </text>
            <text x="130" y="27" textAnchor="middle" fill="#cbd5e1" fontSize="8.5">
              100%
            </text>
            <text x="240" y="45" textAnchor="end" fill="#7dd3fc" fontSize="9" fontWeight="600">
              75% (+)
            </text>
          </svg>
        </div>
        <div dir="ltr" className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
          <span className="text-left">{dict.tube.cathodeSide}</span>
          <span className="text-right">{dict.tube.anodeSide}</span>
        </div>
      </div>

      {/* Live Quick Tube Controls */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 space-y-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
          <span>{dict.controls.sections.exposure}</span>
        </div>

        {/* kVp */}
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

        {/* mAs (log scale) */}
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

        {/* Focal Spot */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">{dict.controls.focalSpot}</span>
            <span className="text-[11px] text-slate-400">{dict.tube.lineFocus}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(['small', 'large'] as const).map((spot) => {
              const active = params.focalSpot === spot;
              return (
                <button
                  key={spot}
                  type="button"
                  onClick={() => updateParams({ focalSpot: spot })}
                  aria-pressed={active}
                  className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                      : 'border-slate-700 bg-slate-950/70 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {dict.controls.focalSpotOptions[spot]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Added Filtration */}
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

        {/* Collimation W & H */}
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11px] gap-1">
              <span className="truncate text-slate-300">W</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                {params.collimationWCm} {dict.metrics.units.cm}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={43}
              step={1}
              value={params.collimationWCm}
              onChange={(e) => updateParams({ collimationWCm: Number(e.target.value) })}
              className="clinical-slider w-full"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex items-center justify-between text-[11px] gap-1">
              <span className="truncate text-slate-300">H</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                {params.collimationHCm} {dict.metrics.units.cm}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={43}
              step={1}
              value={params.collimationHCm}
              onChange={(e) => updateParams({ collimationHCm: Number(e.target.value) })}
              className="clinical-slider w-full"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
