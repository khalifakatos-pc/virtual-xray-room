import { useEffect } from 'react';
import {
  AlertTriangle,
  Calculator,
  Database,
  ScanEye,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';

export interface InfoModalProps {
  open: boolean;
  onClose: () => void;
}

export function InfoModal({ open, onClose }: InfoModalProps) {
  const language = useLabStore((s) => s.language);
  const dict = getDictionary(language);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const sections = [
    {
      key: 'educationalUse',
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.educationalUse,
      tone: 'border-amber-500/40 bg-amber-500/10',
    },
    {
      key: 'nistData',
      icon: <Database className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.nistData,
      tone: 'border-slate-700/80 bg-slate-900/80',
    },
    {
      key: 'simplifiedFormulas',
      icon: <Calculator className="h-4 w-4 shrink-0 text-sky-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.simplifiedFormulas,
      tone: 'border-slate-700/80 bg-slate-900/80',
    },
    {
      key: 'blurScaleDisclosure',
      icon: <ScanEye className="h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.blurScaleDisclosure,
      tone: 'border-slate-700/80 bg-slate-900/80',
    },
    {
      key: 'proceduralDetailDisclosure',
      icon: <Sparkles className="h-4 w-4 shrink-0 text-teal-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.proceduralDetailDisclosure,
      tone: 'border-slate-700/80 bg-slate-900/80',
    },
    {
      key: 'offlinePwa',
      icon: <WifiOff className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />,
      text: dict.disclaimer.sections.offlinePwa,
      tone: 'border-slate-700/80 bg-slate-900/80',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disclaimer-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h2 id="disclaimer-modal-title" className="text-base font-semibold text-slate-100">
              {dict.disclaimer.title}
            </h2>
            <p className="mt-0.5 text-xs text-cyan-300/90">{dict.app.educationalBadge}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={dict.disclaimer.close}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/80 text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="clinical-scroll space-y-2.5 overflow-y-auto px-5 py-4">
          {sections.map((item) => (
            <div
              key={item.key}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-sm leading-relaxed text-slate-200 ${item.tone}`}
            >
              <div className="mt-0.5">{item.icon}</div>
              <p>{item.text}</p>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-slate-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-lg bg-cyan-500 px-4 text-sm font-semibold text-slate-950 hover:bg-cyan-400 transition cursor-pointer"
          >
            {dict.disclaimer.close}
          </button>
        </div>
      </div>
    </div>
  );
}
