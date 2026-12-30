import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  Copy,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type {
  DoseMetrics,
  EvaluationPointId,
  EvaluationStatus,
  MachineParams,
} from '../types/lab';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import {
  EVALUATION_POINT_IDS,
  computeEvaluationScore,
  getAutoHintsForSimulation,
} from '../physics/imageEvaluation';

export interface ImageEvaluationPanelProps {
  simParams?: MachineParams;
  simMetrics?: DoseMetrics;
  contextLabel?: string;
  storageKey?: string;
}

interface StoredEvaluationState {
  statuses: Record<EvaluationPointId, EvaluationStatus>;
  notes: string;
}

function createEmptyStatuses(): Record<EvaluationPointId, EvaluationStatus> {
  const out = {} as Record<EvaluationPointId, EvaluationStatus>;
  for (const id of EVALUATION_POINT_IDS) {
    out[id] = 'unchecked';
  }
  return out;
}

function loadStored(fullKey: string | null): StoredEvaluationState {
  if (!fullKey) {
    return { statuses: createEmptyStatuses(), notes: '' };
  }
  try {
    const raw = window.localStorage.getItem(fullKey);
    if (!raw) return { statuses: createEmptyStatuses(), notes: '' };
    const parsed = JSON.parse(raw) as Partial<StoredEvaluationState>;
    const statuses = createEmptyStatuses();
    if (parsed.statuses && typeof parsed.statuses === 'object') {
      for (const id of EVALUATION_POINT_IDS) {
        const val = parsed.statuses[id];
        if (val === 'pass' || val === 'needsWork' || val === 'na' || val === 'unchecked') {
          statuses[id] = val;
        }
      }
    }
    return {
      statuses,
      notes: typeof parsed.notes === 'string' ? parsed.notes : '',
    };
  } catch {
    return { statuses: createEmptyStatuses(), notes: '' };
  }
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

export const ImageEvaluationPanel: React.FC<ImageEvaluationPanelProps> = ({
  simParams,
  simMetrics,
  contextLabel,
  storageKey,
}) => {
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);
  const dict = getDictionary(language);

  const fullStorageKey = storageKey ? `xray-eval:${storageKey}` : null;

  const [statuses, setStatuses] = useState<Record<EvaluationPointId, EvaluationStatus>>(
    () => loadStored(fullStorageKey).statuses
  );
  const [notes, setNotes] = useState<string>(() => loadStored(fullStorageKey).notes);
  const [copied, setCopied] = useState(false);

  // Reload saved evaluation when storageKey changes (e.g. different DICOM file or exam)
  useEffect(() => {
    const loaded = loadStored(fullStorageKey);
    setStatuses(loaded.statuses);
    setNotes(loaded.notes);
  }, [fullStorageKey]);

  // Persist changes safely in localStorage
  useEffect(() => {
    if (!fullStorageKey) return;
    try {
      const payload: StoredEvaluationState = { statuses, notes };
      window.localStorage.setItem(fullStorageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota / private mode storage errors
    }
  }, [fullStorageKey, statuses, notes]);

  const autoHints = useMemo(() => {
    if (!simParams || !simMetrics) return null;
    return getAutoHintsForSimulation(simParams, simMetrics);
  }, [simParams, simMetrics]);

  const score = useMemo(() => computeEvaluationScore(statuses), [statuses]);

  const toggleStatus = (id: EvaluationPointId, next: EvaluationStatus): void => {
    setStatuses((prev) => ({
      ...prev,
      [id]: prev[id] === next ? 'unchecked' : next,
    }));
  };

  const handleReset = (): void => {
    setStatuses(createEmptyStatuses());
    setNotes('');
  };

  const handleCopySummary = async (): Promise<void> => {
    const lines: string[] = [];
    lines.push(`${dict.evaluation.title}${contextLabel ? ` — ${contextLabel}` : ''}`);
    lines.push(
      `${dict.evaluation.scoreLabel}: ${score.passed}/${score.totalApplicable} (${score.percent}%)`
    );
    lines.push('');

    for (const id of EVALUATION_POINT_IDS) {
      const st = statuses[id];
      const badge =
        st === 'pass'
          ? dict.evaluation.pass
          : st === 'needsWork'
            ? dict.evaluation.needsWork
            : st === 'na'
              ? dict.evaluation.na
              : '—';
      lines.push(`• ${dict.evaluation.points[id].title}: ${badge}`);
    }

    if (notes.trim()) {
      lines.push('');
      lines.push(notes.trim());
    }

    const text = lines.join('\n');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // Ignore copy fallback failure
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const ringCircumference = 2 * Math.PI * 22;
  const ringDashOffset = ringCircumference * (1 - score.percent / 100);
  const textBase = projectorMode ? 'text-sm' : 'text-xs';

  return (
    <div className="flex w-full flex-col gap-3 overflow-x-hidden rounded-2xl border border-slate-800 bg-slate-950/95 p-3 text-slate-100">
      {/* Header + Live Score Ring */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 shrink-0 text-cyan-400" />
            <h3 className={`truncate font-bold text-slate-100 ${projectorMode ? 'text-base' : 'text-sm'}`}>
              {dict.evaluation.title}
            </h3>
          </div>
          {contextLabel && (
            <div className="mt-0.5 truncate text-[11px] font-medium text-cyan-300">
              {contextLabel}
            </div>
          )}
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            {dict.evaluation.subtitle}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="relative flex h-14 w-14 items-center justify-center">
            <svg viewBox="0 0 56 56" className="h-14 w-14 -rotate-90">
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke="rgba(148,163,184,0.22)"
                strokeWidth="5"
              />
              <circle
                cx="28"
                cy="28"
                r="22"
                fill="none"
                stroke={
                  score.percent >= 80
                    ? '#34d399'
                    : score.percent >= 50
                      ? '#fbbf24'
                      : '#38bdf8'
                }
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringDashOffset}
                className="transition-all duration-300"
              />
            </svg>
            <span
              dir="ltr"
              className="tabular-nums ltr-unit absolute text-xs font-bold text-slate-100"
            >
              {score.percent}%
            </span>
          </div>
          <div className="text-start">
            <div className="text-[10px] text-slate-400">{dict.evaluation.scoreLabel}</div>
            <div dir="ltr" className="tabular-nums ltr-unit text-sm font-bold text-slate-100">
              {score.passed} / {score.totalApplicable}
            </div>
          </div>
        </div>
      </div>

      {/* Checklist Items */}
      <div className="space-y-2">
        {EVALUATION_POINT_IDS.map((id) => {
          const item = dict.evaluation.points[id];
          const status = statuses[id];
          const hint = autoHints?.[id];

          return (
            <div
              key={id}
              className={`rounded-xl border p-2.5 transition ${
                status === 'pass'
                  ? 'border-emerald-500/40 bg-emerald-950/20'
                  : status === 'needsWork'
                    ? 'border-amber-500/45 bg-amber-950/20'
                    : status === 'na'
                      ? 'border-slate-700/60 bg-slate-900/40 opacity-75'
                      : 'border-slate-800 bg-slate-900/70'
              }`}
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className={`font-semibold text-slate-100 ${textBase}`}>{item.title}</div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                      {item.prompt}
                    </p>
                  </div>
                </div>

                {/* Live Simulation Auto-Hint */}
                {hint && (
                  <div
                    className={`inline-flex flex-wrap items-center gap-1.5 self-start rounded-lg border px-2 py-1 text-[10px] ${
                      hint.status === 'pass'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span className="font-semibold">{dict.evaluation.autoHintLabel}:</span>
                    <span>{resolveKey(dict, hint.detailKey)}</span>
                    {hint.value && (
                      <span
                        dir="ltr"
                        className="tabular-nums ltr-unit rounded bg-slate-950/60 px-1.5 py-0.5 font-semibold"
                      >
                        {hint.value}
                      </span>
                    )}
                  </div>
                )}

                {/* 3 Touch-Friendly Toggle Chips */}
                <div className="mt-1 grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleStatus(id, 'pass')}
                    aria-pressed={status === 'pass'}
                    className={`min-h-9 rounded-lg border px-2 text-[11px] font-semibold transition ${
                      status === 'pass'
                        ? 'border-emerald-400 bg-emerald-500 text-slate-950 shadow-sm'
                        : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-emerald-500/50'
                    }`}
                  >
                    {dict.evaluation.pass}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStatus(id, 'needsWork')}
                    aria-pressed={status === 'needsWork'}
                    className={`min-h-9 rounded-lg border px-2 text-[11px] font-semibold transition ${
                      status === 'needsWork'
                        ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-sm'
                        : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-amber-400/50'
                    }`}
                  >
                    {dict.evaluation.needsWork}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleStatus(id, 'na')}
                    aria-pressed={status === 'na'}
                    className={`min-h-9 rounded-lg border px-2 text-[11px] font-semibold transition ${
                      status === 'na'
                        ? 'border-slate-400 bg-slate-500 text-slate-950 shadow-sm'
                        : 'border-slate-700 bg-slate-950/80 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {dict.evaluation.na}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Notes Textarea */}
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={dict.evaluation.notesPlaceholder}
        rows={3}
        className="w-full resize-y rounded-xl border border-slate-700 bg-slate-900 p-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
      />

      {/* Action Buttons */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleReset}
          className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 font-medium text-slate-200 transition hover:bg-slate-700 ${textBase}`}
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" />
          <span>{dict.evaluation.reset}</span>
        </button>
        <button
          type="button"
          onClick={() => void handleCopySummary()}
          className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 font-bold transition active:scale-[0.98] ${textBase} ${
            copied
              ? 'bg-emerald-500 text-slate-950'
              : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
          }`}
        >
          {copied ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <Copy className="h-4 w-4 shrink-0" />
          )}
          <span>{copied ? dict.evaluation.copied : dict.evaluation.copySummary}</span>
        </button>
      </div>
    </div>
  );
};
