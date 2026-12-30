import React, { useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  Crosshair,
  RotateCcw,
  Sparkles,
  Stethoscope,
  XCircle,
} from 'lucide-react';
import type {
  GridOption,
  ScenarioEvaluation,
  ScenarioId,
} from '../types/lab';
import { getDictionary } from '../i18n';
import { EXAM_PROJECTIONS, useLabStore } from '../store/useLabStore';
import { generateSpectrum } from '../physics/spectrum';
import { computeDoseMetrics } from '../physics/dosimetry';
import { SCENARIOS, evaluateScenario } from '../physics/scenarios';

export interface ScenariosPanelProps {
  onRunExpose?: () => void;
}

function resolveKey(dict: unknown, path: string): string {
  const parts = path.split('.');
  let cur: unknown = dict;
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof cur === 'string' ? cur : path;
}

const MAS_STEPS = [
  0.5, 0.8, 1, 1.2, 1.6, 2, 2.5, 3.2, 4, 5, 6.3, 8, 10, 12.5, 16, 20, 25, 32, 40, 50, 64, 80,
  100, 125, 160, 200, 250, 320, 400,
];

function masToSliderIndex(mas: number): number {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < MAS_STEPS.length; i++) {
    const d = Math.abs(MAS_STEPS[i] - mas);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

export const ScenariosPanel: React.FC<ScenariosPanelProps> = ({ onRunExpose }) => {
  const params = useLabStore((s) => s.params);
  const activeScenarioId = useLabStore((s) => s.activeScenarioId);
  const setActiveScenario = useLabStore((s) => s.setActiveScenario);
  const updateParams = useLabStore((s) => s.updateParams);
  const autoCenterTube = useLabStore((s) => s.autoCenterTube);
  const setMode = useLabStore((s) => s.setMode);
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);

  const dict = getDictionary(language);

  const [bestScores, setBestScores] = useState<Partial<Record<ScenarioId, number>>>({});
  const [evaluation, setEvaluation] = useState<ScenarioEvaluation | null>(null);
  const [idealNotice, setIdealNotice] = useState(false);

  const selectedScenario = useMemo(
    () => SCENARIOS.find((s) => s.id === activeScenarioId) ?? SCENARIOS[0],
    [activeScenarioId]
  );

  const metrics = useMemo(() => {
    const spectrum = generateSpectrum(params.kvp, params.mas, params.addedFilterMm);
    return computeDoseMetrics(params, spectrum);
  }, [params]);

  // Live preview evaluation for checklist icons
  const liveEvaluation = useMemo(
    () => evaluateScenario(selectedScenario, params, metrics),
    [selectedScenario, params, metrics]
  );

  const handleSelectScenario = (id: ScenarioId): void => {
    const scenario = SCENARIOS.find((s) => s.id === id);
    if (!scenario) return;
    setActiveScenario(id);
    setEvaluation(null);
    setIdealNotice(false);
  };

  const handleLoadStartingCase = (): void => {
    setActiveScenario(selectedScenario.id);
    updateParams({ ...selectedScenario.initialParams });
    setEvaluation(null);
    setIdealNotice(false);
    onRunExpose?.();
  };

  const handleApplyIdeal = (): void => {
    setActiveScenario(selectedScenario.id);
    updateParams({ ...selectedScenario.idealParams });
    setIdealNotice(true);
    const idealSpectrum = generateSpectrum(
      selectedScenario.idealParams.kvp,
      selectedScenario.idealParams.mas,
      selectedScenario.idealParams.addedFilterMm
    );
    const idealMetrics = computeDoseMetrics(selectedScenario.idealParams, idealSpectrum);
    const graded = evaluateScenario(selectedScenario, selectedScenario.idealParams, idealMetrics);
    setEvaluation(graded);
    onRunExpose?.();
  };

  const handleSubmit = (): void => {
    const result = evaluateScenario(selectedScenario, params, metrics);
    setEvaluation(result);
    setIdealNotice(false);
    setBestScores((prev) => ({
      ...prev,
      [selectedScenario.id]: Math.max(prev[selectedScenario.id] ?? 0, result.score),
    }));
  };

  const diffColors: Record<'beginner' | 'intermediate' | 'advanced', string> = {
    beginner: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    intermediate: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    advanced: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  };

  const allowedProjections = EXAM_PROJECTIONS[selectedScenario.idealParams.exam];
  const scoreRing = evaluation?.score ?? 0;
  const ringCircumference = 2 * Math.PI * 26;
  const ringDashOffset = ringCircumference * (1 - scoreRing / 100);
  const textBase = projectorMode ? 'text-sm' : 'text-xs';

  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-y-auto overflow-x-hidden bg-slate-950 p-3 sm:p-4 text-slate-100">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 shrink-0 text-cyan-400" />
            <h2 className={projectorMode ? 'text-lg font-bold' : 'text-base font-bold'}>
              {dict.scenarios.title}
            </h2>
          </div>
          <p className={`mt-0.5 text-slate-400 ${textBase}`}>{dict.scenarios.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveScenario(selectedScenario.id);
            setMode('room');
          }}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 font-medium text-cyan-200 transition hover:bg-cyan-500/20 ${textBase}`}
        >
          <Stethoscope className="h-3.5 w-3.5" />
          <span>{dict.modes.room}</span>
        </button>
      </div>

      {/* 5 Mission Cards */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {SCENARIOS.map((s) => {
          const isSelected = s.id === selectedScenario.id;
          const best = bestScores[s.id];
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => handleSelectScenario(s.id)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border p-2.5 text-start transition min-h-11 ${
                isSelected
                  ? 'border-cyan-400 bg-cyan-500/15 shadow-sm'
                  : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
              }`}
            >
              <div className="min-w-0">
                <div className={`truncate font-semibold text-slate-100 ${textBase}`}>
                  {resolveKey(dict, s.titleKey)}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${diffColors[s.difficulty]}`}
                  >
                    {dict.scenarios.difficulty[s.difficulty]}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                    <span dir="ltr" className="tabular-nums ltr-unit">
                      {s.criteria.length}
                    </span>
                    <span>{language === 'ar' ? 'معايير' : 'criteria'}</span>
                  </span>
                </div>
              </div>
              {best !== undefined ? (
                <span
                  dir="ltr"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ltr-unit ${
                    best >= 85
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  <Award className="h-3 w-3" />
                  {best}%
                </span>
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full bg-slate-700" />
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Mission Details & Actions */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={projectorMode ? 'text-base font-bold text-cyan-200' : 'text-sm font-bold text-cyan-200'}>
            {resolveKey(dict, selectedScenario.titleKey)}
          </h3>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${diffColors[selectedScenario.difficulty]}`}
          >
            {dict.scenarios.difficulty[selectedScenario.difficulty]}
          </span>
        </div>

        <p className={`mt-2 leading-relaxed text-slate-200 ${textBase}`}>
          {resolveKey(dict, selectedScenario.promptKey)}
        </p>
        <p className="mt-1.5 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-300">
          {resolveKey(dict, selectedScenario.patientNoteKey)}
        </p>

        {/* Action buttons */}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadStartingCase}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 font-medium text-slate-100 transition hover:bg-slate-700 ${textBase}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{dict.scenarios.resetScenario}</span>
          </button>
          <button
            type="button"
            onClick={handleApplyIdeal}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-3 font-medium text-emerald-200 transition hover:bg-emerald-500/25 ${textBase}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{dict.scenarios.applyIdeal}</span>
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-cyan-500 px-4 font-bold text-slate-950 shadow-md transition hover:bg-cyan-400 active:scale-[0.98] ${textBase}`}
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>{dict.scenarios.submit}</span>
          </button>
        </div>

        {idealNotice && (
          <div className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
            {dict.scenarios.idealApplied}
          </div>
        )}
      </div>

      {/* Inline Quick Technique Adjusters */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-slate-300">
            {dict.controls.sections.exposure} {language === 'ar' ? 'و' : '&'}{' '}
            {dict.controls.sections.geometry}
          </span>
          <button
            type="button"
            onClick={() => autoCenterTube()}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 text-[11px] text-cyan-300 hover:border-cyan-500/50"
          >
            <Crosshair className="h-3 w-3" />
            <span>{dict.viewport.autoCenter}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11px]">
          {/* Station toggle */}
          <div className="flex flex-col gap-1">
            <span className="text-slate-400">{dict.controls.station}</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-950 p-0.5">
              {(['table', 'bucky'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => updateParams({ station: st })}
                  className={`min-h-8 rounded-md px-1 font-medium transition ${
                    params.station === st
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {st === 'table' ? 'Table' : 'Bucky'}
                </button>
              ))}
            </div>
          </div>

          {/* Projection toggle */}
          <div className="flex flex-col gap-1">
            <span className="text-slate-400">{dict.controls.projection}</span>
            <div className="flex gap-1 rounded-lg bg-slate-950 p-0.5">
              {allowedProjections.map((proj) => (
                <button
                  key={proj}
                  type="button"
                  onClick={() => updateParams({ projection: proj })}
                  className={`min-h-8 flex-1 rounded-md px-1 font-semibold transition ${
                    params.projection === proj
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span dir="ltr" className="ltr-unit">{proj}</span>
                </button>
              ))}
            </div>
          </div>

          {/* kVp */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">kVp</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                {Math.round(params.kvp)} kVp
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

          {/* mAs */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">mAs</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-emerald-300">
                {params.mas.toFixed(1)} mAs
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={MAS_STEPS.length - 1}
              step={1}
              value={masToSliderIndex(params.mas)}
              onChange={(e) => updateParams({ mas: MAS_STEPS[Number(e.target.value)] })}
              className="clinical-slider w-full"
            />
          </label>

          {/* SID */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">SID</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-slate-200">
                {Math.round(params.sidCm)} cm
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

          {/* OID */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">OID</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-slate-200">
                {Math.round(params.oidCm)} cm
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.min(40, params.sidCm - 15)}
              step={1}
              value={params.oidCm}
              onChange={(e) => updateParams({ oidCm: Number(e.target.value) })}
              className="clinical-slider w-full"
            />
          </label>

          {/* Grid */}
          <div className="flex flex-col gap-1">
            <span className="text-slate-400">{dict.controls.grid}</span>
            <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-slate-950 p-0.5">
              {(['off', '8:1', '12:1'] as GridOption[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => updateParams({ grid: g })}
                  className={`min-h-8 rounded-md text-[10px] font-semibold transition ${
                    params.grid === g
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {g === 'off' ? 'Off' : g}
                </button>
              ))}
            </div>
          </div>

          {/* Focal spot */}
          <div className="flex flex-col gap-1">
            <span className="text-slate-400">{dict.controls.focalSpot}</span>
            <div className="grid grid-cols-2 gap-0.5 rounded-lg bg-slate-950 p-0.5">
              {(['small', 'large'] as const).map((fs) => (
                <button
                  key={fs}
                  type="button"
                  onClick={() => updateParams({ focalSpot: fs })}
                  className={`min-h-8 rounded-md text-[10px] font-semibold transition ${
                    params.focalSpot === fs
                      ? 'bg-cyan-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span dir="ltr" className="ltr-unit">
                    {fs === 'small' ? '0.6 mm' : '1.2 mm'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Collimation W x H */}
          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">Collim W</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-amber-300">
                {Math.round(params.collimationWCm)} cm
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

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-slate-400">Collim H</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-amber-300">
                {Math.round(params.collimationHCm)} cm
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

        {/* Live Telemetry Summary Strip */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span
            dir="ltr"
            className={`tabular-nums ltr-unit rounded px-2 py-0.5 font-semibold ${
              metrics.eiStatus === 'optimal'
                ? 'bg-emerald-500/20 text-emerald-300'
                : metrics.eiStatus === 'under'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-rose-500/20 text-rose-300'
            }`}
          >
            EI {Math.round(metrics.ei)}
          </span>
          <span dir="ltr" className="tabular-nums ltr-unit rounded bg-slate-800 px-2 py-0.5 text-slate-200">
            DAP {metrics.dapUGym2.toFixed(1)} µGy·m²
          </span>
          <span dir="ltr" className="tabular-nums ltr-unit rounded bg-slate-800 px-2 py-0.5 text-slate-200">
            Ug {metrics.unsharpnessMm.toFixed(2)} mm
          </span>
          <span dir="ltr" className="tabular-nums ltr-unit rounded bg-slate-800 px-2 py-0.5 text-slate-200">
            ESD {metrics.esdMgy.toFixed(2)} mGy
          </span>
        </div>
      </div>

      {/* Graded Evaluation Result Card (shown after Submit or Apply Ideal) */}
      {evaluation && (
        <div
          className={`rounded-2xl border p-3.5 shadow-md ${
            evaluation.passed
              ? 'border-emerald-500/50 bg-emerald-950/35'
              : 'border-amber-500/50 bg-amber-950/25'
          }`}
        >
          <div className="flex items-center gap-3">
            {/* SVG Score Ring */}
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
              <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90">
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="rgba(148,163,184,0.22)"
                  strokeWidth="6"
                />
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke={evaluation.passed ? '#34d399' : '#fbbf24'}
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <span
                dir="ltr"
                className="tabular-nums ltr-unit absolute text-sm font-bold text-slate-100"
              >
                {evaluation.score}%
              </span>
            </div>

            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-100">
                {evaluation.passed ? dict.scenarios.passed : dict.scenarios.needsWork}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-300">
                {dict.scenarios.feedback}:{' '}
                <span dir="ltr" className="tabular-nums ltr-unit font-semibold">
                  {evaluation.criteria.filter((c) => c.passed).length} / {evaluation.criteria.length}
                </span>
              </div>
            </div>
          </div>

          <ul className="mt-3 space-y-1.5">
            {evaluation.criteria.map((c) => (
              <li
                key={c.id}
                className={`flex items-start gap-2 rounded-lg border p-2 text-[11px] ${
                  c.passed
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-100'
                    : 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                }`}
              >
                {c.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{resolveKey(dict, c.labelKey)}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 opacity-80">
                      <span dir="ltr" className="tabular-nums ltr-unit">
                        {c.weight}
                      </span>
                      <span>{language === 'ar' ? 'نقطة' : 'pts'}</span>
                    </span>
                  </div>
                  {!c.passed && (
                    <p className="mt-0.5 leading-relaxed text-rose-200/95">
                      {resolveKey(dict, c.feedbackKey)}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Live Rubric Checklist Preview */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-200">{dict.scenarios.checklist}</h4>
          <span dir="ltr" className="tabular-nums ltr-unit text-[11px] text-slate-400">
            {liveEvaluation.criteria.filter((c) => c.passed).length} /{' '}
            {liveEvaluation.criteria.length}
          </span>
        </div>
        <ul className="space-y-1.5">
          {liveEvaluation.criteria.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 items-center gap-2">
                {c.passed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                )}
                <span className={c.passed ? 'text-slate-100' : 'text-slate-400'}>
                  {resolveKey(dict, c.labelKey)}
                </span>
              </div>
              <span dir="ltr" className="tabular-nums ltr-unit shrink-0 text-[10px] text-slate-500">
                {c.weight}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};
