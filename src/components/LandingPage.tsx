import { ArrowRight, Moon, Sun } from 'lucide-react';
import { APP_NAME } from '../../shared/brand';
import { BrandLogo } from './BrandLogo';

export type AuthMode = 'login' | 'signup' | 'forgot';

interface LandingPageProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenAuth: (mode: AuthMode) => void;
}

export function LandingPage({ theme, onToggleTheme, onOpenAuth }: LandingPageProps) {
  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-[#000000] text-slate-900 dark:text-neutral-100">
      {/* Three-Zone Top Bar */}
      <header className="border-b border-slate-200 dark:border-neutral-800/80 bg-white/80 dark:bg-[#000000]/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-md"
          >
            <BrandLogo size="sm" />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-neutral-400">
            <a
              href="#markets"
              className="hover:text-slate-900 dark:hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              Markets
            </a>
            <a
              href="#architecture"
              className="hover:text-slate-900 dark:hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              Architecture
            </a>
            <a
              href="#access"
              className="hover:text-slate-900 dark:hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              Access
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-10 h-10 flex items-center justify-center rounded-lg border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="h-10 px-4 rounded-lg bg-slate-900 dark:bg-sky-500 hover:bg-slate-800 dark:hover:bg-sky-400 text-white dark:text-neutral-950 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              Login
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-16 sm:pt-20 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center">
              <div className="mb-7">
                <BrandLogo size="xl" />
              </div>

              <h1
                className="font-display font-bold tracking-tight text-slate-900 dark:text-neutral-50 leading-[1.08] mb-5"
                style={{
                  fontSize: 'clamp(2.25rem, 4vw, 3.5rem)',
                  textWrap: 'balance',
                }}
              >
                Clean price action charting built for Indian and global markets.
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-neutral-300 max-w-xl leading-relaxed mb-8">
                A distraction-free alternative to bloated charting terminals. Inspect NSE, BSE, US equities, and crypto OHLCV candles backed by your own MongoDB Atlas cache.
              </p>

              <div className="flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="h-12 px-6 rounded-lg bg-sky-500 hover:bg-sky-400 text-neutral-950 font-semibold text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#000000]"
                >
                  <span>Login</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="h-12 px-6 rounded-lg border border-slate-300 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] hover:border-slate-400 dark:hover:border-neutral-700 text-slate-900 dark:text-neutral-100 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
                >
                  Sign up
                </button>
              </div>

              <p className="mt-5 text-xs text-slate-500 dark:text-neutral-400">
                Personal charting workspace · Open email sign-up · 6-digit OTP recovery
              </p>
            </div>

            {/* Clean Architectural Chart Specimen */}
            <div className="lg:col-span-5 flex flex-col">
              <div className="flex-1 rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] p-5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-neutral-800">
                  <div>
                    <div className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-neutral-100">
                      ^NSEI
                    </div>
                    <div className="text-xs text-slate-500 dark:text-neutral-400">
                      NIFTY 50 Index · NSE · IST
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
                      1m · 5m · 15m · 1h · 1D
                    </div>
                    <div className="text-xs text-emerald-600 dark:text-emerald-400">
                      OHLCV + Volume
                    </div>
                  </div>
                </div>

                {/* Precision vector candlestick illustration */}
                <div className="py-6">
                  <svg
                    viewBox="0 0 360 180"
                    className="w-full h-44"
                    role="img"
                    aria-label="Stylized OHLCV candlestick chart illustration"
                  >
                    <g className="stroke-slate-200 dark:stroke-neutral-800" strokeWidth="1">
                      <line x1="0" y1="36" x2="360" y2="36" />
                      <line x1="0" y1="78" x2="360" y2="78" />
                      <line x1="0" y1="120" x2="360" y2="120" />
                      <line x1="0" y1="156" x2="360" y2="156" />
                    </g>
                    {/* Candles */}
                    {[
                      { x: 24, o: 124, c: 112, h: 105, l: 132, up: true, v: 14 },
                      { x: 52, o: 112, c: 120, h: 108, l: 128, up: false, v: 10 },
                      { x: 80, o: 118, c: 100, h: 95, l: 124, up: true, v: 18 },
                      { x: 108, o: 100, c: 106, h: 96, l: 114, up: false, v: 12 },
                      { x: 136, o: 105, c: 88, h: 82, l: 110, up: true, v: 22 },
                      { x: 164, o: 88, c: 94, h: 84, l: 101, up: false, v: 11 },
                      { x: 192, o: 93, c: 74, h: 68, l: 98, up: true, v: 25 },
                      { x: 220, o: 74, c: 79, h: 70, l: 86, up: false, v: 14 },
                      { x: 248, o: 78, c: 58, h: 52, l: 82, up: true, v: 28 },
                      { x: 276, o: 58, c: 64, h: 54, l: 72, up: false, v: 15 },
                      { x: 304, o: 63, c: 42, h: 35, l: 68, up: true, v: 24 },
                      { x: 332, o: 42, c: 30, h: 22, l: 48, up: true, v: 30 },
                    ].map((b) => {
                      const color = b.up ? '#10B981' : '#EF4444';
                      const top = Math.min(b.o, b.c);
                      const height = Math.max(4, Math.abs(b.o - b.c));
                      return (
                        <g key={b.x}>
                          <line x1={b.x} y1={b.h} x2={b.x} y2={b.l} stroke={color} strokeWidth="1.75" />
                          <rect x={b.x - 6} y={top} width="12" height={height} rx="1.5" fill={color} />
                          <rect
                            x={b.x - 5}
                            y={176 - b.v}
                            width="10"
                            height={b.v}
                            rx="1"
                            fill={color}
                            fillOpacity="0.3"
                          />
                        </g>
                      );
                    })}
                  </svg>
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between text-xs text-slate-500 dark:text-neutral-400">
                  <span>Yahoo Finance server proxy</span>
                  <span>MongoDB TTL cache</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Markets & Architecture Breakdown */}
        <section
          id="markets"
          className="border-t border-slate-200 dark:border-neutral-800/80 bg-white dark:bg-[#050505]"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div id="architecture" className="space-y-2">
              <div className="text-xs font-mono-tabular text-sky-600 dark:text-sky-400">01</div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-neutral-100">
                Indian & Global Instruments
              </h2>
              <p className="text-sm text-slate-600 dark:text-neutral-400 leading-relaxed">
                Track <span className="font-mono-tabular">^NSEI</span>,{' '}
                <span className="font-mono-tabular">^NSEBANK</span>,{' '}
                <span className="font-mono-tabular">.NS</span> /{' '}
                <span className="font-mono-tabular">.BO</span> equities, US stocks, and crypto with exchange-local timestamps.
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-mono-tabular text-sky-600 dark:text-sky-400">02</div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-neutral-100">
                MongoDB Atlas Caching
              </h2>
              <p className="text-sm text-slate-600 dark:text-neutral-400 leading-relaxed">
                Candles are indexed by symbol, interval, and timestamp. Old intraday bars expire automatically via TTL indexes while daily history stays cached.
              </p>
            </div>

            <div id="access" className="space-y-2">
              <div className="text-xs font-mono-tabular text-sky-600 dark:text-sky-400">03</div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-neutral-100">
                Personal Isolated Accounts
              </h2>
              <p className="text-sm text-slate-600 dark:text-neutral-400 leading-relaxed">
                Sign up with email and password hashed with bcrypt, strict per-user data isolation, and 6-digit OTP password recovery via Resend.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-neutral-800/80 py-6 px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-neutral-400">
          <span>{APP_NAME}</span>
          <a
            href="https://www.tradingview.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-slate-900 dark:hover:text-neutral-200 underline underline-offset-2"
          >
            Charts powered by TradingView Lightweight Charts
          </a>
        </div>
      </footer>
    </div>
  );
}
