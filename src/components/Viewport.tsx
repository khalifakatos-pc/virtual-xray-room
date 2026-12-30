import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Crosshair,
  Eye,
  Hand,
  Monitor,
  Move3d,
  Orbit,
  RotateCcw,
  Scan,
  Zap,
} from 'lucide-react';
import type { CameraPreset, MachineParams } from '../types/lab';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import { RoomSceneController } from '../scene/roomScene';
import { TubeCutawayController } from '../scene/tubeCutawayScene';

export interface ViewportProps {
  mode: 'room' | 'tube';
  exposePulseNonce: number;
  testFireNonce: number;
  onExpose?: () => void;
  onDragTubeParams?: (patch: Partial<MachineParams>) => void;
  compact?: boolean;
}

export const Viewport: React.FC<ViewportProps> = ({
  mode,
  exposePulseNonce,
  testFireNonce,
  onExpose,
  onDragTubeParams,
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<RoomSceneController | null>(null);
  const tubeRef = useRef<TubeCutawayController | null>(null);

  const params = useLabStore((s) => s.params);
  const dragMode = useLabStore((s) => s.dragMode);
  const setDragMode = useLabStore((s) => s.setDragMode);
  const cameraPreset = useLabStore((s) => s.cameraPreset);
  const setCameraPreset = useLabStore((s) => s.setCameraPreset);
  const selectedTubePart = useLabStore((s) => s.selectedTubePart);
  const setSelectedTubePart = useLabStore((s) => s.setSelectedTubePart);
  const language = useLabStore((s) => s.language);
  const projectorMode = useLabStore((s) => s.projectorMode);
  const updateParams = useLabStore((s) => s.updateParams);
  const autoCenterTube = useLabStore((s) => s.autoCenterTube);

  const dict = getDictionary(language);
  const [webglError, setWebglError] = useState(false);

  // Keep latest callbacks/params accessible in imperative Three.js listeners without remounting
  const onDragRef = useRef(onDragTubeParams);
  const updateParamsRef = useRef(updateParams);
  const setSelectedPartRef = useRef(setSelectedTubePart);
  const paramsRef = useRef(params);
  const dragModeRef = useRef(dragMode);
  const lastExposeNonceRef = useRef(exposePulseNonce);
  const lastTestFireNonceRef = useRef(testFireNonce);

  useEffect(() => {
    onDragRef.current = onDragTubeParams;
    updateParamsRef.current = updateParams;
    setSelectedPartRef.current = setSelectedTubePart;
    paramsRef.current = params;
    dragModeRef.current = dragMode;
  });

  // Mount & dispose active Three.js scene controller cleanly per mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    setWebglError(false);
    lastExposeNonceRef.current = exposePulseNonce;
    lastTestFireNonceRef.current = testFireNonce;

    if (mode === 'room') {
      try {
        const controller = new RoomSceneController(el, {
          onDragTubeParams: (patch) => {
            if (onDragRef.current) {
              onDragRef.current(patch);
            } else {
              updateParamsRef.current(patch);
            }
          },
        });
        if (!el.querySelector('canvas')) {
          controller.dispose();
          setWebglError(true);
          return;
        }
        roomRef.current = controller;
        controller.syncParams(paramsRef.current);
        controller.setDragMode(dragModeRef.current);
      } catch {
        setWebglError(true);
        return;
      }

      return () => {
        roomRef.current?.dispose();
        roomRef.current = null;
      };
    }

    // mode === 'tube'
    try {
      const controller = new TubeCutawayController(el, {
        onSelectPart: (part) => {
          setSelectedPartRef.current(part);
        },
      });
      if (!el.querySelector('canvas')) {
        controller.dispose();
        setWebglError(true);
        return;
      }
      tubeRef.current = controller;
      controller.syncParams(paramsRef.current);
      controller.focusPart(selectedTubePart);
    } catch {
      setWebglError(true);
      return;
    }

    return () => {
      tubeRef.current?.dispose();
      tubeRef.current = null;
    };
    // Intentionally mount/dispose only on mode switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Sync machine parameters to active 3D scene
  useEffect(() => {
    if (mode === 'room') {
      roomRef.current?.syncParams(params);
    } else {
      tubeRef.current?.syncParams(params);
    }
  }, [mode, params]);

  // Sync drag mode in room scene
  useEffect(() => {
    if (mode === 'room') {
      roomRef.current?.setDragMode(dragMode);
    }
  }, [mode, dragMode]);

  // Sync camera preset in room scene
  useEffect(() => {
    if (mode === 'room') {
      roomRef.current?.setCameraPreset(cameraPreset);
    }
  }, [mode, cameraPreset]);

  // Sync selected part highlight & focus in tube cutaway scene
  useEffect(() => {
    if (mode === 'tube') {
      tubeRef.current?.focusPart(selectedTubePart);
    }
  }, [mode, selectedTubePart]);

  // Trigger exposure beam pulse when nonce increments
  useEffect(() => {
    if (mode !== 'room') return;
    if (exposePulseNonce > 0 && exposePulseNonce !== lastExposeNonceRef.current) {
      lastExposeNonceRef.current = exposePulseNonce;
      roomRef.current?.triggerExposurePulse();
    }
  }, [mode, exposePulseNonce]);

  // Trigger tube cutaway test fire when nonce increments
  useEffect(() => {
    if (mode !== 'tube') return;
    if (testFireNonce > 0 && testFireNonce !== lastTestFireNonceRef.current) {
      lastTestFireNonceRef.current = testFireNonce;
      tubeRef.current?.triggerTestFire();
    }
  }, [mode, testFireNonce]);

  // Ensure scene resizes cleanly when compact layout toggles
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (mode === 'room') roomRef.current?.resize();
      else tubeRef.current?.resize();
    });
    return () => cancelAnimationFrame(id);
  }, [mode, compact]);

  const handlePresetClick = (preset: CameraPreset): void => {
    setCameraPreset(preset);
    roomRef.current?.setCameraPreset(preset);
  };

  const handleLocalTestFire = (): void => {
    tubeRef.current?.triggerTestFire();
  };

  const presetItems: Array<{ id: CameraPreset; label: string; icon: React.ReactNode }> = [
    { id: 'room', label: dict.viewport.roomView, icon: <Camera className="w-3.5 h-3.5" /> },
    { id: 'beamEye', label: dict.viewport.beamEye, icon: <Crosshair className="w-3.5 h-3.5" /> },
    { id: 'console', label: dict.viewport.consoleView, icon: <Monitor className="w-3.5 h-3.5" /> },
    { id: 'side', label: dict.viewport.sideView, icon: <Eye className="w-3.5 h-3.5" /> },
  ];

  const baseText = projectorMode ? 'text-sm font-semibold' : 'text-xs font-medium';

  return (
    <div
      className={`relative w-full h-full overflow-hidden select-none ${
        mode === 'tube' ? 'bg-slate-950' : 'bg-[#c8d5e3]'
      }`}
    >
      {/* Imperative Three.js mount container */}
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label={mode === 'room' ? dict.modes.room : dict.modes.tube}
      />

      {/* Graceful fallback if WebGL is unavailable */}
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/95 p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-xl">
            <Move3d className="mx-auto mb-3 h-9 w-9 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {language === 'ar'
                ? 'تعذّر تشغيل العرض ثلاثي الأبعاد (WebGL)'
                : '3D WebGL View Unavailable'}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {language === 'ar'
                ? 'المتصفح أو الجهاز الحالي لا يدعم WebGL حالياً. ما زال بإمكانك استخدام لوحة التحكم وتوليد الصور الشعاعية ومختبر الفيزياء بالمعالج (CPU).'
                : 'This browser or GPU does not currently support WebGL. You can still adjust machine controls, generate radiographs (CPU fallback), and use the Physics Lab.'}
            </p>
          </div>
        </div>
      )}

      {/* === ROOM MODE FLOATING OVERLAYS === */}
      {mode === 'room' && !webglError && (
        <>
          {/* Top-start: Orbit vs Drag Tube toggle pill */}
          <div className="pointer-events-none absolute top-3 start-3 end-3 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto inline-flex items-center rounded-full border border-slate-700/80 bg-slate-900/85 p-1 backdrop-blur-md shadow-lg">
              <button
                type="button"
                onClick={() => setDragMode('orbit')}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 transition ${baseText} ${
                  dragMode === 'orbit'
                    ? 'bg-cyan-500 text-slate-950 shadow-sm'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Orbit className="w-3.5 h-3.5 shrink-0" />
                <span>{dict.viewport.orbitMode}</span>
              </button>
              <button
                type="button"
                onClick={() => setDragMode('tube')}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 transition ${baseText} ${
                  dragMode === 'tube'
                    ? 'bg-amber-400 text-slate-950 shadow-sm'
                    : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                <Hand className="w-3.5 h-3.5 shrink-0" />
                <span>{dict.viewport.dragTubeMode}</span>
              </button>
            </div>

            {/* Top-end: Auto-Center & Anatomy Ghost quick chips */}
            <div className="pointer-events-auto flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => autoCenterTube()}
                title={dict.viewport.autoCenter}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/85 px-3 text-slate-100 backdrop-blur-md shadow-lg transition hover:border-cyan-400/70 hover:text-cyan-300 ${baseText}`}
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{dict.viewport.autoCenter}</span>
              </button>
              <button
                type="button"
                onClick={() => updateParams({ ghostOverlay: !params.ghostOverlay })}
                title={dict.controls.ghostOverlay}
                aria-pressed={params.ghostOverlay}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 backdrop-blur-md shadow-lg transition ${baseText} ${
                  params.ghostOverlay
                    ? 'border-cyan-300 bg-cyan-500 text-slate-950 font-semibold'
                    : 'border-slate-700/80 bg-slate-900/85 text-slate-200 hover:border-slate-500'
                }`}
              >
                <Scan className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">
                  {language === 'ar' ? 'تشريح شفاف' : 'Ghost'}
                </span>
              </button>
            </div>
          </div>

          {/* Drag tube contextual hint badge */}
          {dragMode === 'tube' && (
            <div className="pointer-events-none absolute top-16 start-3 end-3 flex justify-center">
              <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-400/50 bg-slate-950/88 px-3 py-1.5 text-[11px] text-amber-100 backdrop-blur-md shadow-lg">
                <span>{dict.viewport.dragHint}</span>
                <span dir="ltr" className="tabular-nums ltr-unit rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                  SID {Math.round(params.sidCm)} cm | X {Math.round(params.offsetXCm)} | Y {Math.round(params.offsetYCm)}
                </span>
              </div>
            </div>
          )}

          {/* Bottom bar: Camera presets + Mobile floating EXPOSE button */}
          <div className="pointer-events-none absolute bottom-3 start-3 end-3 flex items-end justify-between gap-2">
            <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-slate-700/80 bg-slate-900/85 p-1 backdrop-blur-md shadow-lg">
              {presetItems.map((item) => {
                const active = cameraPreset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePresetClick(item.id)}
                    className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 sm:px-3 transition whitespace-nowrap ${baseText} ${
                      active
                        ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-cyan-400/60'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    <span className={compact ? 'hidden sm:inline' : 'inline'}>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {onExpose && (
              <button
                type="button"
                onClick={onExpose}
                className="pointer-events-auto lg:hidden inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-4 text-sm font-bold text-slate-950 shadow-xl ring-2 ring-amber-200/70 active:scale-95 transition"
              >
                <Zap className="w-4 h-4 fill-slate-950" />
                <span>{dict.viewport.expose}</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* === TUBE CUTAWAY FLOATING OVERLAYS === */}
      {mode === 'tube' && !webglError && (
        <>
          <div className="pointer-events-none absolute top-3 start-3 end-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSelectedTubePart(null)}
              className={`pointer-events-auto inline-flex min-h-10 items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/85 px-3 text-slate-100 backdrop-blur-md shadow-lg transition hover:border-cyan-400/60 hover:text-cyan-200 ${baseText}`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>{dict.viewer.resetView}</span>
            </button>

            <button
              type="button"
              onClick={handleLocalTestFire}
              className={`pointer-events-auto inline-flex min-h-10 items-center gap-1.5 rounded-full bg-cyan-500 px-3.5 font-semibold text-slate-950 shadow-lg transition hover:bg-cyan-400 active:scale-95 ${baseText}`}
            >
              <Zap className="w-3.5 h-3.5 shrink-0" />
              <span>{dict.tube.testFire}</span>
            </button>
          </div>

          <div className="pointer-events-none absolute bottom-3 start-3">
            <div className="flex flex-wrap items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/85 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur-md shadow-lg">
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-cyan-300">
                {Math.round(params.kvp)} kVp
              </span>
              <span className="text-slate-600">|</span>
              <span dir="ltr" className="tabular-nums ltr-unit font-semibold text-emerald-300">
                {params.mas.toFixed(1)} mAs
              </span>
              <span className="text-slate-600">|</span>
              <span dir="ltr" className="tabular-nums ltr-unit text-amber-300">
                {params.focalSpot === 'small' ? '0.6 mm' : '1.2 mm'}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
