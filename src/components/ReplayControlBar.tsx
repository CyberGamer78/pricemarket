import {
  Crosshair,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type { CandleBar } from '../types/chart';

export const REPLAY_SPEEDS = [0.5, 1, 2, 5, 10] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

interface ReplayControlBarProps {
  candles: CandleBar[];
  replayIndex: number;
  pickingStartBar: boolean;
  playing: boolean;
  speed: ReplaySpeed;
  timezone: string;
  onTogglePickStartBar: () => void;
  onTogglePlay: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onSeekIndex: (index: number) => void;
  onChangeSpeed: (speed: ReplaySpeed) => void;
  onExit: () => void;
}

function formatReplayTimestamp(epochSec: number | undefined, timezone: string): string {
  if (typeof epochSec !== 'number') return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      day: '2-digit',
      month: 'short',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epochSec * 1000));
  } catch {
    return new Date(epochSec * 1000).toISOString().slice(0, 16);
  }
}

export function ReplayControlBar({
  candles,
  replayIndex,
  pickingStartBar,
  playing,
  speed,
  timezone,
  onTogglePickStartBar,
  onTogglePlay,
  onStepBack,
  onStepForward,
  onSeekIndex,
  onChangeSpeed,
  onExit,
}: ReplayControlBarProps) {
  const total = candles.length;
  const clampedIdx = Math.max(0, Math.min(total - 1, replayIndex));
  const currentBar = candles[clampedIdx];
  const atStart = clampedIdx <= 0;
  const atEnd = clampedIdx >= total - 1;

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="shrink-0 border-t border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2.5 z-30"
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onTogglePickStartBar}
          className={`h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            pickingStartBar
              ? 'border-sky-500 bg-sky-500 text-neutral-950 font-semibold'
              : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:border-slate-300 dark:hover:border-neutral-700'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5 shrink-0" />
          <span>{pickingStartBar ? 'Click a bar on chart...' : 'Pick start bar'}</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onStepBack}
            disabled={atStart || total === 0}
            title="Step back 1 bar"
            aria-label="Step back 1 bar"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={total === 0 || (atEnd && !playing)}
            title={playing ? 'Pause replay' : 'Play replay'}
            aria-label={playing ? 'Pause replay' : 'Play replay'}
            className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={onStepForward}
            disabled={atEnd || total === 0}
            title="Step forward 1 bar"
            aria-label="Step forward 1 bar"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Speed selector */}
        <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-neutral-400">
          <span className="hidden sm:inline">Speed</span>
          <select
            value={speed}
            onChange={(e) => onChangeSpeed(Number(e.target.value) as ReplaySpeed)}
            aria-label="Replay speed"
            className="h-8 px-2 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-xs font-mono-tabular text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
          >
            {REPLAY_SPEEDS.map((sp) => (
              <option key={sp} value={sp}>
                {sp}x
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Center scrubber + bar counter */}
      {total > 1 && (
        <div className="flex items-center gap-3 flex-1 min-w-48 max-w-md">
          <input
            type="range"
            min={0}
            max={total - 1}
            value={clampedIdx}
            onChange={(e) => onSeekIndex(Number(e.target.value))}
            aria-label="Replay bar position"
            className="flex-1 accent-sky-500 cursor-pointer"
          />
          <span className="text-xs font-mono-tabular text-slate-700 dark:text-neutral-200 whitespace-nowrap shrink-0">
            Bar {clampedIdx + 1}/{total}
          </span>
        </div>
      )}

      {/* Right timestamp, causal guarantee note, Exit */}
      <div className="flex items-center gap-2.5 text-xs ml-auto">
        <div className="hidden xl:flex items-center gap-2 text-slate-500 dark:text-neutral-400 whitespace-nowrap">
          <span className="font-mono-tabular text-slate-700 dark:text-neutral-200">
            {formatReplayTimestamp(currentBar?.time, timezone)}
          </span>
          <span aria-hidden="true">·</span>
          <span>No future bars visible to indicators</span>
        </div>

        <button
          type="button"
          onClick={onExit}
          className="h-8 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-rose-600 dark:hover:text-rose-400 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span>Exit Replay</span>
        </button>
      </div>
    </div>
  );
}
