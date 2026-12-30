import {
  AlertTriangle,
  Crosshair,
  Eye,
  Gauge,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { getDictionary } from '../i18n';
import { EXAM_PROJECTIONS, useLabStore } from '../store/useLabStore';
import type { DoseMetrics, ExamId, GridOption } from '../types/lab';
import { PositioningGuideCard } from './PositioningGuideCard';

export interface ConsolePanelProps {
  metrics: DoseMetrics;
  onExpose: () => void;
  isRendering?: boolean;
  section?: 'all' | 'technique' | 'positioning' | 'dose';
}

const EXAMS_ORDER: ExamId[] = [
  'chest',
  'hand',
  'knee',
  'skull',
  'shoulder',
  'elbow',
  'ankle',
  'pelvis',
  'abdomen',
  'cSpine',
  'lSpine',
  'stepWedge',
];
const GRID_OPTIONS: GridOption[] = ['off', '8:1', '12:1'];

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

interface SliderRowProps {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  tip?: string;
  onChange: (value: number) => void;
}

function SliderRow({ label, valueText, min, max, step, value, tip, onChange }: SliderRowProps) {
  return (
    <label className="block space-y-1" title={tip}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="truncate text-slate-300">{label}</span>
        <span dir="ltr" className="tabular-nums ltr-unit shrink-0 font-semibold text-cyan-300">
          {valueText}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value))}
        className="clinical-slider w-full"
      />
    </label>
  );
}

interface SectionCardProps {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}

function SectionCard({ title, icon, children }: SectionCardProps) {
  return (
    <section className="rounded-xl border border-slate-800/90 bg-slate-900/75 p-3 space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
        {icon}
        <span>{title}</span>
      </div>
      {children}
    </section>
  );
}

export function ConsolePanel({
  metrics,
  onExpose,
  isRendering = false,
  section = 'all',
}: ConsolePanelProps) {
  const language = useLabStore((s) => s.language);
  const params = useLabStore((s) => s.params);
  const updateParams = useLabStore((s) => s.updateParams);
  const setExam = useLabStore((s) => s.setExam);
  const setProjection = useLabStore((s) => s.setProjection);
  const setStation = useLabStore((s) => s.setStation);
  const autoCenterTube = useLabStore((s) => s.autoCenterTube);
  const resetExam = useLabStore((s) => s.resetExam);

  const dict = getDictionary(language);
  const allowedProjections = EXAM_PROJECTIONS[params.exam];
  const maxOid = Math.min(40, Math.max(0, Math.floor(params.sidCm - 15)));
  const masDisplay = params.mas < 10 ? params.mas.toFixed(1) : Math.round(params.mas).toString();

  const eiTone =
    metrics.eiStatus === 'optimal'
      ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-200'
      : metrics.eiStatus === 'under'
        ? 'border-sky-500/50 bg-sky-500/12 text-sky-200'
        : 'border-rose-500/50 bg-rose-500/12 text-rose-200';

  const eiLabel =
    metrics.eiStatus === 'optimal'
      ? dict.metrics.eiOptimal
      : metrics.eiStatus === 'under'
        ? dict.metrics.eiUnder
        : dict.metrics.eiOver;

  const showExpose = section === 'all' || section === 'technique';
  const showExamSetup = section === 'all' || section === 'technique' || section === 'positioning';
  const showExposure = section === 'all' || section === 'technique';
  const showBeamQuality = section === 'all' || section === 'technique';
  const showPositioning = section === 'all' || section === 'positioning';
  const showOverlays = section === 'all' || section === 'technique';
  const showDose = section === 'all' || section === 'dose';

  return (
    <div className="clinical-scroll flex flex-col gap-3 overflow-y-auto overflow-x-hidden p-3 lg:p-3.5">
      {/* Primary Expose Action + Warnings */}
      {showExpose && (
        <button
          type="button"
          onClick={onExpose}
          disabled={isRendering}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 text-sm font-bold text-slate-950 shadow-md shadow-cyan-500/20 hover:bg-cyan-300 active:scale-[0.99] disabled:opacity-65 transition cursor-pointer"
        >
          <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isRendering ? dict.viewport.exposing : dict.viewport.expose}</span>
          <span dir="ltr" className="tabular-nums ltr-unit rounded-md bg-slate-950/15 px-1.5 py-0.5 text-[11px]">
            {params.kvp} kVp / {masDisplay} mAs
          </span>
        </button>
      )}

      {/* Geometry/Grid Warnings */}
      {(metrics.isConeCut || metrics.isGridCutoff) && (
        <div className="space-y-1.5">
          {metrics.isConeCut && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              <div className="min-w-0">
                <p>{dict.metrics.coneCutWarning}</p>
                <span dir="ltr" className="tabular-nums ltr-unit text-[11px] text-rose-200">
                  Cone-Cut: {(metrics.coneCutRatio * 100).toFixed(0)}%
                </span>
              </div>
            </div>
          )}
          {metrics.isGridCutoff && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <div className="min-w-0">
                <p>{dict.metrics.gridCutoffWarning}</p>
                <span dir="ltr" className="tabular-nums ltr-unit text-[11px] text-amber-200">
                  Grid factor: {metrics.gridCutoffFactor.toFixed(2)}×
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Exam & Projection Setup */}
      {showExamSetup && (
        <SectionCard title={dict.controls.sections.examSetup}>
          {/* Station */}
          {showPositioning && (
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-400">{dict.controls.station}</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['bucky', 'table'] as const).map((st) => {
                  const active = params.station === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStation(st)}
                      aria-pressed={active}
                      className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                        active
                          ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                          : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {dict.stations[st]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Exam Chips */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{dict.controls.exam}</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {EXAMS_ORDER.map((examId) => {
                const active = params.exam === examId;
                return (
                  <button
                    key={examId}
                    type="button"
                    onClick={() => setExam(examId)}
                    aria-pressed={active}
                    className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                      active
                        ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span className="truncate">{dict.exams[examId].shortName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Projection Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">{dict.controls.projection}</span>
            <div className="flex items-center gap-1.5">
              {allowedProjections.map((proj) => {
                const active = params.projection === proj;
                return (
                  <button
                    key={proj}
                    type="button"
                    onClick={() => setProjection(proj)}
                    aria-pressed={active}
                    className={`min-h-9 min-w-12 rounded-lg border px-2.5 text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'border-cyan-400/80 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span dir="ltr" className="ltr-unit">
                      {proj}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>
      )}

      {/* Clark-inspired Positioning Guide */}
      {(section === 'all' || section === 'positioning') && (
        <PositioningGuideCard defaultExpanded={false} compact />
      )}

      {/* Exposure Factors */}
      {showExposure && (
        <SectionCard title={dict.controls.sections.exposure}>
          <SliderRow
            label={dict.controls.kvp}
            valueText={`${params.kvp} ${dict.metrics.units.kVp}`}
            min={40}
            max={150}
            step={1}
            value={params.kvp}
            tip={dict.controls.kvpTip}
            onChange={(kvp) => updateParams({ kvp })}
          />
          <SliderRow
            label={dict.controls.mas}
            valueText={`${masDisplay} ${dict.metrics.units.mAs}`}
            min={0}
            max={100}
            step={0.5}
            value={masToSlider(params.mas)}
            tip={dict.controls.masTip}
            onChange={(v) => updateParams({ mas: sliderToMas(v) })}
          />
        </SectionCard>
      )}

      {/* Beam Quality & Receptor */}
      {showBeamQuality && (
        <SectionCard title={dict.controls.sections.beamQuality}>
          <SliderRow
            label={dict.controls.addedFilter}
            valueText={`${params.addedFilterMm.toFixed(1)} ${dict.metrics.units.mmAl}`}
            min={1}
            max={6}
            step={0.5}
            value={params.addedFilterMm}
            tip={dict.controls.addedFilterTip}
            onChange={(addedFilterMm) => updateParams({ addedFilterMm })}
          />

          {/* Grid */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{dict.controls.grid}</span>
            <div className="grid grid-cols-3 gap-1.5">
              {GRID_OPTIONS.map((g) => {
                const active = params.grid === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => updateParams({ grid: g })}
                    aria-pressed={active}
                    className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                      active
                        ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {dict.controls.gridOptions[g]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focal Spot */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{dict.controls.focalSpot}</span>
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
                        ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {dict.controls.focalSpotOptions[spot]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Blur Scale Toggle (disclosed educational x3.5 vs physical x1.0) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-400">{dict.controls.blurScale}</span>
              {params.blurScale === 'educational' && (
                <span
                  dir="ltr"
                  className="ltr-unit rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200 ring-1 ring-inset ring-indigo-400/40"
                >
                  ×3.5
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['educational', 'physical'] as const).map((mode) => {
                const active = params.blurScale === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateParams({ blurScale: mode })}
                    aria-pressed={active}
                    className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                      active
                        ? mode === 'educational'
                          ? 'border-indigo-400/75 bg-indigo-500/20 text-indigo-100'
                          : 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {dict.controls.blurScaleOptions[mode]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Display Mode (Fixed Educational vs DR Auto-Window) */}
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-slate-400">{dict.controls.displayMode}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['fixed', 'dr-auto'] as const).map((mode) => {
                const active = params.displayMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateParams({ displayMode: mode })}
                    aria-pressed={active}
                    className={`min-h-9 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
                      active
                        ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-100'
                        : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {dict.controls.displayModeOptions[mode]}
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>
      )}

      {/* Alignment & Geometry */}
      {showPositioning && (
        <SectionCard
          title={dict.controls.sections.geometry}
          icon={<Crosshair className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />}
        >
          <div className="grid grid-cols-2 gap-2.5">
            <SliderRow
              label={dict.controls.sid}
              valueText={`${params.sidCm} ${dict.metrics.units.cm}`}
              min={70}
              max={200}
              step={1}
              value={params.sidCm}
              tip={dict.controls.sidTip}
              onChange={(sidCm) => updateParams({ sidCm })}
            />
            <SliderRow
              label={dict.controls.oid}
              valueText={`${params.oidCm} ${dict.metrics.units.cm}`}
              min={0}
              max={maxOid}
              step={1}
              value={params.oidCm}
              tip={dict.controls.oidTip}
              onChange={(oidCm) => updateParams({ oidCm })}
            />
            <SliderRow
              label={dict.controls.offsetX}
              valueText={`${params.offsetXCm > 0 ? '+' : ''}${params.offsetXCm} ${dict.metrics.units.cm}`}
              min={-25}
              max={25}
              step={1}
              value={params.offsetXCm}
              onChange={(offsetXCm) => updateParams({ offsetXCm })}
            />
            <SliderRow
              label={dict.controls.offsetY}
              valueText={`${params.offsetYCm > 0 ? '+' : ''}${params.offsetYCm} ${dict.metrics.units.cm}`}
              min={-25}
              max={25}
              step={1}
              value={params.offsetYCm}
              onChange={(offsetYCm) => updateParams({ offsetYCm })}
            />
            <SliderRow
              label={dict.controls.angleCC}
              valueText={`${params.angleCCDeg > 0 ? '+' : ''}${params.angleCCDeg}${dict.metrics.units.deg}`}
              min={-45}
              max={45}
              step={1}
              value={params.angleCCDeg}
              onChange={(angleCCDeg) => updateParams({ angleCCDeg })}
            />
            <SliderRow
              label={dict.controls.angleML}
              valueText={`${params.angleMLDeg > 0 ? '+' : ''}${params.angleMLDeg}${dict.metrics.units.deg}`}
              min={-25}
              max={25}
              step={1}
              value={params.angleMLDeg}
              onChange={(angleMLDeg) => updateParams({ angleMLDeg })}
            />
            <SliderRow
              label={dict.controls.collimationW}
              valueText={`${params.collimationWCm} ${dict.metrics.units.cm}`}
              min={5}
              max={43}
              step={1}
              value={params.collimationWCm}
              onChange={(collimationWCm) => updateParams({ collimationWCm })}
            />
            <SliderRow
              label={dict.controls.collimationH}
              valueText={`${params.collimationHCm} ${dict.metrics.units.cm}`}
              min={5}
              max={43}
              step={1}
              value={params.collimationHCm}
              onChange={(collimationHCm) => updateParams({ collimationHCm })}
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={autoCenterTube}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/12 px-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{dict.viewport.autoCenter}</span>
            </button>
            <button
              type="button"
              onClick={resetExam}
              className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/70 px-2 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100 transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{dict.viewport.resetExam}</span>
            </button>
          </div>
        </SectionCard>
      )}

      {/* Educational Overlays */}
      {showOverlays && (
        <SectionCard
          title={dict.controls.sections.overlays}
          icon={<Sparkles className="h-3.5 w-3.5 text-teal-300" aria-hidden="true" />}
        >
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => updateParams({ implantEnabled: !params.implantEnabled })}
              aria-pressed={params.implantEnabled}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-xs transition cursor-pointer ${
                params.implantEnabled
                  ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                  : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span className="truncate text-start">{dict.exams[params.exam].implantLabel}</span>
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  params.implantEnabled ? 'bg-amber-400' : 'bg-slate-600'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => updateParams({ ghostOverlay: !params.ghostOverlay })}
              aria-pressed={params.ghostOverlay}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-xs transition cursor-pointer ${
                params.ghostOverlay
                  ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-100'
                  : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{dict.controls.ghostOverlay}</span>
              </span>
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  params.ghostOverlay ? 'bg-cyan-400' : 'bg-slate-600'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => updateParams({ proceduralDetail: !params.proceduralDetail })}
              aria-pressed={params.proceduralDetail}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-3 text-xs transition cursor-pointer ${
                params.proceduralDetail
                  ? 'border-teal-400/70 bg-teal-500/15 text-teal-100'
                  : 'border-slate-700/80 bg-slate-950/60 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span className="truncate text-start">{dict.controls.proceduralDetail}</span>
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  params.proceduralDetail ? 'bg-teal-400' : 'bg-slate-600'
                }`}
              />
            </button>
          </div>
        </SectionCard>
      )}

      {/* Dosimetry & Geometry Metrics */}
      {showDose && (
        <SectionCard
          title={dict.metrics.title}
          icon={<Gauge className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-amber-300/90">{dict.metrics.educationalEstimate}</span>
            <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${eiTone}`}>
              {eiLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
              <div className="text-[10px] text-slate-400">{dict.metrics.esd}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold text-slate-100">
                {metrics.esdMgy < 1 ? metrics.esdMgy.toFixed(3) : metrics.esdMgy.toFixed(2)}{' '}
                <span className="text-[11px] font-normal text-slate-400">{dict.metrics.units.mGy}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
              <div className="text-[10px] text-slate-400">{dict.metrics.dap}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold text-slate-100">
                {metrics.dapUGym2 < 10 ? metrics.dapUGym2.toFixed(2) : metrics.dapUGym2.toFixed(1)}{' '}
                <span className="text-[11px] font-normal text-slate-400">{dict.metrics.units.uGym2}</span>
              </div>
            </div>

            <div className={`rounded-lg border p-2 ${eiTone}`}>
              <div className="text-[10px] opacity-85">{dict.metrics.ei}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold">
                {Math.round(metrics.ei)}
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
              <div className="text-[10px] text-slate-400">{dict.metrics.hvl}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold text-cyan-200">
                {metrics.hvlMmAl.toFixed(2)}{' '}
                <span className="text-[11px] font-normal text-slate-400">{dict.metrics.units.mmAl}</span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
              <div className="text-[10px] text-slate-400">{dict.metrics.magnification}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold text-slate-100">
                {metrics.magnification.toFixed(2)}×
              </div>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2">
              <div className="text-[10px] text-slate-400">{dict.metrics.unsharpness}</div>
              <div dir="ltr" className="tabular-nums ltr-unit mt-0.5 text-sm font-bold text-slate-100">
                {metrics.unsharpnessMm.toFixed(3)}{' '}
                <span className="text-[11px] font-normal text-slate-400">{dict.metrics.units.mm}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            <div className="rounded-md border border-slate-800/80 bg-slate-950/50 px-2 py-1">
              <div className="text-[10px] text-slate-400">{dict.metrics.ssd}</div>
              <span dir="ltr" className="tabular-nums ltr-unit font-medium text-slate-200">
                {metrics.ssdCm.toFixed(0)} {dict.metrics.units.cm}
              </span>
            </div>
            <div className="rounded-md border border-slate-800/80 bg-slate-950/50 px-2 py-1">
              <div className="text-[10px] text-slate-400">{dict.metrics.sod}</div>
              <span dir="ltr" className="tabular-nums ltr-unit font-medium text-slate-200">
                {metrics.sodCm.toFixed(0)} {dict.metrics.units.cm}
              </span>
            </div>
            <div className="rounded-md border border-slate-800/80 bg-slate-950/50 px-2 py-1">
              <div className="text-[10px] text-slate-400">{dict.metrics.fieldSize}</div>
              <span dir="ltr" className="tabular-nums ltr-unit font-medium text-slate-200">
                {metrics.fieldWidthCm.toFixed(0)}×{metrics.fieldHeightCm.toFixed(0)}
              </span>
            </div>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
