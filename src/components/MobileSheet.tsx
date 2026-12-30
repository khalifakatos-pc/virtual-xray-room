import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { getDictionary } from '../i18n';
import { useLabStore } from '../store/useLabStore';

export interface MobileSheetTab {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
  content: ReactNode;
}

export interface MobileSheetProps {
  tabs: MobileSheetTab[];
  activeTab: string;
  onTabChange: (id: string) => void;
  headerAction?: ReactNode;
}

type SnapState = 'collapsed' | 'half' | 'expanded';

const SNAP_FRACTIONS: Record<SnapState, number> = {
  collapsed: 0.14,
  half: 0.46,
  expanded: 0.80,
};

const COLLAPSED_MIN_PX = 96;

function getSnapHeightPx(snap: SnapState, vh: number): number {
  const safeVh = Math.max(480, vh);
  if (snap === 'collapsed') return Math.max(COLLAPSED_MIN_PX, Math.min(116, Math.round(safeVh * SNAP_FRACTIONS.collapsed)));
  return Math.round(safeVh * SNAP_FRACTIONS[snap]);
}

function nearestSnap(heightPx: number, vh: number): SnapState {
  const candidates: SnapState[] = ['collapsed', 'half', 'expanded'];
  let best: SnapState = 'half';
  let bestDist = Number.POSITIVE_INFINITY;
  for (const snap of candidates) {
    const dist = Math.abs(heightPx - getSnapHeightPx(snap, vh));
    if (dist < bestDist) {
      bestDist = dist;
      best = snap;
    }
  }
  return best;
}

export function MobileSheet({ tabs, activeTab, onTabChange, headerAction }: MobileSheetProps) {
  const language = useLabStore((s) => s.language);
  const dict = getDictionary(language);

  const [snap, setSnap] = useState<SnapState>('half');
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);
  const dragRef = useRef<{ startY: number; startHeight: number; moved: boolean } | null>(null);

  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const computedHeightPx = dragHeightPx ?? getSnapHeightPx(snap, vh);
  const minPx = COLLAPSED_MIN_PX;
  const maxPx = Math.round(vh * 0.85);

  const currentTab = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  const handleToggleExpand = () => {
    setSnap((prev) => (prev === 'collapsed' ? 'half' : prev === 'half' ? 'expanded' : 'half'));
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragRef.current = {
      startY: e.clientY,
      startHeight: getSnapHeightPx(snap, window.innerHeight),
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const deltaY = drag.startY - e.clientY;
    if (Math.abs(deltaY) > 6) {
      drag.moved = true;
    }
    const next = Math.max(minPx, Math.min(maxPx, drag.startHeight + deltaY));
    setDragHeightPx(next);
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (!drag.moved) {
      setDragHeightPx(null);
      handleToggleExpand();
      return;
    }

    const deltaY = drag.startY - e.clientY;
    const finalHeight = Math.max(minPx, Math.min(maxPx, drag.startHeight + deltaY));
    setSnap(nearestSnap(finalHeight, window.innerHeight));
    setDragHeightPx(null);
  };

  const handleTabClick = (id: string) => {
    onTabChange(id);
    if (snap === 'collapsed') {
      setSnap('half');
    }
  };

  return (
    <section
      aria-label={dict.mobile.controls}
      style={{ height: `${computedHeightPx}px` }}
      className={`fixed inset-x-0 bottom-0 z-30 flex flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/90 bg-slate-950/95 shadow-[0_-8px_30px_rgba(0,0,0,0.45)] backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden ${
        dragHeightPx === null ? 'transition-[height] duration-200 ease-out' : ''
      }`}
    >
      {/* Drag Handle Strip */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-1.5 pb-1">
        <div
          role="slider"
          aria-label={snap === 'expanded' ? dict.mobile.collapse : dict.mobile.expand}
          aria-valuemin={0}
          aria-valuemax={2}
          aria-valuenow={snap === 'collapsed' ? 0 : snap === 'half' ? 1 : 2}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleToggleExpand();
            } else if (e.key === 'ArrowUp') {
              setSnap((prev) => (prev === 'collapsed' ? 'half' : 'expanded'));
            } else if (e.key === 'ArrowDown') {
              setSnap((prev) => (prev === 'expanded' ? 'half' : 'collapsed'));
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          className="flex flex-1 min-h-8 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
        >
          <span className="h-1.5 w-12 rounded-full bg-slate-600/90" aria-hidden="true" />
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {headerAction}
          <button
            type="button"
            onClick={() => setSnap((prev) => (prev === 'collapsed' ? 'half' : prev === 'half' ? 'expanded' : 'collapsed'))}
            aria-label={snap === 'expanded' ? dict.mobile.collapse : dict.mobile.expand}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 cursor-pointer"
          >
            {snap === 'expanded' ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Tab Bar */}
      <div
        role="tablist"
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-slate-800/90 px-2 pb-1 clinical-scroll"
      >
        {tabs.map((tab) => {
          const active = tab.id === currentTab?.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleTabClick(tab.id)}
              className={`relative flex min-h-10 flex-1 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                active
                  ? 'bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-400/40'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  dir="ltr"
                  className="ltr-unit rounded-full bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300"
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div
        role="tabpanel"
        className="clinical-scroll flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
      >
        {snap !== 'collapsed' ? currentTab?.content : null}
      </div>
    </section>
  );
}
