import { useEffect } from 'react';
import { getDictionary } from './i18n';
import { useLabStore } from './store/useLabStore';

export function App() {
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);
  const dict = getDictionary(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);

  return (
    <main
      className={`min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6 ${
        projectorMode ? 'projector-mode' : ''
      }`}
    >
      <div className="max-w-lg text-center space-y-3 border border-slate-800 rounded-2xl bg-slate-900/70 p-6">
        <h1 className="text-2xl font-semibold text-cyan-300">{dict.app.title}</h1>
        <p className="text-sm text-slate-300">{dict.app.subtitle}</p>
        <p className="text-xs text-amber-300/90">{dict.app.educationalBadge}</p>
      </div>
    </main>
  );
}

export default App;
