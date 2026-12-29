'use client';

// The chain of the design editors: whole, several numbers go together; broken, each on its own.
import { cn } from '@/lib/utils';
import { IconButton } from './icon-button';

const LINKED = 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71';
const UNLINKED = 'm18.84 12.25 1.72-1.71a5 5 0 0 0-.14-7.07 5 5 0 0 0-6.95 0l-1.72 1.71M5.17 11.75l-1.71 1.71a5 5 0 0 0 .12 7.07 5 5 0 0 0 6.95 0l1.71-1.71M8 2v3M2 8h3M16 19v3M19 16h3';

export function ChainButton({ linked, label, onClick }: { linked: boolean; /** What a click does. */ label: string; onClick: () => void }) {
  return (
    <IconButton label={label} className={cn('-my-1 h-7 w-7', linked && 'text-accent')} onClick={onClick}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={linked ? LINKED : UNLINKED} />
      </svg>
    </IconButton>
  );
}
