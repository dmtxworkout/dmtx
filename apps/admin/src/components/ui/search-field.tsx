'use client';

import { cn } from '@/lib/utils';

/** The search box of a list page: full width under the title, a magnifier at its left. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn('flex h-10 w-full min-w-0 shrink items-center gap-2.5 rounded-lg border border-line-2 bg-surface px-3 focus-within:border-accent/40', className)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted-2" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-muted-2 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
      />
    </div>
  );
}
