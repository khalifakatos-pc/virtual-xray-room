import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import {
  Contrast,
  EyeOff,
  FileImage,
  FlipHorizontal2,
  Hand,
  Info,
  RotateCcw,
  RotateCw,
  Ruler,
  ShieldCheck,
  SlidersHorizontal,
  SquareDashed,
  Trash2,
  TriangleRight,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';
import {
  generateSampleDicom,
  loadMedicalImageFile,
  parseDicomFile,
  type LoadedMedicalImage,
} from '../utils/dicomLoader';
import { ImageEvaluationPanel } from './ImageEvaluationPanel';

type DicomTool = 'panZoom' | 'windowLevel' | 'ruler' | 'angle' | 'roi';
type SideTab = 'info' | 'eval';

interface ImgPoint {
  x: number;
  y: number;
}

interface RulerMeasurement {
  id: string;
  p1: ImgPoint;
  p2: ImgPoint;
}

interface AngleMeasurement {
  id: string;
  a: ImgPoint;
  v: ImgPoint;
  b: ImgPoint;
}

interface RoiMeasurement {
  id: string;
  p1: ImgPoint;
  p2: ImgPoint;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function imageToScreen(
  pt: ImgPoint,
  imgW: number,
  imgH: number,
  viewW: number,
  viewH: number,
  displayScale: number,
  pan: ImgPoint,
  flipH: boolean,
  rotDeg: number
): ImgPoint {
  let dx = pt.x - imgW * 0.5;
  const dy = pt.y - imgH * 0.5;
  if (flipH) dx = -dx;

  let rx = dx;
  let ry = dy;
  if (rotDeg === 90) {
    rx = -dy;
    ry = dx;
  } else if (rotDeg === 180) {
    rx = -dx;
    ry = -dy;
  } else if (rotDeg === 270) {
    rx = dy;
    ry = -dx;
  }

  return {
    x: viewW * 0.5 + pan.x + rx * displayScale,
    y: viewH * 0.5 + pan.y + ry * displayScale,
  };
}

function screenToImage(
  pt: ImgPoint,
  imgW: number,
  imgH: number,
  viewW: number,
  viewH: number,
  displayScale: number,
  pan: ImgPoint,
  flipH: boolean,
  rotDeg: number
): ImgPoint {
  const safeScale = Math.max(1e-4, displayScale);
  const rx = (pt.x - (viewW * 0.5 + pan.x)) / safeScale;
  const ry = (pt.y - (viewH * 0.5 + pan.y)) / safeScale;

  let dx = rx;
  let dy = ry;
  if (rotDeg === 90) {
    dx = ry;
    dy = -rx;
  } else if (rotDeg === 180) {
    dx = -rx;
    dy = -ry;
  } else if (rotDeg === 270) {
    dx = -ry;
    dy = rx;
  }

  if (flipH) dx = -dx;
  return {
    x: clamp(dx + imgW * 0.5, 0, imgW),
    y: clamp(dy + imgH * 0.5, 0, imgH),
  };
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

function computeRulerLabel(p1: ImgPoint, p2: ImgPoint, pixelSpacingMm?: [number, number]): string {
  if (pixelSpacingMm) {
    const [rowSp, colSp] = pixelSpacingMm;
    const distMm = Math.hypot((p2.x - p1.x) * colSp, (p2.y - p1.y) * rowSp);
    return `${distMm.toFixed(1)} mm`;
  }
  const distPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  return `${distPx.toFixed(1)} px`;
}

function computeAngleDeg(
  a: ImgPoint,
  v: ImgPoint,
  b: ImgPoint,
  pixelSpacingMm?: [number, number]
): number {
  const sx = pixelSpacingMm ? pixelSpacingMm[1] : 1;
  const sy = pixelSpacingMm ? pixelSpacingMm[0] : 1;
  const ux = (a.x - v.x) * sx;
  const uy = (a.y - v.y) * sy;
  const wx = (b.x - v.x) * sx;
  const wy = (b.y - v.y) * sy;
  const magU = Math.hypot(ux, uy);
  const magW = Math.hypot(wx, wy);
  if (magU < 1e-4 || magW < 1e-4) return 0;
  const cos = clamp((ux * wx + uy * wy) / (magU * magW), -1, 1);
  return (Math.acos(cos) * 180) / Math.PI;
}

function computeRoiStats(
  image: LoadedMedicalImage,
  p1: ImgPoint,
  p2: ImgPoint
): { mean: number; sd: number; min: number; max: number; count: number } {
  const x0 = Math.max(0, Math.floor(Math.min(p1.x, p2.x)));
  const x1 = Math.min(image.width - 1, Math.ceil(Math.max(p1.x, p2.x)));
  const y0 = Math.max(0, Math.floor(Math.min(p1.y, p2.y)));
  const y1 = Math.min(image.height - 1, Math.ceil(Math.max(p1.y, p2.y)));

  let count = 0;
  let sum = 0;
  let sumSq = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (let y = y0; y <= y1; y++) {
    const rowOff = y * image.width;
    for (let x = x0; x <= x1; x++) {
      const val = image.pixels[rowOff + x];
      if (!Number.isFinite(val)) continue;
      sum += val;
      sumSq += val * val;
      if (val < min) min = val;
      if (val > max) max = val;
      count += 1;
    }
  }

  if (count === 0) return { mean: 0, sd: 0, min: 0, max: 0, count: 0 };
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  return { mean, sd: Math.sqrt(variance), min, max, count };
}

export function DicomViewer() {
  const language = useLabStore((s) => s.language);
  const dict = getDictionary(language);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [image, setImage] = useState<LoadedMedicalImage | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Display / transform state
  const [tool, setTool] = useState<DicomTool>('panZoom');
  const [sideTab, setSideTab] = useState<SideTab>('info');
  const [anonymize, setAnonymize] = useState(true);
  const [windowCenter, setWindowCenter] = useState(2048);
  const [windowWidth, setWindowWidth] = useState(4096);
  const [inverted, setInverted] = useState(false);
  const [flipH, setFlipH] = useState(false);
  const [rotDeg, setRotDeg] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<ImgPoint>({ x: 0, y: 0 });
  const [viewSize, setViewSize] = useState<{ w: number; h: number }>({ w: 500, h: 420 });

  // Measurement state
  const [rulers, setRulers] = useState<RulerMeasurement[]>([]);
  const [angles, setAngles] = useState<AngleMeasurement[]>([]);
  const [rois, setRois] = useState<RoiMeasurement[]>([]);
  const [draftRuler, setDraftRuler] = useState<{ p1: ImgPoint; p2: ImgPoint } | null>(null);
  const [draftRoi, setDraftRoi] = useState<{ p1: ImgPoint; p2: ImgPoint } | null>(null);
  const [draftAnglePts, setDraftAnglePts] = useState<ImgPoint[]>([]);
  const [hoverImgPt, setHoverImgPt] = useState<ImgPoint | null>(null);

  const dragRef = useRef<{
    kind: 'pan' | 'wl';
    startX: number;
    startY: number;
    origPan: ImgPoint;
    origWC: number;
    origWW: number;
  } | null>(null);

  // Track canvas container dimensions
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [image]);

  const applyLoadedImage = (loaded: LoadedMedicalImage, notice?: string) => {
    setImage(loaded);
    setErrorMsg(null);
    setStatusNotice(notice ?? null);
    setWindowCenter(loaded.defaultWindowCenter);
    setWindowWidth(Math.max(1, loaded.defaultWindowWidth));
    setInverted(loaded.invertedByPhotometric);
    setFlipH(false);
    setRotDeg(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRulers([]);
    setAngles([]);
    setRois([]);
    setDraftRuler(null);
    setDraftRoi(null);
    setDraftAnglePts([]);
  };

  // Paint image pixels to canvas whenever W/L or invert changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    const { width, height, pixels } = image;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(width, height);
    const data = imgData.data;
    const halfW = Math.max(0.5, windowWidth * 0.5);
    const lo = windowCenter - halfW;
    const invRange = 1 / (halfW * 2);
    const count = Math.min(width * height, pixels.length);

    for (let i = 0; i < count; i++) {
      let norm = clamp((pixels[i] - lo) * invRange, 0, 1);
      if (inverted) norm = 1 - norm;
      const g = Math.round(norm * 255);
      const p = i * 4;
      data[p] = g;
      data[p + 1] = g;
      data[p + 2] = g;
      data[p + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }, [image, windowCenter, windowWidth, inverted]);

  const dynamicRange = useMemo(() => {
    if (!image) return 4096;
    return Math.max(1, image.maxVal - image.minVal);
  }, [image]);

  const displayScale = useMemo(() => {
    if (!image) return 1;
    const rotated = rotDeg === 90 || rotDeg === 270;
    const effW = rotated ? image.height : image.width;
    const effH = rotated ? image.width : image.height;
    const fit = Math.min(viewSize.w / Math.max(1, effW), viewSize.h / Math.max(1, effH));
    return Math.max(0.05, fit * 0.96 * zoom);
  }, [image, viewSize, rotDeg, zoom]);

  const handleLoadFile = async (file: File) => {
    try {
      const loaded = await loadMedicalImageFile(file);
      applyLoadedImage(loaded);
    } catch {
      setErrorMsg(dict.dicom.errorUnsupported);
      setStatusNotice(null);
    }
  };

  const handleLoadSample = () => {
    try {
      const buf = generateSampleDicom();
      const loaded = parseDicomFile(buf, 'sample-chest-pa.dcm');
      applyLoadedImage(loaded, dict.dicom.sampleLoaded);
    } catch {
      setErrorMsg(dict.dicom.errorUnsupported);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleLoadFile(file);
  };

  const getLocalScreenPt = (e: PointerEvent<HTMLDivElement>): ImgPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const toImgPt = (screenPt: ImgPoint): ImgPoint => {
    if (!image) return { x: 0, y: 0 };
    return screenToImage(
      screenPt,
      image.width,
      image.height,
      viewSize.w,
      viewSize.h,
      displayScale,
      pan,
      flipH,
      rotDeg
    );
  };

  const toScreenPt = (imgPt: ImgPoint): ImgPoint => {
    if (!image) return { x: 0, y: 0 };
    return imageToScreen(
      imgPt,
      image.width,
      image.height,
      viewSize.w,
      viewSize.h,
      displayScale,
      pan,
      flipH,
      rotDeg
    );
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!image) return;
    const screenPt = getLocalScreenPt(e);
    const imgPt = toImgPt(screenPt);

    if (tool === 'panZoom') {
      dragRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        origPan: { ...pan },
        origWC: windowCenter,
        origWW: windowWidth,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (tool === 'windowLevel') {
      dragRef.current = {
        kind: 'wl',
        startX: e.clientX,
        startY: e.clientY,
        origPan: { ...pan },
        origWC: windowCenter,
        origWW: windowWidth,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (tool === 'ruler') {
      setDraftRuler({ p1: imgPt, p2: imgPt });
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (tool === 'roi') {
      setDraftRoi({ p1: imgPt, p2: imgPt });
      e.currentTarget.setPointerCapture(e.pointerId);
    } else if (tool === 'angle') {
      setDraftAnglePts((prev) => {
        const next = [...prev, imgPt];
        if (next.length === 3) {
          setAngles((existing) => [
            ...existing,
            { id: `ang-${Date.now()}-${existing.length}`, a: next[0], v: next[1], b: next[2] },
          ]);
          return [];
        }
        return next;
      });
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!image) return;
    const screenPt = getLocalScreenPt(e);
    const imgPt = toImgPt(screenPt);
    setHoverImgPt(imgPt);

    const drag = dragRef.current;
    if (drag) {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (drag.kind === 'pan') {
        setPan({ x: drag.origPan.x + dx, y: drag.origPan.y + dy });
      } else {
        const scale = dynamicRange / 260;
        const nextWW = Math.max(dynamicRange * 0.02, drag.origWW + dx * scale);
        const nextWC = clamp(
          drag.origWC + dy * scale,
          image.minVal - dynamicRange * 0.25,
          image.maxVal + dynamicRange * 0.25
        );
        setWindowWidth(nextWW);
        setWindowCenter(nextWC);
      }
      return;
    }

    if (draftRuler) {
      setDraftRuler((prev) => (prev ? { ...prev, p2: imgPt } : null));
    } else if (draftRoi) {
      setDraftRoi((prev) => (prev ? { ...prev, p2: imgPt } : null));
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;

    if (draftRuler) {
      if (Math.hypot(draftRuler.p2.x - draftRuler.p1.x, draftRuler.p2.y - draftRuler.p1.y) > 2) {
        setRulers((prev) => [
          ...prev,
          { id: `r-${Date.now()}-${prev.length}`, p1: draftRuler.p1, p2: draftRuler.p2 },
        ]);
      }
      setDraftRuler(null);
    }

    if (draftRoi) {
      if (Math.abs(draftRoi.p2.x - draftRoi.p1.x) > 3 && Math.abs(draftRoi.p2.y - draftRoi.p1.y) > 3) {
        setRois((prev) => [
          ...prev,
          { id: `roi-${Date.now()}-${prev.length}`, p1: draftRoi.p1, p2: draftRoi.p2 },
        ]);
      }
      setDraftRoi(null);
    }
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!image) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((z) => clamp(Number((z + delta).toFixed(2)), 0.5, 6));
  };

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setFlipH(false);
    setRotDeg(0);
    if (image) {
      setWindowCenter(image.defaultWindowCenter);
      setWindowWidth(Math.max(1, image.defaultWindowWidth));
      setInverted(image.invertedByPhotometric);
    }
  };

  const clearMeasurements = () => {
    setRulers([]);
    setAngles([]);
    setRois([]);
    setDraftRuler(null);
    setDraftRoi(null);
    setDraftAnglePts([]);
  };

  const toolItems: Array<{ id: DicomTool; label: string; icon: typeof Hand }> = [
    { id: 'panZoom', label: dict.dicom.tools.panZoom, icon: Hand },
    { id: 'windowLevel', label: dict.dicom.tools.windowLevel, icon: SlidersHorizontal },
    { id: 'ruler', label: dict.dicom.tools.ruler, icon: Ruler },
    { id: 'angle', label: dict.dicom.tools.angle, icon: TriangleRight },
    { id: 'roi', label: dict.dicom.tools.roi, icon: SquareDashed },
  ];

  const meta = image?.metadata;
  const redact = (val?: string) =>
    anonymize ? '[REDACTED]' : val && val.trim().length > 0 ? val : '—';

  const hasMeasurements = rulers.length > 0 || angles.length > 0 || rois.length > 0;

  return (
    <div className="clinical-scroll flex h-full w-full flex-col overflow-y-auto overflow-x-hidden bg-slate-950 lg:flex-row lg:overflow-hidden">
      {/* Main Diagnostic Viewport Column */}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-3 lg:h-full lg:overflow-hidden lg:p-4">
        {/* Privacy Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-300" aria-hidden="true" />
            <span>{dict.dicom.privacyNotice}</span>
          </div>
          {statusNotice && (
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-200">
              {statusNotice}
            </span>
          )}
        </div>

        {/* Upload / Load Bar */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={handleDrop}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3 py-2 transition ${
            isDraggingFile
              ? 'border-cyan-400 bg-cyan-500/15'
              : 'border-slate-700 bg-slate-900/75'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".dcm,.dicom,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleLoadFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-9 flex-1 min-w-44 items-center gap-2 text-start text-xs text-slate-200 hover:text-cyan-200 cursor-pointer"
          >
            <Upload className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden="true" />
            <div className="min-w-0">
              <div className="truncate font-medium">{dict.dicom.uploadPrompt}</div>
              <div className="truncate text-[10px] text-slate-400">{dict.dicom.supportedFormats}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={handleLoadSample}
            className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-cyan-400 px-3 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition cursor-pointer"
          >
            <FileImage className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{dict.dicom.loadSampleDicom}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs text-rose-100">
            {errorMsg}
          </div>
        )}

        {/* Tool Strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          {toolItems.map(({ id, label, icon: Icon }) => {
            const active = tool === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTool(id);
                  setDraftAnglePts([]);
                }}
                aria-pressed={active}
                className={`flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'border-cyan-300 bg-cyan-500 text-slate-950 font-semibold'
                    : 'border-slate-700/80 bg-slate-900 text-slate-200 hover:border-slate-500'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}

          <div className="ms-auto flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={!image}
              onClick={() => setInverted((v) => !v)}
              aria-pressed={inverted}
              title={dict.dicom.tools.invert}
              aria-label={dict.dicom.tools.invert}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition cursor-pointer disabled:opacity-40 ${
                inverted
                  ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300'
              }`}
            >
              <Contrast className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!image}
              onClick={() => setFlipH((v) => !v)}
              aria-pressed={flipH}
              title={dict.dicom.tools.flipH}
              aria-label={dict.dicom.tools.flipH}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition cursor-pointer disabled:opacity-40 ${
                flipH
                  ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300'
              }`}
            >
              <FlipHorizontal2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!image}
              onClick={() => setRotDeg((r) => (r + 90) % 360)}
              title={dict.dicom.tools.rotate90}
              aria-label={dict.dicom.tools.rotate90}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 text-slate-300 hover:border-cyan-400/60 cursor-pointer disabled:opacity-40"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!image}
              onClick={resetView}
              title={dict.dicom.tools.resetView}
              aria-label={dict.dicom.tools.resetView}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 text-slate-300 hover:border-cyan-400/60 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={!hasMeasurements}
              onClick={clearMeasurements}
              title={dict.dicom.tools.clearMeasurements}
              aria-label={dict.dicom.tools.clearMeasurements}
              className="flex h-9 items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900 px-2 text-xs text-rose-200 hover:border-rose-400/60 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{dict.dicom.tools.clearMeasurements}</span>
            </button>
          </div>
        </div>

        {/* Diagnostic Canvas Stage */}
        {image ? (
          <div
            ref={canvasWrapRef}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="relative min-h-[340px] flex-1 touch-none overflow-hidden rounded-2xl border border-slate-800 bg-[#05080f] select-none lg:min-h-0"
          >
            {/* GPU-composited image canvas */}
            <canvas
              ref={canvasRef}
              style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: `translate(-50%, -50%) translate3d(${pan.x}px, ${pan.y}px, 0) rotate(${rotDeg}deg) scale(${
                  flipH ? -displayScale : displayScale
                }, ${displayScale})`,
                transformOrigin: 'center center',
              }}
              className="pointer-events-none block"
              aria-label={image.metadata.fileName}
            />

            {/* Crisp Screen-Space SVG Measurements Overlay */}
            <svg
              direction="ltr"
              style={{ direction: 'ltr', unicodeBidi: 'isolate' }}
              width={viewSize.w}
              height={viewSize.h}
              viewBox={`0 0 ${Math.max(1, viewSize.w)} ${Math.max(1, viewSize.h)}`}
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {/* Rulers */}
              {[...rulers, ...(draftRuler ? [{ id: 'draft', ...draftRuler }] : [])].map((r) => {
                const s1 = toScreenPt(r.p1);
                const s2 = toScreenPt(r.p2);
                const midX = (s1.x + s2.x) * 0.5;
                const midY = (s1.y + s2.y) * 0.5;
                const lbl = computeRulerLabel(r.p1, r.p2, image.metadata.pixelSpacingMm);
                return (
                  <g key={r.id}>
                    <line x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y} stroke="#22d3ee" strokeWidth="2" />
                    <circle cx={s1.x} cy={s1.y} r="4" fill="#22d3ee" />
                    <circle cx={s2.x} cy={s2.y} r="4" fill="#22d3ee" />
                    <rect x={midX - 30} y={midY - 21} width="60" height="17" rx="4" fill="#020617" fillOpacity="0.88" stroke="#22d3ee" strokeWidth="0.8" />
                    <text x={midX} y={midY - 9} textAnchor="middle" fill="#67e8f9" fontSize="10.5" fontWeight="700">
                      {lbl}
                    </text>
                  </g>
                );
              })}

              {/* Angles */}
              {angles.map((ang) => {
                const sa = toScreenPt(ang.a);
                const sv = toScreenPt(ang.v);
                const sb = toScreenPt(ang.b);
                const deg = computeAngleDeg(ang.a, ang.v, ang.b, image.metadata.pixelSpacingMm);
                return (
                  <g key={ang.id}>
                    <line x1={sv.x} y1={sv.y} x2={sa.x} y2={sa.y} stroke="#fbbf24" strokeWidth="2" />
                    <line x1={sv.x} y1={sv.y} x2={sb.x} y2={sb.y} stroke="#fbbf24" strokeWidth="2" />
                    <circle cx={sa.x} cy={sa.y} r="3.5" fill="#fbbf24" />
                    <circle cx={sv.x} cy={sv.y} r="4.5" fill="#f59e0b" />
                    <circle cx={sb.x} cy={sb.y} r="3.5" fill="#fbbf24" />
                    <rect x={sv.x + 8} y={sv.y - 20} width="46" height="17" rx="4" fill="#020617" fillOpacity="0.9" stroke="#fbbf24" strokeWidth="0.8" />
                    <text x={sv.x + 31} y={sv.y - 8} textAnchor="middle" fill="#fde68a" fontSize="10.5" fontWeight="700">
                      {deg.toFixed(1)}°
                    </text>
                  </g>
                );
              })}

              {/* Draft angle preview */}
              {draftAnglePts.length > 0 && (() => {
                const pts = draftAnglePts.map(toScreenPt);
                const last = hoverImgPt ? toScreenPt(hoverImgPt) : pts[pts.length - 1];
                return (
                  <g>
                    {pts.map((p, idx) => (
                      <circle key={idx} cx={p.x} cy={p.y} r="4" fill="#fbbf24" />
                    ))}
                    {pts.length === 1 && (
                      <line x1={pts[0].x} y1={pts[0].y} x2={last.x} y2={last.y} stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="4 3" />
                    )}
                    {pts.length === 2 && (
                      <>
                        <line x1={pts[0].x} y1={pts[0].y} x2={pts[1].x} y2={pts[1].y} stroke="#fbbf24" strokeWidth="2" />
                        <line x1={pts[1].x} y1={pts[1].y} x2={last.x} y2={last.y} stroke="#fbbf24" strokeWidth="1.5" strokeDasharray="4 3" />
                      </>
                    )}
                  </g>
                );
              })()}

              {/* ROI rectangles & Mean/SD/Min/Max badges */}
              {[...rois, ...(draftRoi ? [{ id: 'draft-roi', ...draftRoi }] : [])].map((roi) => {
                const corners = [
                  toScreenPt({ x: roi.p1.x, y: roi.p1.y }),
                  toScreenPt({ x: roi.p2.x, y: roi.p1.y }),
                  toScreenPt({ x: roi.p2.x, y: roi.p2.y }),
                  toScreenPt({ x: roi.p1.x, y: roi.p2.y }),
                ];
                const polyPts = corners.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
                const minX = Math.min(...corners.map((c) => c.x));
                const maxY = Math.max(...corners.map((c) => c.y));
                const stats = computeRoiStats(image, roi.p1, roi.p2);
                const boxW = 176;
                const labelX = clamp(minX, 8, Math.max(8, viewSize.w - boxW - 8));
                const labelY = clamp(maxY + 6, 8, Math.max(8, viewSize.h - 38));
                return (
                  <g key={roi.id}>
                    <polygon
                      points={polyPts}
                      fill="#10b981"
                      fillOpacity="0.14"
                      stroke="#34d399"
                      strokeWidth="1.8"
                      strokeDasharray="5 3"
                    />
                    {stats.count > 0 && (
                      <g>
                        <rect x={labelX} y={labelY} width={boxW} height="32" rx="5" fill="#020617" fillOpacity="0.92" stroke="#34d399" strokeWidth="0.8" />
                        <text x={labelX + 8} y={labelY + 13} textAnchor="start" fill="#6ee7b7" fontSize="9.5" fontWeight="700">
                          μ {formatNumber(stats.mean)} · σ {formatNumber(stats.sd)}
                        </text>
                        <text x={labelX + 8} y={labelY + 25} textAnchor="start" fill="#cbd5e1" fontSize="9">
                          [{formatNumber(stats.min)} .. {formatNumber(stats.max)}] ({stats.count} px)
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Bottom telemetry HUD */}
            <div
              dir="ltr"
              className="pointer-events-none absolute bottom-2 left-2 rounded-lg border border-slate-700/80 bg-slate-950/85 px-2.5 py-1 font-mono text-[10px] text-cyan-200"
            >
              WC {Math.round(windowCenter)} · WW {Math.round(windowWidth)} · {Math.round(zoom * 100)}% · {rotDeg}°
            </div>

            {/* Zoom controls */}
            <div
              dir="ltr"
              className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-950/85 p-0.5"
            >
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(Number((z - 0.35).toFixed(2)), 0.5, 6))}
                aria-label="Zoom out"
                className="flex h-8 w-8 items-center justify-center rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => clamp(Number((z + 0.35).toFixed(2)), 0.5, 6))}
                aria-label="Zoom in"
                className="flex h-8 w-8 items-center justify-center rounded text-slate-200 hover:bg-slate-800 cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-[300px] flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-[#05080f] p-6 text-center">
            <FileImage className="h-10 w-10 text-slate-600" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-200">{dict.dicom.noFileTitle}</h2>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">{dict.dicom.noFileHint}</p>
            <button
              type="button"
              onClick={handleLoadSample}
              className="mt-1 flex min-h-10 items-center gap-2 rounded-xl bg-cyan-400 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition cursor-pointer"
            >
              <FileImage className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{dict.dicom.loadSampleDicom}</span>
            </button>
          </div>
        )}

        {/* Calibration note */}
        {image && (
          <p className="text-[11px] text-slate-400">
            {image.metadata.pixelSpacingMm ? dict.dicom.pixelSpacingNote : dict.dicom.pixelOnlyNote}
          </p>
        )}
      </div>

      {/* Right / Bottom Side Inspector */}
      <aside className="flex w-full shrink-0 flex-col border-t border-slate-800 bg-slate-900/75 lg:h-full lg:w-[390px] lg:border-s lg:border-t-0 xl:w-[420px]">
        <div className="flex shrink-0 items-center gap-1 border-b border-slate-800 p-2">
          <button
            type="button"
            onClick={() => setSideTab('info')}
            aria-pressed={sideTab === 'info'}
            className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition cursor-pointer ${
              sideTab === 'info'
                ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/50'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{dict.dicom.infoTab}</span>
          </button>
          <button
            type="button"
            onClick={() => setSideTab('eval')}
            aria-pressed={sideTab === 'eval'}
            className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition cursor-pointer ${
              sideTab === 'eval'
                ? 'bg-cyan-500/20 text-cyan-100 ring-1 ring-inset ring-cyan-400/50'
                : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{dict.dicom.evalTab}</span>
          </button>
        </div>

        <div className="clinical-scroll flex-1 overflow-y-auto overflow-x-hidden p-3 lg:p-3.5">
          {sideTab === 'eval' ? (
            <ImageEvaluationPanel
              contextLabel={meta?.fileName ?? 'dicom-case'}
              storageKey={meta ? `dicom:${meta.fileName}` : 'dicom:empty'}
            />
          ) : (
            <div className="space-y-3">
              {/* Anonymize toggle (default ON) */}
              <button
                type="button"
                onClick={() => setAnonymize((v) => !v)}
                aria-pressed={anonymize}
                className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 text-xs font-medium transition cursor-pointer ${
                  anonymize
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-amber-400/60 bg-amber-500/10 text-amber-100'
                }`}
              >
                <span className="flex items-center gap-2">
                  <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{dict.dicom.anonymizeToggle}</span>
                </span>
                <span className="rounded bg-slate-950/50 px-1.5 py-0.5 text-[10px] font-bold">
                  {anonymize ? 'ON' : 'OFF'}
                </span>
              </button>

              {/* Metadata Table */}
              <section className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">{dict.dicom.metadata}</h3>
                {meta ? (
                  <dl className="divide-y divide-slate-800/80 text-xs">
                    {[
                      [dict.dicom.labels.patientName, redact(meta.patientName)],
                      [dict.dicom.labels.patientId, redact(meta.patientId)],
                      [dict.dicom.labels.studyDate, redact(meta.studyDate)],
                      [dict.dicom.labels.modality, meta.modality ?? '—'],
                      ['ViewPosition', meta.viewPosition ?? '—'],
                      [dict.dicom.labels.bodyPart, meta.bodyPart ?? '—'],
                      [dict.dicom.labels.kvp, meta.kvp !== undefined ? `${meta.kvp} kVp` : '—'],
                      [dict.dicom.labels.mas, meta.exposureMas !== undefined ? `${meta.exposureMas} mAs` : '—'],
                      [dict.dicom.labels.rowsCols, `${meta.rows} × ${meta.cols}`],
                      ['BitsAllocated', `${meta.bitsAllocated} bit`],
                      ['Photometric', meta.photometricInterpretation],
                      [
                        dict.dicom.labels.pixelSpacing,
                        meta.pixelSpacingMm
                          ? `${meta.pixelSpacingMm[0].toFixed(2)} × ${meta.pixelSpacingMm[1].toFixed(2)} mm`
                          : '—',
                      ],
                      ['Rescale', `${meta.rescaleSlope} / ${meta.rescaleIntercept}`],
                    ].map(([label, value]) => (
                      <div key={label} className="flex items-center justify-between gap-2 py-1.5">
                        <dt className="text-slate-400">{label}</dt>
                        <dd dir="ltr" className="tabular-nums ltr-unit truncate font-medium text-slate-100">
                          {value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-xs text-slate-400">{dict.dicom.noFileTitle}</p>
                )}
              </section>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
