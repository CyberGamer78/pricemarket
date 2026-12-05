import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fetchPresets, searchSymbols } from '../lib/api';
import type { SymbolSearchResult } from '../types/chart';

interface SymbolSearchModalProps {
  open: boolean;
  currentSymbol: string;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
}

export function SymbolSearchModal({
  open,
  currentSymbol,
  onClose,
  onSelectSymbol,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState('');
  const [presets, setPresets] = useState<SymbolSearchResult[]>([]);
  const [results, setResults] = useState<SymbolSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setError(null);
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    if (presets.length === 0) {
      fetchPresets()
        .then((items) => {
          setPresets(items);
          setResults(items);
        })
        .catch(() => {
          // Non-fatal; user can still type a symbol directly
        });
    } else {
      setResults(presets);
    }
  }, [open, presets]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(presets);
      setLoading(false);
      setError(null);
      setActiveIndex(0);
      return;
    }

    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      searchSymbols(trimmed)
        .then((items) => {
          setResults(items);
          setActiveIndex(0);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Search failed.');
          setResults([]);
        })
        .finally(() => {
          setLoading(false);
        });
    }, 240);

    return () => window.clearTimeout(timer);
  }, [query, open, presets]);

  if (!open) return null;

  function chooseSymbol(sym: string) {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    onSelectSymbol(clean);
    onClose();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (results.length > 0 ? Math.min(prev + 1, results.length - 1) : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (results[activeIndex]) {
        chooseSymbol(results[activeIndex].symbol);
      } else if (query.trim()) {
        chooseSymbol(query);
      }
    }
  }

  const trimmedQuery = query.trim().toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-[2px] pt-12 sm:pt-20 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Symbol search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 border-b border-slate-200 dark:border-neutral-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Search symbol or name (e.g. ^NSEI, ^NSEBANK, RELIANCE.NS, AAPL)"
            className="w-full h-12 bg-transparent text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close symbol search"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800/70">
          {loading && (
            <div className="px-4 py-6 text-xs text-slate-500 dark:text-neutral-400">
              Searching Yahoo Finance symbols...
            </div>
          )}

          {!loading && error && (
            <div className="px-4 py-5 text-xs text-rose-600 dark:text-rose-400">
              {error}
              {trimmedQuery && (
                <button
                  type="button"
                  onClick={() => chooseSymbol(trimmedQuery)}
                  className="ml-2 underline font-medium cursor-pointer"
                >
                  Load {trimmedQuery} directly
                </button>
              )}
            </div>
          )}

          {!loading && !error && results.length === 0 && (
            <div className="px-4 py-6 text-xs text-slate-500 dark:text-neutral-400 flex items-center justify-between gap-4">
              <span>No matching symbols found.</span>
              {trimmedQuery && (
                <button
                  type="button"
                  onClick={() => chooseSymbol(trimmedQuery)}
                  className="px-3 py-1.5 rounded-md bg-sky-500 text-neutral-950 font-medium cursor-pointer whitespace-nowrap"
                >
                  Open {trimmedQuery}
                </button>
              )}
            </div>
          )}

          {!loading &&
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const isCurrent = item.symbol === currentSymbol;
              return (
                <button
                  key={`${item.symbol}-${item.exchange}`}
                  type="button"
                  onClick={() => chooseSymbol(item.symbol)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`w-full min-h-11 px-4 py-2.5 flex items-center justify-between gap-4 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500/10 dark:bg-sky-500/15'
                      : 'hover:bg-slate-50 dark:hover:bg-neutral-800/50'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <span className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-neutral-100 shrink-0">
                      {item.symbol}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                      {item.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
                    {isCurrent && (
                      <>
                        <span className="text-sky-600 dark:text-sky-400 font-medium">Active</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{item.exchange}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.type}</span>
                  </div>
                </button>
              );
            })}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000]/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-400">
          <span>Use NSE (.NS), BSE (.BO), or index symbols (^NSEI, ^NSEBANK)</span>
          <span className="hidden sm:inline font-mono-tabular">Esc to close</span>
        </div>
      </div>
    </div>
  );
}
