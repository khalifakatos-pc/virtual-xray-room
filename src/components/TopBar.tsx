import { useEffect } from 'react';
import {
  Activity,
  Box,
  ClipboardCheck,
  FileImage,
  Flame,
  Info,
  Languages,
  Monitor,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import type { LabMode } from '../types/lab';

export interface TopBarProps {
  onOpenInfo: () => void;
}

const MODE_ORDER: LabMode[] = ['room', 'tube', 'physics', 'scenarios', 'dicom'];

function ModeIcon({ mode }: { mode: LabMode }) {
  switch (mode) {
    case 'room':
      return <Box className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'tube':
      return <Flame className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'physics':
      return <Activity className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'scenarios':
      return <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'dicom':
      return <FileImage className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export function TopBar({ onOpenInfo }: TopBarProps) {
  const mode = useLabStore((s) => s.mode);
  const setMode = useLabStore((s) => s.setMode);
  const language = useLabStore((s) => s.language);
  const setLanguage = useLabStore((s) => s.setLanguage);
  const projectorMode = useLabStore((s) => s.projectorMode);
  const toggleProjectorMode = useLabStore((s) => s.toggleProjectorMode);
  const audioEnabled = useLabStore((s) => s.audioEnabled);
  const toggleAudio = useLabStore((s) => s.toggleAudio);

  const dict = getDictionary(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  const handleToggleLanguage = () => {
    setLanguage(language === 'ar' ? 'en' : 'ar');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2 px-3 py-2 lg:px-4">
        {/* Brand */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-300">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <circle cx="12" cy="12" r="2.2" />
              <path d="M12 9.2 8.2 3.8a8.5 8.5 0 0 1 7.6 0L12 9.2Z" />
              <path d="M14.4 13.4 20 15.2a8.5 8.5 0 0 1-3.8 6.4l-1.8-8.2Z" />
              <path d="M9.6 13.4 7.8 21.6A8.5 8.5 0 0 1 4 15.2l5.6-1.8Z" />
            </svg>
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-slate-100 lg:text-base">
              {dict.app.title}
            </h1>
            <p className="hidden truncate text-[11px] text-slate-400 xl:block">
              {dict.app.subtitle}
            </p>
          </div>
        </div>

        {/* Desktop Mode Tabs */}
        <nav
          aria-label={dict.app.title}
          className="hidden lg:flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1"
        >
          {MODE_ORDER.map((m) => {
            const active = mode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-400/50'
                    : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                <ModeIcon mode={m} />
                <span>{dict.modes[m]}</span>
              </button>
            );
          })}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleLanguage}
            aria-label={dict.topBar.languageToggle}
            title={dict.topBar.languageToggle}
            className="flex h-9 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 text-xs font-semibold text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition cursor-pointer"
          >
            <Languages className="h-3.5 w-3.5 shrink-0 text-cyan-300" aria-hidden="true" />
            <span dir="ltr" className="ltr-unit">
              {dict.topBar.languageToggle}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleProjectorMode}
            aria-pressed={projectorMode}
            aria-label={dict.topBar.projectorMode}
            title={dict.topBar.projectorMode}
            className={`flex h-9 w-9 sm:w-auto items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium transition cursor-pointer ${
              projectorMode
                ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-slate-100'
            }`}
          >
            <Monitor className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline whitespace-nowrap">{dict.topBar.projectorMode}</span>
          </button>

          <button
            type="button"
            onClick={toggleAudio}
            aria-pressed={audioEnabled}
            aria-label={audioEnabled ? dict.topBar.audioOn : dict.topBar.audioOff}
            title={audioEnabled ? dict.topBar.audioOn : dict.topBar.audioOff}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border transition cursor-pointer ${
              audioEnabled
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200'
            }`}
          >
            {audioEnabled ? (
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenInfo}
            aria-label={dict.topBar.info}
            title={dict.topBar.info}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200 transition cursor-pointer"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mobile Scrollable Mode Pills (zero page horizontal overflow at 360px) */}
      <nav
        aria-label={dict.app.title}
        className="flex lg:hidden items-center gap-1.5 overflow-x-auto border-t border-slate-800/80 bg-slate-950/90 px-3 py-1.5 clinical-scroll"
      >
        {MODE_ORDER.map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              aria-pressed={active}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium min-h-9 transition whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-400/50'
                  : 'bg-slate-900/90 text-slate-300 border border-slate-800'
              }`}
            >
              <ModeIcon mode={m} />
              <span>{dict.modes[m]}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
