'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from '@/lib/auth-client';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/logo';

/** Lucide outlines (24 × 24, stroke): several paths per icon. */
const ICON: Record<string, string[]> = {
  // layout-dashboard
  '/': ['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'],
  // clipboard-list
  '/rutinas': ['M9 2h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z', 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2', 'M12 11h4', 'M12 16h4', 'M8 11h.01', 'M8 16h.01'],
  // layers (a block reused across rutinas)
  '/bloques': ['m12.83 2.18 8.74 4.36a1 1 0 0 1 0 1.78l-8.74 4.36a2 2 0 0 1-1.66 0L2.43 8.32a1 1 0 0 1 0-1.78l8.74-4.36a2 2 0 0 1 1.66 0z', 'M2 12a1 1 0 0 0 .58.91l8.6 4.3a2 2 0 0 0 1.65 0l8.58-4.3A1 1 0 0 0 22 12', 'M2 17a1 1 0 0 0 .58.91l8.6 4.3a2 2 0 0 0 1.65 0l8.58-4.3A1 1 0 0 0 22 17'],
  // activity (a pulse line)
  '/ejercicios': ['M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2'],
  // calendar-range
  '/programas': ['M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M16 2v4', 'M3 10h18', 'M8 2v4', 'M17 14h-6', 'M13 18H7', 'M7 14h.01', 'M17 18h.01'],
  // trophy
  '/skills': ['M6 9H4.5a2.5 2.5 0 0 1 0-5H6', 'M18 9h1.5a2.5 2.5 0 0 0 0-5H18', 'M4 22h16', 'M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22', 'M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22', 'M18 2H6v7a6 6 0 0 0 12 0V2z'],
  // biceps-flexed
  '/musculos': ['M12.409 13.017A5 5 0 0 1 22 15c0 3.866-4 7-9 7-4.077 0-8.153-.82-10.371-2.462-.426-.316-.631-.832-.62-1.362C2.118 12.723 2.627 2 10 2a3 3 0 0 1 3 3 2 2 0 0 1-2 2c-1.105 0-1.64-.444-2-1', 'M15 14a5 5 0 0 0-7.584 2', 'M9.964 6.825C8.019 7.977 9.5 13 8 15'],
  // dumbbell
  '/equipos': ['M14.4 14.4 9.6 9.6', 'M18.657 21.485a2 2 0 1 1-2.829-2.828l-1.767 1.768a2 2 0 1 1-2.829-2.829l6.364-6.364a2 2 0 1 1 2.829 2.829l-1.768 1.767a2 2 0 1 1 2.828 2.829z', 'm21.5 21.5-1.4-1.4', 'M3.9 3.9 2.5 2.5', 'M6.404 12.768a2 2 0 1 1-2.829-2.829l1.768-1.767a2 2 0 1 1-2.828-2.829l2.828-2.828a2 2 0 1 1 2.829 2.828l1.767-1.768a2 2 0 1 1 2.829 2.829z'],
  // map-pin
  '/variantes': ['M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0', 'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  // clapperboard
  '/biblioteca': ['M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z', 'm6.2 5.3 3.1 3.9', 'm12.4 3.4 3.1 4', 'M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'],
  // users
  '/usuarios': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  // credit-card
  '/cobros': ['M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M2 10h20'],
  // badge-dollar-sign
  '/plan': ['M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z', 'M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8', 'M12 18V6'],
  // palette
  '/marca': ['M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2.2a1.8 1.8 0 0 0-1.4 2.9l.3.4a1.7 1.7 0 0 1-1.3 2.7z', 'M13.5 6.5h.01', 'M17.5 10.5h.01', 'M6.5 12.5h.01', 'M8.5 7.5h.01'],
  // smartphone
  '/bienvenida': ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01'],
  // chart-column
  '/reportes': ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
};

/** The items, in order; a thin rule separates the three areas. */
const groups: { href: string; label: string }[][] = [
  [
    { href: '/', label: es.nav.dashboard },
    { href: '/rutinas', label: es.nav.workouts },
    { href: '/bloques', label: es.nav.savedBlocks },
    { href: '/ejercicios', label: es.nav.exercises },
    { href: '/programas', label: es.nav.programs },
    { href: '/skills', label: es.nav.skills },
  ],
  [
    { href: '/musculos', label: es.nav.muscles },
    { href: '/equipos', label: es.nav.equipment },
    { href: '/variantes', label: es.nav.variants },
    { href: '/biblioteca', label: es.nav.media },
  ],
  [
    { href: '/usuarios', label: es.nav.users },
    { href: '/cobros', label: es.nav.payments },
    { href: '/plan', label: es.nav.plan },
    { href: '/marca', label: es.nav.brand },
    { href: '/bienvenida', label: es.nav.welcome },
    { href: '/reportes', label: es.nav.reports },
  ],
];

function initials(name?: string | null, email?: string): string {
  const src = (name ?? email ?? '').trim();
  if (!src) return 'DM';
  const parts = src.split(/\s+/);
  const combined =
    parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : src.slice(0, 2);
  return combined.toUpperCase() || 'DM';
}

/** The editors (a program, rutina, skill or saved block) get the whole width: the menu collapses to icons. */
const COLLAPSED_ON = /^\/(programas|rutinas|skills|bloques)\/[^/]+/;

export function Sidebar({ user }: { user: { email: string; name?: string | null } }) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = COLLAPSED_ON.test(pathname);
  // Collapsed, the menu widens over the page while the pointer is on it.
  const [hover, setHover] = useState(false);
  const open = !collapsed || hover;

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  const label = (text: string, extra?: string) => <span className={cn('min-w-0 truncate transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0', extra)}>{text}</span>;

  return (
    <aside className={cn('relative shrink-0 transition-[width] duration-200 ease-out', collapsed ? 'w-[60px]' : 'w-[244px]')}>
      <div
        onMouseEnter={() => collapsed && setHover(true)}
        onMouseLeave={() => setHover(false)}
        className={cn(
          'absolute inset-y-0 left-0 z-30 flex flex-col overflow-hidden border-r border-line bg-surface transition-[width,box-shadow] duration-200 ease-out',
          open ? 'w-[244px]' : 'w-[60px]',
          collapsed && hover && 'shadow-[12px_0_32px_-16px_rgba(26,26,23,0.25)]',
        )}
      >
        <div className={cn('flex items-end gap-2 pb-4 pt-5', collapsed ? 'px-3' : 'px-[18px]')}>
          <Logo className="h-7 shrink-0" />
          <div className={cn('flex flex-col gap-[3px] transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the brand's own lettering */}
            <img src="/logo-wordmark.png" alt="" className="h-[15px] w-[61px] skew-x-[12deg] select-none" />
            <span className="select-none whitespace-nowrap text-[8.5px] font-bold uppercase leading-none tracking-[0.245em] text-ink">Workout</span>
          </div>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden px-2.5 pb-3 pt-1.5 [scrollbar-width:none]">
          {groups.map((items, g) => (
            <div key={g} className={cn('flex flex-col gap-0.5', g > 0 && 'mt-1.5 border-t border-line-3 pt-1.5')}>
              {items.map((item) => {
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={open ? undefined : item.label}
                    aria-label={item.label}
                    className={cn(
                      'flex h-9 items-center gap-2.5 whitespace-nowrap rounded-[7px] pl-[11px] pr-2.5 text-sm',
                      active ? 'bg-[#f3efe8] font-semibold text-ink' : 'font-medium text-ink-3 hover:bg-surface-2 hover:text-ink',
                    )}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', active ? 'text-accent' : 'text-ink-3')}>
                      {ICON[item.href]!.map((d, i) => (
                        <path key={i} d={d} />
                      ))}
                    </svg>
                    {label(item.label)}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <button
          onClick={async () => {
            await signOut();
            router.replace('/login');
          }}
          title={es.app.signOut}
          className="flex items-center gap-2.5 whitespace-nowrap border-t border-line-3 py-3 pl-[15px] pr-3.5 text-left hover:bg-surface-2"
        >
          <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-semibold text-white">
            {initials(user.name, user.email)}
          </span>
          <span className={cn('min-w-0 transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
            <span className="block truncate text-[13px] font-semibold text-ink">{user.name ?? user.email}</span>
            <span className="block text-[11px] text-muted">{es.nav.role}</span>
          </span>
          <span className={cn('ml-auto shrink-0 text-[13px] text-faint transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>⏎</span>
        </button>
      </div>
    </aside>
  );
}
