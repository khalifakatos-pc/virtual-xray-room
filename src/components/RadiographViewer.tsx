import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import {
  AlertTriangle,
  ClipboardCheck,
  Columns2,
  Contrast,
  RotateCcw,
  Tag,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import type { CaptureSlot, DoseMetrics, MachineParams } from '../types/lab';
import { ImageEvaluationPanel } from './ImageEvaluationPanel';

export interface LiveRadiographPreview {
  width: number;
  height: number;
  normalized: Float32Array;
  saturatedMask: Uint8Array;
  starvedMask: Uint8Array;
  params: MachineParams;
  metrics: DoseMetrics;
  backend: 'webgl2' | 'cpu';
}

export interface RadiographViewerProps {
  onExpose: () => void;
  isRendering?: boolean;
  livePreview?: LiveRadiographPreview | null;
}

interface DrawableRadiograph {
  width: number;
  height: number;
  normalized: Float32Array;
  saturatedMask: Uint8Array;
  starvedMask: Uint8Array;
  params: MachineParams;
  metrics: DoseMetrics;
  windowWidth: number;
  windowLevel: number;
  inverted: boolean;
  isPreview?: boolean;
  backend?: 'webgl2' | 'cpu';
  label?: string;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function drawRadiographToCanvas(
  canvas: HTMLCanvasElement,
  image: DrawableRadiograph,
  showClipping: boolean
): void {
  const { width, height, normalized, saturatedMask, starvedMask, windowWidth, windowLevel, inverted } = image;
  if (width <= 0 || height <= 0) return;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;
  const halfW = Math.max(0.025, windowWidth * 0.5);
  const lo = windowLevel - halfW;
  const invRange = 1 / (halfW * 2);

  const count = Math.min(width * height, normalized.length);
  for (let i = 0; i < count; i++) {
    const raw = normalized[i];
    // Preserve crisp bright unexposed collimator margin (normalized >= 0.95)
    let mapped = raw >= 0.95 ? 1 : clamp01((raw - lo) * invRange);
    if (inverted) mapped = 1 - mapped;

    const g = Math.round(mapped * 255);
    const p = i * 4;

    if (showClipping && saturatedMask[i] > 0) {
      data[p] = Math.min(255, Math.round(g * 0.45 + 150));
      data[p + 1] = Math.round(g * 0.28);
      data[p + 2] = Math.round(g * 0.28);
      data[p + 3] = 255;
    } else if (showClipping && starvedMask[i] > 0) {
      data[p] = Math.round(g * 0.25);
      data[p + 1] = Math.min(255, Math.round(g * 0.55 + 48));
      data[p + 2] = Math.min(255, Math.round(g * 0.45 + 145));
      data[p + 3] = 255;
    } else {
      data[p] = g;
      data[p + 1] = g;
      data[p + 2] = g;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

interface RadiographCanvasPaneProps {
  image: DrawableRadiograph;
  showClipping: boolean;
  showMarkers: boolean;
  badgeText?: string;
  compact?: boolean;
}

function RadiographCanvasPane({
  image,
  showClipping,
  showMarkers,
  badgeText,
  compact = false,
}: RadiographCanvasPaneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panDragRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawRadiographToCanvas(canvas, image, showClipping);
  }, [image, showClipping]);

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (compact) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => {
      const next = Math.max(1, Math.min(4, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (compact || zoom <= 1) return;
    panDragRef.current = { x: e.clientX, y: e.clientY, origX: pan.x, origY: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    if (!drag) return;
    setPan({
      x: drag.origX + (e.clientX - drag.x),
      y: drag.origY + (e.clientY - drag.y),
    });
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!panDragRef.current) return;
    panDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="space-y-1.5">
      <div
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`relative aspect-square w-full overflow-hidden rounded-xl border border-slate-700/80 bg-[#05080f] select-none ${
          zoom > 1 && !compact ? 'cursor-grab active:cursor-grabbing touch-none' : ''
        }`}
      >
        <div
          className="flex h-full w-full items-center justify-center"
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            transformOrigin: 'center',
          }}
        >
          <canvas
            ref={canvasRef}
            className="h-full w-full object-contain"
            aria-label={image.label ?? image.params.exam}
          />
        </div>

        {/* Physical-side anatomical lead markers (independent of UI RTL/LTR) */}
        {showMarkers && (
          <>
            <div
              dir="ltr"
              className="pointer-events-none absolute top-2 left-2 rounded border border-slate-400/60 bg-slate-950/75 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wider text-amber-200 shadow"
            >
              {image.params.projection === 'LAT' ? 'L' : 'R'}
            </div>
            <div
              dir="ltr"
              className="pointer-events-none absolute top-2 right-2 rounded border border-slate-400/60 bg-slate-950/75 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-cyan-200 shadow"
            >
              {image.params.projection}
            </div>
          </>
        )}

        {/* Slot/Preview badge */}
        {badgeText && (
          <div
            dir="ltr"
            className={`pointer-events-none absolute bottom-2 left-2 rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide shadow ${
              image.isPreview
                ? 'bg-amber-400/90 text-slate-950'
                : 'bg-slate-950/85 text-cyan-200 ring-1 ring-inset ring-cyan-400/50'
            }`}
          >
            {badgeText}
          </div>
        )}

        {/* Zoom controls for primary canvas */}
        {!compact && (
          <div
            dir="ltr"
            className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/85 p-0.5 backdrop-blur-sm"
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
              aria-label="Zoom out"
              className="flex h-7 w-7 items-center justify-center rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom"
              className="flex h-7 min-w-8 items-center justify-center rounded px-1 text-[10px] font-semibold tabular-nums text-cyan-200 hover:bg-slate-800 cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.35).toFixed(2))))}
              aria-label="Zoom in"
              className="flex h-7 w-7 items-center justify-center rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ThumbnailCanvas({ slot }: { slot: CaptureSlot }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    drawRadiographToCanvas(
      canvas,
      {
        width: slot.width,
        height: slot.height,
        normalized: slot.normalized,
        saturatedMask: slot.saturatedMask,
        starvedMask: slot.starvedMask,
        params: slot.params,
        metrics: slot.metrics,
        windowWidth: slot.windowWidth,
        windowLevel: slot.windowLevel,
        inverted: slot.inverted,
      },
      false
    );
  }, [slot]);

  return (
    <canvas
      ref={ref}
      className="h-12 w-12 shrink-0 rounded-md border border-slate-700 bg-[#05080f] object-cover"
      aria-hidden="true"
    />
  );
}

function formatSignedDelta(delta: number, digits = 0, unit = ''): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(digits)}${unit ? ` ${unit}` : ''}`;
}

export function RadiographViewer({
  onExpose,
  isRendering = false,
  livePreview = null,
}: RadiographViewerProps) {
  const language = useLabStore((s) => s.language);
  const captures = useLabStore((s) => s.captures);
  const activeSlotId = useLabStore((s) => s.activeSlotId);
  const compareSlots = useLabStore((s) => s.compareSlots);
  const setActiveSlot = useLabStore((s) => s.setActiveSlot);
  const setCompareSlots = useLabStore((s) => s.setCompareSlots);
  const updateSlotWindow = useLabStore((s) => s.updateSlotWindow);
  const toggleSlotInvert = useLabStore((s) => s.toggleSlotInvert);

  const dict = getDictionary(language);

  const [compareMode, setCompareMode] = useState(false);
  const [showClipping, setShowClipping] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [showEval, setShowEval] = useState(false);
  const [previewWindow, setPreviewWindow] = useState({ width: 1, level: 0.5, inverted: false });

  const activeSlot =
    captures.find((c) => c.id === activeSlotId) ??
    (captures.length > 0 ? captures[captures.length - 1] : null);

  const slotA =
    captures.find((c) => c.id === compareSlots[0]) ??
    (captures.length >= 2 ? captures[0] : captures[0] ?? null);
  const slotB =
    captures.find((c) => c.id === compareSlots[1]) ??
    (captures.length >= 2 ? captures[captures.length - 1] : null);

  const handleToggleCompare = () => {
    if (!compareMode && captures.length >= 2) {
      setCompareSlots([
        compareSlots[0] && captures.some((c) => c.id === compareSlots[0])
          ? compareSlots[0]
          : captures[0].id,
        compareSlots[1] && captures.some((c) => c.id === compareSlots[1])
          ? compareSlots[1]
          : captures[captures.length - 1].id,
      ]);
      setCompareMode(true);
    } else {
      setCompareMode(false);
    }
  };

  const displayImage: DrawableRadiograph | null = livePreview
    ? {
        width: livePreview.width,
        height: livePreview.height,
        normalized: livePreview.normalized,
        saturatedMask: livePreview.saturatedMask,
        starvedMask: livePreview.starvedMask,
        params: livePreview.params,
        metrics: livePreview.metrics,
        windowWidth: previewWindow.width,
        windowLevel: previewWindow.level,
        inverted: previewWindow.inverted,
        isPreview: true,
        backend: livePreview.backend,
      }
    : activeSlot
      ? {
          width: activeSlot.width,
          height: activeSlot.height,
          normalized: activeSlot.normalized,
          saturatedMask: activeSlot.saturatedMask,
          starvedMask: activeSlot.starvedMask,
          params: activeSlot.params,
          metrics: activeSlot.metrics,
          windowWidth: activeSlot.windowWidth,
          windowLevel: activeSlot.windowLevel,
          inverted: activeSlot.inverted,
          isPreview: false,
          label: activeSlot.label,
        }
      : null;

  const currentWindowWidth = displayImage?.windowWidth ?? 1;
  const currentWindowLevel = displayImage?.windowLevel ?? 0.5;
  const currentInverted = displayImage?.inverted ?? false;

  const setWindowWidth = (next: number) => {
    if (livePreview) {
      setPreviewWindow((prev) => ({ ...prev, width: next }));
    } else if (activeSlot) {
      updateSlotWindow(activeSlot.id, next, activeSlot.windowLevel);
    }
  };

  const setWindowLevel = (next: number) => {
    if (livePreview) {
      setPreviewWindow((prev) => ({ ...prev, level: next }));
    } else if (activeSlot) {
      updateSlotWindow(activeSlot.id, activeSlot.windowWidth, next);
    }
  };

  const handleInvert = () => {
    if (livePreview) {
      setPreviewWindow((prev) => ({ ...prev, inverted: !prev.inverted }));
    } else if (activeSlot) {
      toggleSlotInvert(activeSlot.id);
    }
  };

  const handleResetWL = () => {
    if (livePreview) {
      setPreviewWindow({ width: 1, level: 0.5, inverted: false });
    } else if (activeSlot) {
      updateSlotWindow(activeSlot.id, 1, 0.5);
    }
  };

  const canCompare = captures.length >= 2;

  return (
    <div className="clinical-scroll flex flex-col gap-3 overflow-y-auto overflow-x-hidden p-3 lg:p-3.5">
      {/* Header + Compare toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-slate-100">{dict.viewer.title}</h2>
          {displayImage && (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-semibold">
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-cyan-200">
                {displayImage.params.displayMode === 'fixed'
                  ? dict.viewer.modeBadgeFixed
                  : dict.viewer.modeBadgeAuto}
              </span>
              <span
                dir="ltr"
                className={`ltr-unit rounded px-1.5 py-0.5 ${
                  displayImage.params.blurScale === 'educational'
                    ? 'bg-indigo-500/20 text-indigo-200 ring-1 ring-inset ring-indigo-400/40'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {displayImage.params.blurScale === 'educational'
                  ? dict.viewer.blurBadgeEducational
                  : dict.viewer.blurBadgePhysical}
              </span>
              {displayImage.backend && (
                <span
                  dir="ltr"
                  className="ltr-unit rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200 ring-1 ring-inset ring-emerald-400/35"
                >
                  {displayImage.backend === 'webgl2'
                    ? dict.viewer.backendWebgl
                    : dict.viewer.backendCpu}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowEval((v) => !v)}
            aria-pressed={showEval}
            className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer ${
              showEval
                ? 'border-emerald-400/80 bg-emerald-500/20 text-emerald-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-emerald-400/50'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{dict.dicom.evalTab}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleCompare}
            disabled={!canCompare && !compareMode}
            aria-pressed={compareMode}
            className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              compareMode
                ? 'border-cyan-400/80 bg-cyan-500/20 text-cyan-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-400/50'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{compareMode ? dict.viewer.exitCompare : dict.viewer.compareAB}</span>
          </button>
        </div>
      </div>

      {/* Main Viewer Canvas or A/B Compare */}
      {compareMode && slotA && slotB ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <RadiographCanvasPane
                image={{
                  width: slotA.width,
                  height: slotA.height,
                  normalized: slotA.normalized,
                  saturatedMask: slotA.saturatedMask,
                  starvedMask: slotA.starvedMask,
                  params: slotA.params,
                  metrics: slotA.metrics,
                  windowWidth: slotA.windowWidth,
                  windowLevel: slotA.windowLevel,
                  inverted: slotA.inverted,
                  label: slotA.label,
                }}
                showClipping={showClipping}
                showMarkers={showMarkers}
                badgeText={`${dict.viewer.slotA}: ${slotA.params.kvp}kVp / ${slotA.params.mas}mAs`}
                compact
              />
            </div>
            <div className="space-y-1">
              <RadiographCanvasPane
                image={{
                  width: slotB.width,
                  height: slotB.height,
                  normalized: slotB.normalized,
                  saturatedMask: slotB.saturatedMask,
                  starvedMask: slotB.starvedMask,
                  params: slotB.params,
                  metrics: slotB.metrics,
                  windowWidth: slotB.windowWidth,
                  windowLevel: slotB.windowLevel,
                  inverted: slotB.inverted,
                  label: slotB.label,
                }}
                showClipping={showClipping}
                showMarkers={showMarkers}
                badgeText={`${dict.viewer.slotB}: ${slotB.params.kvp}kVp / ${slotB.params.mas}mAs`}
                compact
              />
            </div>
          </div>

          {/* Delta Comparison Bar (B - A) */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">{dict.viewer.deltaKvp}</div>
              <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-cyan-200">
                {formatSignedDelta(slotB.params.kvp - slotA.params.kvp, 0, 'kVp')}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">{dict.viewer.deltaMas}</div>
              <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-cyan-200">
                {formatSignedDelta(slotB.params.mas - slotA.params.mas, 1, 'mAs')}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">{dict.viewer.deltaDap}</div>
              <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-amber-200">
                {formatSignedDelta(slotB.metrics.dapUGym2 - slotA.metrics.dapUGym2, 1)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1.5 text-center">
              <div className="text-[10px] text-slate-400">{dict.viewer.deltaEi}</div>
              <div dir="ltr" className="tabular-nums ltr-unit text-xs font-bold text-emerald-200">
                {formatSignedDelta(slotB.metrics.ei - slotA.metrics.ei, 0)}
              </div>
            </div>
          </div>
        </div>
      ) : displayImage ? (
        <RadiographCanvasPane
          image={displayImage}
          showClipping={showClipping}
          showMarkers={showMarkers}
          badgeText={
            displayImage.isPreview
              ? `LIVE · ${displayImage.width}×${displayImage.height}`
              : `${displayImage.params.exam} ${displayImage.params.projection} · ${displayImage.width}×${displayImage.height}`
          }
        />
      ) : (
        <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-700 bg-[#05080f] p-6 text-center">
          <p className="text-xs text-slate-400">{dict.viewer.emptyCapture}</p>
          <button
            type="button"
            onClick={onExpose}
            disabled={isRendering}
            className="flex min-h-10 items-center gap-1.5 rounded-xl bg-cyan-400 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition cursor-pointer disabled:opacity-60"
          >
            <Zap className="h-4 w-4" aria-hidden="true" />
            <span>{isRendering ? dict.viewport.exposing : dict.viewport.expose}</span>
          </button>
        </div>
      )}

      {/* Toolbar Toggles */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleInvert}
          disabled={compareMode || !displayImage}
          aria-pressed={currentInverted}
          className={`flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer disabled:opacity-45 ${
            currentInverted
              ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
              : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-500'
          }`}
        >
          <Contrast className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{dict.viewer.invert}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowClipping((v) => !v)}
          aria-pressed={showClipping}
          className={`flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer ${
            showClipping
              ? 'border-rose-400/70 bg-rose-500/20 text-rose-100'
              : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-500'
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{dict.viewer.clippingOverlay}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowMarkers((v) => !v)}
          aria-pressed={showMarkers}
          className={`flex min-h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer ${
            showMarkers
              ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
              : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-500'
          }`}
        >
          <Tag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{dict.viewer.markers}</span>
        </button>
      </div>

      {showClipping && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/75 px-2.5 py-1.5 text-[11px]">
          <span className="flex items-center gap-1.5 text-rose-200">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
            {dict.viewer.saturated}
          </span>
          <span className="flex items-center gap-1.5 text-sky-200">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" aria-hidden="true" />
            {dict.viewer.starved}
          </span>
        </div>
      )}

      {/* Window / Level Sliders (locked in A/B Compare mode) */}
      {!compareMode && displayImage && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-4">
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="truncate text-slate-300">{dict.viewer.windowWidth}</span>
                <span dir="ltr" className="tabular-nums ltr-unit shrink-0 font-semibold text-cyan-300">
                  {Math.round(currentWindowWidth * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={2}
                step={0.05}
                value={currentWindowWidth}
                onChange={(e) => setWindowWidth(Number(e.target.value))}
                className="clinical-slider w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="truncate text-slate-300">{dict.viewer.windowLevel}</span>
                <span dir="ltr" className="tabular-nums ltr-unit shrink-0 font-semibold text-cyan-300">
                  {Math.round(currentWindowLevel * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={currentWindowLevel}
                onChange={(e) => setWindowLevel(Number(e.target.value))}
                className="clinical-slider w-full"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleResetWL}
              className="flex min-h-8 items-center gap-1 rounded-md border border-slate-700 bg-slate-950/70 px-2 text-[11px] text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 transition cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>{dict.viewer.resetView}</span>
            </button>
          </div>
        </div>
      )}

      {/* 4-Slot Filmstrip */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-300">{dict.viewer.captures}</span>
          <span dir="ltr" className="tabular-nums ltr-unit text-[11px] text-slate-400">
            {captures.length}/4
          </span>
        </div>

        {captures.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {captures.map((slot) => {
              const isActive = !compareMode && activeSlot?.id === slot.id;
              const isA = compareMode && slotA?.id === slot.id;
              const isB = compareMode && slotB?.id === slot.id;

              return (
                <div
                  key={slot.id}
                  onClick={() => {
                    if (!compareMode) setActiveSlot(slot.id);
                  }}
                  role={compareMode ? undefined : 'button'}
                  tabIndex={compareMode ? undefined : 0}
                  onKeyDown={
                    compareMode
                      ? undefined
                      : (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setActiveSlot(slot.id);
                          }
                        }
                  }
                  className={`flex items-center gap-2 rounded-lg border p-1.5 transition ${
                    compareMode ? '' : 'cursor-pointer'
                  } ${
                    isActive
                      ? 'border-cyan-400/80 bg-cyan-500/15'
                      : isA || isB
                        ? 'border-amber-400/60 bg-amber-500/10'
                        : 'border-slate-800 bg-slate-900/75 hover:border-slate-600'
                  }`}
                >
                  <ThumbnailCanvas slot={slot} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="truncate text-[11px] font-semibold text-slate-200">
                      {dict.exams[slot.params.exam].shortName} {slot.params.projection}
                    </div>
                    <div dir="ltr" className="tabular-nums ltr-unit truncate text-[10px] text-slate-400">
                      {slot.params.kvp}kVp · {slot.params.mas}mAs
                    </div>
                    {compareMode ? (
                      <div className="flex items-center gap-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => setCompareSlots([slot.id, slotB?.id ?? null])}
                          className={`h-6 min-w-7 rounded px-1.5 text-[10px] font-bold cursor-pointer ${
                            isA
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {dict.viewer.slotA}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompareSlots([slotA?.id ?? null, slot.id])}
                          className={`h-6 min-w-7 rounded px-1.5 text-[10px] font-bold cursor-pointer ${
                            isB
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          {dict.viewer.slotB}
                        </button>
                      </div>
                    ) : (
                      <div dir="ltr" className="tabular-nums ltr-unit text-[10px] text-emerald-300">
                        EI {Math.round(slot.metrics.ei)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Interactive 10-Point Image Evaluation Checklist */}
      {showEval && displayImage && (
        <div className="pt-1">
          <ImageEvaluationPanel
            simParams={displayImage.params}
            simMetrics={displayImage.metrics}
            contextLabel={
              displayImage.isPreview
                ? `${dict.exams[displayImage.params.exam].shortName} ${displayImage.params.projection} (Live)`
                : displayImage.label ?? `${dict.exams[displayImage.params.exam].shortName} ${displayImage.params.projection}`
            }
            storageKey={
              displayImage.isPreview
                ? 'sim:preview'
                : activeSlot
                  ? `sim:${activeSlot.id}`
                  : 'sim:preview'
            }
          />
        </div>
      )}
    </div>
  );
}
