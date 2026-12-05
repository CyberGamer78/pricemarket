import { useId } from 'react';
import { APP_NAME } from '../../shared/brand';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'xl';
  showWordmark?: boolean;
  className?: string;
}

export function BrandLogo({
  size = 'md',
  showWordmark = true,
  className = '',
}: BrandLogoProps) {
  const gradId = useId();
  const dimensions =
    size === 'xl' ? 'w-16 h-16 sm:w-20 sm:h-20' : size === 'md' ? 'w-9 h-9' : 'w-6 h-6';

  const textSize =
    size === 'xl'
      ? 'text-3xl sm:text-4xl font-bold tracking-tight'
      : size === 'md'
        ? 'text-lg font-bold tracking-tight'
        : 'text-sm font-bold tracking-tight';

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${dimensions} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#10B981" />
            <stop offset="55%" stopColor="#0EA5E9" />
            <stop offset="100%" stopColor="#F59E0B" />
          </linearGradient>
        </defs>

        {/* Chamfered outer precision bezel */}
        <path
          d="M16 4H48L60 16V48L48 60H16L4 48V16L16 4Z"
          className="fill-slate-900 dark:fill-[#000000]"
          stroke={`url(#${gradId})`}
          strokeWidth="2.5"
        />

        {/* Subtle inner baseline grid */}
        <path
          d="M14 44H50"
          stroke="currentColor"
          strokeOpacity="0.18"
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Bearish candle (left) */}
        <line x1="21" y1="24" x2="21" y2="45" stroke="#EF4444" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="17.5" y="28" width="7" height="11" rx="1.5" fill="#EF4444" />

        {/* Bullish primary candle + stylized ₹ bars integrated into stem */}
        <line x1="34" y1="14" x2="34" y2="44" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="30" y="19" width="8" height="17" rx="1.75" fill="#10B981" />

        {/* Stylized Rupee-inspired rising step & crossbars */}
        <path
          d="M42 20H50M42 26H49.5M42 20C45.5 20 47 22 47 23.5C47 25 45.5 26 42 26L49 38"
          stroke="#F59E0B"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showWordmark && (
        <span
          className={`${textSize} text-slate-900 dark:text-neutral-100 whitespace-nowrap`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          ChartBazaa<span className="text-amber-500 dark:text-amber-400">₹</span>
        </span>
      )}
      {!showWordmark && <span className="sr-only">{APP_NAME}</span>}
    </div>
  );
}
