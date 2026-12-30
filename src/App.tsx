import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ClipboardCheck,
  Compass,
  Info,
  PanelRightClose,
  PanelRightOpen,
  ScanLine,
  SlidersHorizontal,
  Stethoscope,
  X,
} from 'lucide-react';
import { ConsolePanel } from './components/ConsolePanel';
import { DicomViewer } from './components/DicomViewer';
import { InfoModal } from './components/InfoModal';
import { MobileSheet, type MobileSheetTab } from './components/MobileSheet';
import { PhysicsLab } from './components/PhysicsLab';
import { RadiographViewer, type LiveRadiographPreview } from './components/RadiographViewer';
import { ScenariosPanel } from './components/ScenariosPanel';
import { TopBar } from './components/TopBar';
import { TubeInspector } from './components/TubeInspector';
import { Viewport } from './components/Viewport';
import { getDictionary } from './i18n';
import { computeDoseMetrics } from './physics/dosimetry';
import { generateSpectrum } from './physics/spectrum';
import { renderRadiograph } from './physics/xrayShader';
import { useLabStore } from './store/useLabStore';
import type { CaptureSlot, MachineParams } from './types/lab';
import { playExposureSequence } from './utils/audio';

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

function paramsSignature(p: MachineParams): string {
  return [
    p.station,
    p.exam,
    p.projection,
    p.kvp,
    p.mas,
    p.sidCm,
    p.oidCm,
    p.offsetXCm,
    p.offsetYCm,
    p.angleCCDeg,
    p.angleMLDeg,
    p.collimationWCm,
    p.collimationHCm,
    p.addedFilterMm,
    p.grid,
    p.focalSpot,
    p.blurScale,
    p.displayMode,
    p.implantEnabled ? 1 : 0,
    p.proceduralDetail ? 1 : 0,
  ].join('|');
}

function buildCaptureSlot(
  id: string,
  label: string,
  params: MachineParams,
  res: ReturnType<typeof renderRadiograph>
): CaptureSlot {
  return {
    id,
    label,
    params: { ...params },
    metrics: { ...res.metrics },
    width: res.width,
    height: res.height,
    normalized: res.normalized,
    rawDose: res.rawDose,
    saturatedMask: res.saturatedMask,
    starvedMask: res.starvedMask,
    windowWidth: 1,
    windowLevel: 0.5,
    inverted: false,
    timestamp: Date.now(),
  };
}

export function App() {
  const params = useLabStore((s) => s.params);
  const mode = useLabStore((s) => s.mode);
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);
  const audioEnabled = useLabStore((s) => s.audioEnabled);
  const captures = useLabStore((s) => s.captures);
  const addCapture = useLabStore((s) => s.addCapture);
  const updateParams = useLabStore((s) => s.updateParams);

  const dict = useMemo(() => getDictionary(language), [language]);
  const isDesktop = useIsDesktop();

  const [infoOpen, setInfoOpen] = useState(false);
  const [disclaimerDismissed, setDisclaimerDismissed] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [desktopSideTab, setDesktopSideTab] = useState<'image' | 'console'>('image');
  const [scenarioStageTab, setScenarioStageTab] = useState<'room' | 'image'>('room');
  const [mobileRoomTab, setMobileRoomTab] = useState<string>('control');
  const [mobileScenarioTab, setMobileScenarioTab] = useState<string>('scenarios');
  const [mobileTubeTab, setMobileTubeTab] = useState<string>('tube');

  const [exposePulseNonce, setExposePulseNonce] = useState(0);
  const [testFireNonce, setTestFireNonce] = useState(0);
  const [isRendering, setIsRendering] = useState(false);
  const [livePreview, setLivePreview] = useState<LiveRadiographPreview | null>(null);

  const didInitRef = useRef(false);
  const captureSeqRef = useRef(0);
  const lastPreviewSigRef = useRef<string>('');
  const previewReqIdRef = useRef(0);
  const exposePendingRef = useRef(false);
  const latestParamsRef = useRef<MachineParams>(params);
  latestParamsRef.current = params;

  // Keep document root direction, language, and projector-mode class synced
  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    document.documentElement.classList.toggle('projector-mode', projectorMode);
  }, [projectorMode]);

  const spectrum = useMemo(
    () => generateSpectrum(params.kvp, params.mas, params.addedFilterMm, 'high-frequency'),
    [params.kvp, params.mas, params.addedFilterMm]
  );
  const metrics = useMemo(() => computeDoseMetrics(params, spectrum), [params, spectrum]);

  // Frame-1 pre-captured Chest PA shot so RadiographViewer is immediately alive on load
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    const initParams = { ...useLabStore.getState().params };
    const initDict = getDictionary(useLabStore.getState().language);
    lastPreviewSigRef.current = paramsSignature(initParams);

    const result = renderRadiograph(initParams, { resolution: 256, seed: 42 });
    captureSeqRef.current = 1;
    const label = `${initDict.exams[initParams.exam].shortName} ${initParams.projection} #1`;
    addCapture(buildCaptureSlot(`cap-1-${Date.now()}`, label, initParams, result));
  }, [addCapture]);

  // Debounced live 256x256 preview when machine parameters change after mount
  const sig = useMemo(() => paramsSignature(params), [params]);
  useEffect(() => {
    if (!didInitRef.current) return;
    if (sig === lastPreviewSigRef.current) return;
    lastPreviewSigRef.current = sig;

    const reqId = ++previewReqIdRef.current;
    const snapshot = { ...params };
    const timer = window.setTimeout(() => {
      if (reqId !== previewReqIdRef.current) return;
      const preview = renderRadiograph(snapshot, { resolution: 256, seed: 42 });
      if (reqId !== previewReqIdRef.current) return;
      setLivePreview({
        width: preview.width,
        height: preview.height,
        normalized: preview.normalized,
        saturatedMask: preview.saturatedMask,
        starvedMask: preview.starvedMask,
        params: snapshot,
        metrics: preview.metrics,
        backend: preview.backend,
      });
    }, 95);

    return () => {
      window.clearTimeout(timer);
    };
  }, [sig, params]);

  const handleExpose = useCallback(() => {
    if (exposePendingRef.current) return;
    exposePendingRef.current = true;

    setExposePulseNonce((n) => n + 1);
    setIsRendering(true);

    // Cancel any queued live preview so stale preview never replaces the crisp capture
    previewReqIdRef.current += 1;

    playExposureSequence(audioEnabled, () => {
      const executeCapture = () => {
        try {
          const snapshot = { ...latestParamsRef.current };
          const curLang = useLabStore.getState().language;
          const curDict = getDictionary(curLang);
          const nextSeq = captureSeqRef.current + 1;
          captureSeqRef.current = nextSeq;
          lastPreviewSigRef.current = paramsSignature(snapshot);

          const result = renderRadiograph(snapshot, {
            resolution: 512,
            seed: 42 + nextSeq,
          });
          const label = `${curDict.exams[snapshot.exam].shortName} ${snapshot.projection} #${nextSeq}`;
          addCapture(buildCaptureSlot(`cap-${nextSeq}-${Date.now()}`, label, snapshot, result));
          setLivePreview(null);

          if (!isDesktop && useLabStore.getState().mode === 'room') {
            setMobileRoomTab('image');
          }
          if (isDesktop && useLabStore.getState().mode === 'room' && panelCollapsed) {
            setPanelCollapsed(false);
          }
          if (isDesktop && useLabStore.getState().mode === 'room') {
            setDesktopSideTab('image');
          }
        } finally {
          exposePendingRef.current = false;
          setIsRendering(false);
        }
      };

      // Yield a paint frame so the exposure pulse and spinner show immediately
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => window.setTimeout(executeCapture, 0));
      } else {
        executeCapture();
      }
    });
  }, [audioEnabled, addCapture, isDesktop, panelCollapsed]);

  const handleTestFire = useCallback(() => {
    setTestFireNonce((n) => n + 1);
    playExposureSequence(audioEnabled);
  }, [audioEnabled]);

  const handleDragTubeParams = useCallback(
    (patch: Partial<MachineParams>) => {
      updateParams(patch);
    },
    [updateParams]
  );

  const eiBadgeClass =
    metrics.eiStatus === 'optimal'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : metrics.eiStatus === 'under'
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
        : 'border-rose-500/40 bg-rose-500/15 text-rose-300';

  const mobileRoomTabs: MobileSheetTab[] = useMemo(
    () => [
      {
        id: 'control',
        label: dict.mobile.controls,
        icon: <SlidersHorizontal className="h-4 w-4" />,
        content: (
          <ConsolePanel
            metrics={metrics}
            onExpose={handleExpose}
            isRendering={isRendering}
            section="technique"
          />
        ),
      },
      {
        id: 'image',
        label: dict.mobile.radiograph,
        icon: <ScanLine className="h-4 w-4" />,
        badge: captures.length > 0 ? captures.length : undefined,
        content: (
          <RadiographViewer
            onExpose={handleExpose}
            isRendering={isRendering}
            livePreview={livePreview}
          />
        ),
      },
      {
        id: 'positioning',
        label: dict.mobile.positioning,
        icon: <Compass className="h-4 w-4" />,
        content: (
          <ConsolePanel
            metrics={metrics}
            onExpose={handleExpose}
            isRendering={isRendering}
            section="positioning"
          />
        ),
      },
      {
        id: 'dose',
        label: dict.mobile.dose,
        icon: <Activity className="h-4 w-4" />,
        content: (
          <ConsolePanel
            metrics={metrics}
            onExpose={handleExpose}
            isRendering={isRendering}
            section="dose"
          />
        ),
      },
    ],
    [dict, metrics, handleExpose, isRendering, captures.length, livePreview]
  );

  const mobileScenarioTabs: MobileSheetTab[] = useMemo(
    () => [
      {
        id: 'scenarios',
        label: dict.modes.scenarios,
        icon: <ClipboardCheck className="h-4 w-4" />,
        content: <ScenariosPanel onRunExpose={handleExpose} />,
      },
      {
        id: 'image',
        label: dict.mobile.radiograph,
        icon: <ScanLine className="h-4 w-4" />,
        badge: captures.length > 0 ? captures.length : undefined,
        content: (
          <RadiographViewer
            onExpose={handleExpose}
            isRendering={isRendering}
            livePreview={livePreview}
          />
        ),
      },
    ],
    [dict, handleExpose, captures.length, isRendering, livePreview]
  );

  const mobileTubeTabs: MobileSheetTab[] = useMemo(
    () => [
      {
        id: 'tube',
        label: dict.tube.title,
        icon: <Stethoscope className="h-4 w-4" />,
        content: <TubeInspector onTestFire={handleTestFire} />,
      },
    ],
    [dict.tube.title, handleTestFire]
  );

  return (
    <div className="flex h-[100dvh] w-full max-w-full flex-col overflow-hidden bg-[#0b1120] text-slate-100">
      <TopBar onOpenInfo={() => setInfoOpen(true)} />

      {!disclaimerDismissed && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/90 px-3 py-1 text-[11px] text-slate-300">
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="flex min-w-0 items-center gap-1.5 text-start hover:text-cyan-300 transition-colors"
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="truncate">{dict.app.educationalBadge} — {dict.app.educationalNotice}</span>
          </button>
          <button
            type="button"
            onClick={() => setDisclaimerDismissed(true)}
            aria-label={dict.app.dismiss}
            className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-hidden">
        {/* PHYSICS LAB (Desktop & Mobile) */}
        {mode === 'physics' && (
          <div className="clinical-scroll h-full w-full overflow-y-auto overflow-x-hidden px-3 py-4 lg:px-6">
            <div className="mx-auto max-w-7xl">
              <PhysicsLab />
            </div>
          </div>
        )}

        {/* REAL PATIENT / DICOM VIEWER (Desktop & Mobile) */}
        {mode === 'dicom' && (
          <div className="clinical-scroll flex-1 min-h-0 h-full w-full overflow-y-auto overflow-x-hidden">
            <DicomViewer />
          </div>
        )}

        {/* DESKTOP >= 1024px */}
        {isDesktop && mode === 'room' && (
          <div className="flex h-full min-h-0 w-full overflow-hidden">
            <div className="relative min-w-0 flex-1 overflow-hidden">
              <Viewport
                mode="room"
                exposePulseNonce={exposePulseNonce}
                testFireNonce={testFireNonce}
                onExpose={handleExpose}
                onDragTubeParams={handleDragTubeParams}
              />
              <button
                type="button"
                onClick={() => setPanelCollapsed((v) => !v)}
                aria-label={panelCollapsed ? dict.topBar.expandPanel : dict.topBar.collapsePanel}
                title={panelCollapsed ? dict.topBar.expandPanel : dict.topBar.collapsePanel}
                className="absolute end-3 top-14 z-20 inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/85 px-2.5 py-1.5 text-xs font-medium text-slate-200 backdrop-blur-sm hover:border-cyan-500/60 hover:text-cyan-200 transition-colors"
              >
                {panelCollapsed ? (
                  <PanelRightOpen className="h-4 w-4" />
                ) : (
                  <PanelRightClose className="h-4 w-4" />
                )}
                <span>{panelCollapsed ? dict.topBar.expandPanel : dict.topBar.collapsePanel}</span>
              </button>
            </div>

            {!panelCollapsed && (
              <aside className="flex h-full w-[40%] min-w-[390px] max-w-[600px] shrink-0 flex-col border-s border-slate-800 bg-slate-950/95">
                {/* Compact telemetry ribbon */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-800/90 bg-slate-900/80 px-3 py-1.5 text-xs">
                  <div className="flex min-w-0 items-center gap-2 overflow-hidden">
                    <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 text-slate-200">
                      <span dir="ltr" className="tabular-nums ltr-unit">{params.kvp} kVp</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 text-slate-200">
                      <span dir="ltr" className="tabular-nums ltr-unit">{params.mas} mAs</span>
                    </span>
                    <span className="hidden xl:inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950/70 px-1.5 py-0.5 text-slate-300">
                      <span dir="ltr" className="tabular-nums ltr-unit">
                        DAP {metrics.dapUGym2.toFixed(1)} µGy·m²
                      </span>
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-2 py-0.5 font-semibold ${eiBadgeClass}`}
                  >
                    <span dir="ltr" className="tabular-nums ltr-unit">EI {Math.round(metrics.ei)}</span>
                  </span>
                </div>

                {/* Sub-tabs: Radiograph vs Console */}
                <div className="grid grid-cols-2 border-b border-slate-800 bg-slate-900/60 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setDesktopSideTab('image')}
                    className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                      desktopSideTab === 'image'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    <span>{dict.viewer.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDesktopSideTab('console')}
                    className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                      desktopSideTab === 'console'
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 border border-transparent'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>{dict.mobile.controls}</span>
                  </button>
                </div>

                <div className="clinical-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3">
                  {desktopSideTab === 'image' ? (
                    <RadiographViewer
                      onExpose={handleExpose}
                      isRendering={isRendering}
                      livePreview={livePreview}
                    />
                  ) : (
                    <ConsolePanel
                      metrics={metrics}
                      onExpose={handleExpose}
                      isRendering={isRendering}
                      section="all"
                    />
                  )}
                </div>
              </aside>
            )}
          </div>
        )}

        {isDesktop && mode === 'tube' && (
          <div className="flex h-full min-h-0 w-full overflow-hidden">
            <div className="min-w-0 flex-1 overflow-hidden">
              <Viewport
                mode="tube"
                exposePulseNonce={exposePulseNonce}
                testFireNonce={testFireNonce}
              />
            </div>
            <aside className="clinical-scroll h-full w-[38%] min-w-[360px] max-w-[520px] shrink-0 overflow-y-auto overflow-x-hidden border-s border-slate-800 bg-slate-950/95 p-3">
              <TubeInspector onTestFire={handleTestFire} />
            </aside>
          </div>
        )}

        {isDesktop && mode === 'scenarios' && (
          <div className="flex h-full min-h-0 w-full overflow-hidden">
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="flex items-center gap-1 border-b border-slate-800 bg-slate-900/70 px-3 py-1.5">
                <button
                  type="button"
                  onClick={() => setScenarioStageTab('room')}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                    scenarioStageTab === 'room'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>{dict.modes.room}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScenarioStageTab('image')}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors ${
                    scenarioStageTab === 'image'
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-500/40'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  <span>{dict.viewer.title}</span>
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                {scenarioStageTab === 'room' ? (
                  <Viewport
                    mode="room"
                    exposePulseNonce={exposePulseNonce}
                    testFireNonce={testFireNonce}
                    onExpose={handleExpose}
                    onDragTubeParams={handleDragTubeParams}
                  />
                ) : (
                  <div className="clinical-scroll h-full overflow-y-auto overflow-x-hidden p-3">
                    <RadiographViewer
                      onExpose={handleExpose}
                      isRendering={isRendering}
                      livePreview={livePreview}
                    />
                  </div>
                )}
              </div>
            </div>

            <aside className="clinical-scroll h-full w-[45%] min-w-[380px] max-w-[640px] shrink-0 overflow-y-auto overflow-x-hidden border-s border-slate-800 bg-slate-950/95 p-3">
              <ScenariosPanel onRunExpose={handleExpose} />
            </aside>
          </div>
        )}

        {/* MOBILE < 1024px (reserve exact 46dvh bottom padding for MobileSheet default half snap so Viewport never clips regardless of header/projector height) */}
        {!isDesktop && mode === 'room' && (
          <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden pb-[46dvh]">
            <div className="min-h-0 w-full flex-1 overflow-hidden">
              <Viewport
                mode="room"
                exposePulseNonce={exposePulseNonce}
                testFireNonce={testFireNonce}
                onExpose={handleExpose}
                onDragTubeParams={handleDragTubeParams}
                compact
              />
            </div>
            <MobileSheet
              tabs={mobileRoomTabs}
              activeTab={mobileRoomTab}
              onTabChange={setMobileRoomTab}
            />
          </div>
        )}

        {!isDesktop && mode === 'tube' && (
          <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden pb-[46dvh]">
            <div className="min-h-0 w-full flex-1 overflow-hidden">
              <Viewport
                mode="tube"
                exposePulseNonce={exposePulseNonce}
                testFireNonce={testFireNonce}
                compact
              />
            </div>
            <MobileSheet
              tabs={mobileTubeTabs}
              activeTab={mobileTubeTab}
              onTabChange={setMobileTubeTab}
            />
          </div>
        )}

        {!isDesktop && mode === 'scenarios' && (
          <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden pb-[46dvh]">
            <div className="min-h-0 w-full flex-1 overflow-hidden">
              <Viewport
                mode="room"
                exposePulseNonce={exposePulseNonce}
                testFireNonce={testFireNonce}
                onExpose={handleExpose}
                onDragTubeParams={handleDragTubeParams}
                compact
              />
            </div>
            <MobileSheet
              tabs={mobileScenarioTabs}
              activeTab={mobileScenarioTab}
              onTabChange={setMobileScenarioTab}
            />
          </div>
        )}
      </main>

      <InfoModal open={infoOpen} onClose={() => setInfoOpen(false)} />
    </div>
  );
}

export default App;
