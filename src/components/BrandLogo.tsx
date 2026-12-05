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
  const dimensions =
    size === 'xl' ? 'w-16 h-16 sm:w-20 sm:h-20 rounded-xl' : size === 'md' ? 'w-9 h-9 rounded-lg' : 'w-6 h-6 rounded-md';

  const textSize =
    size === 'xl'
      ? 'text-3xl sm:text-4xl font-bold tracking-tight'
      : size === 'md'
        ? 'text-lg font-bold tracking-tight'
        : 'text-sm font-bold tracking-tight';

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <img
        src="/assets/aistudio/image_1e044421.png"
        alt={showWordmark ? '' : APP_NAME}
        aria-hidden={showWordmark ? true : undefined}
        className={`${dimensions} shrink-0 object-cover border border-slate-200/80 dark:border-neutral-800`}
      />

      {showWordmark && (
        <span
          className={`${textSize} text-slate-900 dark:text-neutral-100 whitespace-nowrap`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          ChartBazaa<span className="text-amber-500 dark:text-amber-400">₹</span>
        </span>
      )}
    </div>
  );
}
