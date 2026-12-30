import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Sparkles,
  UserCheck,
  Wind,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import { getPositioningGuide } from '../physics/positioningGuides';

export interface PositioningGuideCardProps {
  defaultExpanded?: boolean;
  compact?: boolean;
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

export const PositioningGuideCard: React.FC<PositioningGuideCardProps> = ({
  defaultExpanded = false,
  compact = false,
}) => {
  const params = useLabStore((s) => s.params);
  const updateParams = useLabStore((s) => s.updateParams);
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);

  const dict = getDictionary(language);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [appliedToast, setAppliedToast] = useState(false);

  const guide = useMemo(
    () => getPositioningGuide(params.exam, params.projection),
    [params.exam, params.projection]
  );

  const rec = guide.recommended;
  const textBase = projectorMode ? 'text-sm' : compact ? 'text-[11px]' : 'text-xs';

  const handleApply = (): void => {
    updateParams({
      ...rec,
      offsetXCm: 0,
      offsetYCm: 0,
      angleCCDeg: rec.angleCCDeg ?? 0,
      angleMLDeg: rec.angleMLDeg ?? 0,
    });
    setAppliedToast(true);
    window.setTimeout(() => setAppliedToast(false), 2000);
  };

  return (
    <section className="w-full overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/90 shadow-sm">
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-start transition hover:bg-slate-800/70"
      >
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen className="h-4 w-4 shrink-0 text-cyan-400" />
          <span className={`truncate font-bold text-slate-100 ${textBase}`}>
            {dict.guides.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
            <span>{dict.exams[params.exam].shortName}</span>
            <span dir="ltr" className="tabular-nums ltr-unit">{guide.projection}</span>
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cyan-300">
          <span className="hidden sm:inline">
            {expanded ? dict.guides.hideGuide : dict.guides.showGuide}
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </span>
      </button>

      {/* Expandable Body */}
      {expanded && (
        <div className="space-y-3 border-t border-slate-800 p-3">
          {/* Recommended Technique Strip */}
          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
            {rec.station && (
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-semibold text-slate-200">
                {rec.station === 'bucky' ? 'Bucky' : 'Table'}
              </span>
            )}
            {rec.kvp !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-300"
              >
                {rec.kvp} kVp
              </span>
            )}
            {rec.mas !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300"
              >
                {rec.mas} mAs
              </span>
            )}
            {rec.sidCm !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-slate-800 px-2 py-0.5 text-slate-200"
              >
                SID {rec.sidCm} cm
              </span>
            )}
            {rec.grid !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-slate-800 px-2 py-0.5 text-slate-200"
              >
                Grid: <span className="font-semibold">{rec.grid === 'off' ? 'Off' : rec.grid}</span>
              </span>
            )}
            {rec.focalSpot !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-slate-800 px-2 py-0.5 text-amber-200"
              >
                {rec.focalSpot === 'small' ? '0.6 mm' : '1.2 mm'}
              </span>
            )}
            {rec.collimationWCm !== undefined && rec.collimationHCm !== undefined && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-slate-800 px-2 py-0.5 text-slate-200"
              >
                {rec.collimationWCm}×{rec.collimationHCm} cm
              </span>
            )}
            {rec.angleCCDeg !== undefined && rec.angleCCDeg !== 0 && (
              <span
                dir="ltr"
                className="tabular-nums ltr-unit rounded-md bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300"
              >
                CC {rec.angleCCDeg > 0 ? `+${rec.angleCCDeg}` : rec.angleCCDeg}°
              </span>
            )}
          </div>

          {/* Position, Central Ray, Collimation, Respiration */}
          <div className={`grid grid-cols-1 gap-2 ${compact ? '' : 'sm:grid-cols-2'}`}>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.guides.patientPosition}</span>
              </div>
              <p className={`leading-relaxed text-slate-200 ${textBase}`}>
                {resolveKey(dict, guide.positionKey)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <Crosshair className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.guides.centralRay}</span>
              </div>
              <p className={`leading-relaxed text-slate-200 ${textBase}`}>
                {resolveKey(dict, guide.crKey)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="mb-1 text-[11px] font-semibold text-slate-300">
                {dict.guides.collimation}
              </div>
              <p className={`leading-relaxed text-slate-300 ${textBase}`}>
                {resolveKey(dict, guide.collimationKey)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Wind className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.guides.respiration}</span>
              </div>
              <p className={`leading-relaxed text-slate-300 ${textBase}`}>
                {resolveKey(dict, guide.respirationKey)}
              </p>
            </div>
          </div>

          {/* Criteria & Common Errors */}
          <div className="space-y-2">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 p-2.5">
              <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.guides.criteriaTitle}</span>
              </h4>
              <ul className={`space-y-1 text-emerald-50/90 ${textBase}`}>
                {guide.criteriaKeys.map((key) => (
                  <li key={key} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <span className="leading-relaxed">{resolveKey(dict, key)}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-2.5">
              <h4 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{dict.guides.commonErrorsTitle}</span>
              </h4>
              <ul className={`space-y-1 text-amber-50/90 ${textBase}`}>
                {guide.commonErrorsKeys.map((key) => (
                  <li key={key} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                    <span className="leading-relaxed">{resolveKey(dict, key)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Apply Recommended Button */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApply}
              className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 font-bold text-slate-950 shadow-sm transition hover:bg-cyan-400 active:scale-[0.98] ${textBase}`}
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>{dict.guides.applyRecommended}</span>
            </button>
            {appliedToast && (
              <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
                {dict.guides.appliedNotice}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
