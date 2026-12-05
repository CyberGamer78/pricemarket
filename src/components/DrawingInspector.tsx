import { EyeOff, Lock, Trash2, Type, Unlock } from 'lucide-react';
import { useState } from 'react';
import { getDrawingTool } from '../drawings/registry';
import type { DrawingObject, DrawingStyle } from '../drawings/types';

interface DrawingInspectorProps {
  drawing: DrawingObject;
  editingText: boolean;
  onStartEditText: () => void;
  onStopEditText: () => void;
  onUpdate: (updates: Partial<DrawingObject>) => void;
  onDelete: () => void;
}

const COLOR_SWATCHES = [
  '#38BDF8',
  '#10B981',
  '#EF4444',
  '#F59E0B',
  '#A78BFA',
  '#F8FAFC',
  '#000000',
];

export function DrawingInspector({
  drawing,
  editingText,
  onStartEditText,
  onStopEditText,
  onUpdate,
  onDelete,
}: DrawingInspectorProps) {
  const plugin = getDrawingTool(drawing.type);
  const [textDraft, setTextDraft] = useState(drawing.text ?? 'Text note');

  function updateStyle(partial: Partial<DrawingStyle>) {
    onUpdate({
      style: {
        ...drawing.style,
        ...partial,
      },
    });
  }

  return (
    <div
      data-chart-ui="true"
      className="absolute top-12 right-3 z-30 max-w-[calc(100%-1.5rem)] rounded-lg border border-slate-200 dark:border-neutral-800 bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-sm shadow-lg px-2.5 py-2 flex flex-col gap-2"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold text-slate-700 dark:text-neutral-200 px-1 whitespace-nowrap">
          {plugin?.label ?? drawing.type}
        </span>

        <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800" aria-hidden="true" />

        {/* Color swatches */}
        <div className="flex items-center gap-1">
          {COLOR_SWATCHES.map((swatch) => {
            const active = drawing.style.color.toLowerCase() === swatch.toLowerCase();
            return (
              <button
                key={swatch}
                type="button"
                onClick={() => updateStyle({ color: swatch, fillColor: swatch })}
                title={`Color ${swatch}`}
                aria-label={`Set color ${swatch}`}
                className={`w-5 h-5 rounded border cursor-pointer transition-transform ${
                  active
                    ? 'scale-110 ring-2 ring-sky-500 border-white dark:border-neutral-900'
                    : 'border-slate-300 dark:border-neutral-700'
                }`}
                style={{ backgroundColor: swatch }}
              />
            );
          })}
          <input
            type="color"
            value={drawing.style.color}
            onChange={(e) => updateStyle({ color: e.target.value, fillColor: e.target.value })}
            aria-label="Custom color"
            className="w-6 h-6 p-0 border border-slate-200 dark:border-neutral-700 rounded bg-transparent cursor-pointer"
          />
        </div>

        <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800" aria-hidden="true" />

        {/* Line width */}
        <div className="flex items-center gap-0.5">
          {[1, 2, 3, 4].map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => updateStyle({ lineWidth: w })}
              className={`h-7 px-2 rounded text-[11px] font-mono-tabular cursor-pointer transition-colors ${
                drawing.style.lineWidth === w
                  ? 'bg-sky-500 text-neutral-950 font-semibold'
                  : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              {w}px
            </button>
          ))}
        </div>

        {/* Line dash style */}
        <div className="flex items-center gap-0.5">
          {(['solid', 'dashed', 'dotted'] as const).map((ls) => (
            <button
              key={ls}
              type="button"
              onClick={() => updateStyle({ lineStyle: ls })}
              className={`h-7 px-2 rounded text-[11px] capitalize cursor-pointer transition-colors ${
                drawing.style.lineStyle === ls
                  ? 'bg-sky-500 text-neutral-950 font-semibold'
                  : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              {ls}
            </button>
          ))}
        </div>

        {/* Fill opacity when applicable */}
        {(plugin?.supportsFill || drawing.type === 'long' || drawing.type === 'short' || drawing.type === 'measure') && (
          <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-neutral-400 px-1">
            <span>Fill</span>
            <input
              type="range"
              min={0}
              max={0.45}
              step={0.05}
              value={drawing.style.fillOpacity ?? 0.14}
              onChange={(e) => updateStyle({ fillOpacity: Number(e.target.value) })}
              className="w-16 accent-sky-500 cursor-pointer"
            />
          </label>
        )}

        <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800" aria-hidden="true" />

        {/* Text edit toggle */}
        {plugin?.supportsText && (
          <button
            type="button"
            onClick={() => {
              if (editingText) {
                onStopEditText();
              } else {
                setTextDraft(drawing.text ?? 'Text note');
                onStartEditText();
              }
            }}
            title="Edit text"
            aria-label="Edit text"
            className={`h-7 px-2 inline-flex items-center gap-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
              editingText
                ? 'bg-sky-500 text-neutral-950'
                : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
            }`}
          >
            <Type className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
        )}

        {/* Lock toggle */}
        <button
          type="button"
          onClick={() => onUpdate({ locked: !drawing.locked })}
          title={drawing.locked ? 'Unlock drawing' : 'Lock drawing'}
          aria-label={drawing.locked ? 'Unlock drawing' : 'Lock drawing'}
          className={`w-7 h-7 flex items-center justify-center rounded cursor-pointer transition-colors ${
            drawing.locked
              ? 'bg-amber-500/20 text-amber-500'
              : 'text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
          }`}
        >
          {drawing.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        </button>

        {/* Hide toggle */}
        <button
          type="button"
          onClick={() => onUpdate({ hidden: true })}
          title="Hide drawing"
          aria-label="Hide drawing"
          className="w-7 h-7 flex items-center justify-center rounded text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer transition-colors"
        >
          <EyeOff className="w-3.5 h-3.5" />
        </button>

        {/* Delete */}
        <button
          type="button"
          onClick={onDelete}
          title="Delete drawing (Delete)"
          aria-label="Delete drawing"
          className="w-7 h-7 flex items-center justify-center rounded text-rose-500 hover:bg-rose-500/15 cursor-pointer transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Inline text editing bar */}
      {plugin?.supportsText && editingText && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onUpdate({ text: textDraft.trim() || 'Text note' });
            onStopEditText();
          }}
          className="flex items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-neutral-800"
        >
          <input
            type="text"
            value={textDraft}
            maxLength={500}
            autoFocus
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="Enter annotation text..."
            className="flex-1 min-w-0 h-8 px-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <select
            value={drawing.style.fontSize ?? 13}
            onChange={(e) => updateStyle({ fontSize: Number(e.target.value) })}
            aria-label="Font size"
            className="h-8 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000] text-xs text-slate-900 dark:text-neutral-100"
          >
            {[11, 13, 16, 20, 24].map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-8 px-3 rounded bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-semibold cursor-pointer"
          >
            Save
          </button>
        </form>
      )}
    </div>
  );
}
