import {
  ArrowUpRight,
  Brush,
  ChevronRight,
  Columns3,
  Crosshair,
  EyeOff,
  GitFork,
  Grid2x2,
  Lock,
  Magnet,
  MessageSquareText,
  Minus,
  MoveDiagonal,
  Ruler,
  Shapes,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Type,
  Waves,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  DRAWING_TOOL_GROUPS,
  type DrawingToolGroup,
  type DrawingToolItem,
} from '../config/drawingTools';
import type { DrawingToolId } from '../drawings/types';

interface LeftDrawingBarProps {
  activeTool: DrawingToolId;
  magnetEnabled: boolean;
  lockAllDrawings: boolean;
  hideAllDrawings: boolean;
  hasDrawings: boolean;
  onSelectTool: (tool: DrawingToolId) => void;
  onToggleMagnet: () => void;
  onToggleLockAll: () => void;
  onToggleHideAll: () => void;
  onClearAllDrawings: () => void;
}

function ToolIcon({
  name,
  className = 'w-4 h-4',
}: {
  name: DrawingToolItem['iconName'];
  className?: string;
}) {
  switch (name) {
    case 'crosshair':
      return <Crosshair className={className} />;
    case 'trendline':
      return <MoveDiagonal className={className} />;
    case 'ray':
      return <ArrowUpRight className={className} />;
    case 'horizontal':
      return <Minus className={className} />;
    case 'vertical':
      return <Columns3 className={className} />;
    case 'channel':
    case 'fib':
      return <SlidersHorizontal className={className} />;
    case 'pitchfork':
      return <GitFork className={className} />;
    case 'gann':
      return <Grid2x2 className={className} />;
    case 'rectangle':
      return <Square className={className} />;
    case 'brush':
      return <Brush className={className} />;
    case 'shape':
      return <Shapes className={className} />;
    case 'pattern':
      return <Waves className={className} />;
    case 'text':
      return <Type className={className} />;
    case 'annotation':
      return <MessageSquareText className={className} />;
    case 'measure':
      return <Ruler className={className} />;
    case 'long':
      return <TrendingUp className={className} />;
    case 'short':
      return <TrendingDown className={className} />;
    case 'magnet':
      return <Magnet className={className} />;
    case 'lock':
      return <Lock className={className} />;
    case 'hide':
      return <EyeOff className={className} />;
    case 'trash':
      return <Trash2 className={className} />;
  }
}

export function LeftDrawingBar({
  activeTool,
  magnetEnabled,
  lockAllDrawings,
  hideAllDrawings,
  hasDrawings,
  onSelectTool,
  onToggleMagnet,
  onToggleLockAll,
  onToggleHideAll,
  onClearAllDrawings,
}: LeftDrawingBarProps) {
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [flyoutTop, setFlyoutTop] = useState<number>(8);
  const [lastUsedByGroup, setLastUsedByGroup] = useState<Record<string, string>>({});
  const railRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!openGroupId) return;

    function handleClickOutside(e: MouseEvent) {
      if (railRef.current && !railRef.current.contains(e.target as Node)) {
        setOpenGroupId(null);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpenGroupId(null);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openGroupId]);

  function handleGroupClick(group: DrawingToolGroup, buttonEl: HTMLButtonElement) {
    if (group.items.length === 1 && group.items[0].toolId) {
      onSelectTool(group.items[0].toolId);
      setOpenGroupId(null);
      return;
    }

    if (openGroupId === group.id) {
      setOpenGroupId(null);
      return;
    }

    const railRect = railRef.current?.getBoundingClientRect();
    const btnRect = buttonEl.getBoundingClientRect();
    if (railRect) {
      const estimatedHeight = group.items.length * 42 + 44;
      const rawTop = btnRect.top - railRect.top;
      const maxTop = Math.max(8, railRect.height - estimatedHeight - 8);
      setFlyoutTop(Math.min(Math.max(8, rawTop), maxTop));
    }

    setOpenGroupId(group.id);
  }

  function handleSelectItem(groupId: string, item: DrawingToolItem) {
    if (!item.available) return;

    if (item.toolId) {
      onSelectTool(item.toolId);
      setLastUsedByGroup((prev) => ({ ...prev, [groupId]: item.id }));
      setOpenGroupId(null);
      return;
    }

    if (item.utilityAction === 'magnet') {
      onToggleMagnet();
      return;
    }
    if (item.utilityAction === 'lock') {
      onToggleLockAll();
      return;
    }
    if (item.utilityAction === 'hide') {
      onToggleHideAll();
      return;
    }
    if (item.utilityAction === 'trash') {
      if (hasDrawings) {
        onClearAllDrawings();
      }
      setOpenGroupId(null);
    }
  }

  function isUtilityActive(action: DrawingToolItem['utilityAction']): boolean {
    if (action === 'magnet') return magnetEnabled;
    if (action === 'lock') return lockAllDrawings;
    if (action === 'hide') return hideAllDrawings;
    return false;
  }

  const openGroup = DRAWING_TOOL_GROUPS.find((g) => g.id === openGroupId) ?? null;

  return (
    <aside
      ref={railRef}
      aria-label="Drawing tools"
      className="relative z-30 w-11 sm:w-12 shrink-0 border-r border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] flex flex-col items-center py-2 gap-1 select-none"
    >
      <div className="w-full flex flex-col items-center gap-1 overflow-y-auto no-scrollbar">
        {DRAWING_TOOL_GROUPS.map((group) => {
          const rememberedId = lastUsedByGroup[group.id];
          const displayItem =
            group.items.find((i) => i.id === rememberedId) ?? group.items[0];
          const isGroupOpen = openGroupId === group.id;
          const hasActiveTool = group.items.some((item) => item.toolId === activeTool);
          const hasActiveUtility = group.items.some(
            (item) => item.utilityAction && isUtilityActive(item.utilityAction)
          );

          return (
            <button
              key={group.id}
              type="button"
              onClick={(e) => handleGroupClick(group, e.currentTarget)}
              aria-expanded={group.items.length > 1 ? isGroupOpen : undefined}
              aria-haspopup={group.items.length > 1 ? 'menu' : undefined}
              title={displayItem.label}
              className={`relative w-10 h-11 sm:h-10 flex items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                isGroupOpen
                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                  : hasActiveTool || hasActiveUtility
                    ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 border border-slate-200 dark:border-neutral-700'
                    : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-200/60 dark:hover:bg-neutral-800/70'
              }`}
            >
              <ToolIcon name={displayItem.iconName} className="w-4 h-4" />
              {group.items.length > 1 && (
                <ChevronRight
                  className="w-2.5 h-2.5 absolute right-0.5 bottom-0.5 opacity-60 rotate-45"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}

        {/* Direct quick Magnet indicator button for single-tap access */}
        <div className="w-6 h-px bg-slate-200 dark:bg-neutral-800 my-1 shrink-0" aria-hidden="true" />
        <button
          type="button"
          onClick={onToggleMagnet}
          aria-pressed={magnetEnabled}
          title={magnetEnabled ? 'Magnet Mode: On (snap to OHLC)' : 'Magnet Mode: Off'}
          aria-label="Toggle Magnet Mode"
          className={`w-10 h-10 flex items-center justify-center rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
            magnetEnabled
              ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30'
              : 'text-slate-500 dark:text-neutral-400 hover:bg-slate-200/60 dark:hover:bg-neutral-800/70'
          }`}
        >
          <Magnet className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped Flyout Menu */}
      {openGroup && (
        <div
          role="menu"
          aria-label={openGroup.label}
          style={{ top: `${flyoutTop}px` }}
          className="absolute left-full ml-1.5 w-64 max-w-[calc(100vw-3.75rem)] rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] shadow-xl py-1.5 z-40"
        >
          <div className="px-3 py-1.5 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
              {openGroup.label}
            </span>
          </div>

          <div className="py-1">
            {openGroup.items.map((item) => {
              const isToolActive = item.toolId !== undefined && item.toolId === activeTool;
              const isUtilOn =
                item.utilityAction !== undefined && isUtilityActive(item.utilityAction);
              const isDisabled =
                !item.available || (item.utilityAction === 'trash' && !hasDrawings);

              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={isDisabled}
                  aria-disabled={isDisabled}
                  onClick={() => handleSelectItem(openGroup.id, item)}
                  className={`w-full min-h-11 sm:min-h-10 px-3 py-2 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                    !item.available
                      ? 'text-slate-400 dark:text-neutral-500 cursor-not-allowed opacity-70'
                      : isDisabled
                        ? 'text-slate-400 dark:text-neutral-500 cursor-not-allowed'
                        : isToolActive || isUtilOn
                          ? 'bg-sky-500/12 text-sky-600 dark:text-sky-400 font-medium cursor-pointer'
                          : 'text-slate-700 dark:text-neutral-200 hover:bg-slate-100 dark:hover:bg-neutral-800/70 cursor-pointer'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ToolIcon name={item.iconName} className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>

                  {!item.available && (
                    <span className="text-[11px] text-slate-400 dark:text-neutral-500 whitespace-nowrap shrink-0">
                      Coming soon
                    </span>
                  )}
                  {item.available && (isToolActive || isUtilOn) && (
                    <span className="text-[11px] text-sky-600 dark:text-sky-400 whitespace-nowrap shrink-0">
                      On
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
}
