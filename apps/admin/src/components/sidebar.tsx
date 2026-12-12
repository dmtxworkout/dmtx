'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from '@/lib/auth-client';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/logo';

/** One line per item: a stroke icon (24 × 24 viewBox) and its label. */
const ICON: Record<string, string> = {
  '/': 'M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 7h6V4h-6z',
  '/rutinas': 'M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10',
  '/bloques': 'M4 5h16v5H4zM4 14h16v5H4zM8 10v4',
  '/ejercicios': 'M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12',
  '/programas': 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4M8 14h3M13 14h3',
  '/skills': 'M12 3l2.5 5.5L20 9.5l-4 4 1 5.5-5-2.7-5 2.7 1-5.5-4-4 5.5-1z',
  '/musculos': 'M12 3c3 0 5 2 5 5v3c0 2-1 3-1 5v5h-8v-5c0-2-1-3-1-5V8c0-3 2-5 5-5z',
  '/equipos': 'M4 12h2M18 12h2M6 9h3v6H6zM15 9h3v6h-3zM9 12h6',
  '/biblioteca': 'M4 7h5l2 2h9v10H4zM4 7V5h5',
  '/usuarios': 'M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1M10 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-2-2.8M15 5.2a3 3 0 0 1 0 5.6',
  '/cobros': 'M3 7h18v10H3zM3 11h18M7 15h3',
  '/plan': 'M12 3v18M16 7.5c0-1.7-1.8-3-4-3s-4 1.3-4 3 1.8 2.5 4 3 4 1.3 4 3-1.8 3-4 3-4-1.3-4-3',
  '/reportes': 'M4 20V10M10 20V4M16 20v-7M22 20H2',
};

const groups: { href: string; label: string }[][] = [
  [{ href: '/', label: es.nav.dashboard }],
  [
    { href: '/rutinas', label: es.nav.workouts },
    { href: '/bloques', label: es.nav.savedBlocks },
    { href: '/ejercicios', label: es.nav.exercises },
    { href: '/programas', label: es.nav.programs },
    { href: '/skills', label: es.nav.skills },
  ],
  [
    { href: '/musculos', label: es.nav.muscles },
    { href: '/equipos', label: es.nav.equipment },
    { href: '/biblioteca', label: es.nav.media },
  ],
  [
    { href: '/usuarios', label: es.nav.users },
    { href: '/cobros', label: es.nav.payments },
    { href: '/plan', label: es.nav.plan },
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

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <aside className={cn('flex shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 ease-out', collapsed ? 'w-[60px]' : 'w-[244px]')}>
      <div className={cn('flex items-end gap-2 pb-4 pt-5', collapsed ? 'justify-center px-0' : 'px-[18px]')}>
        <Logo className="h-7" />
        {!collapsed && (
          <div className="flex flex-col gap-[3px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- the brand's own lettering */}
            <img src="/logo-wordmark.png" alt="" className="h-[15px] w-[61px] skew-x-[12deg] select-none" />
            <span className="select-none text-[8.5px] font-bold uppercase leading-none tracking-[0.245em] text-ink">Workout</span>
          </div>
        )}
      </div>

      <nav className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-3 pt-1.5', collapsed ? 'px-2' : 'px-2.5')}>
        {groups.map((items, g) => (
          <div key={g} className="flex flex-col gap-0.5">
            {items.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={cn(
                    'flex items-center gap-2.5 rounded-[7px] text-sm',
                    collapsed ? 'h-10 justify-center' : 'px-2.5 py-2',
                    active ? 'bg-[#f3efe8] font-semibold text-ink' : 'font-medium text-ink-3 hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', active ? 'text-accent' : 'text-faint')}>
                    <path d={ICON[item.href]} />
                  </svg>
                  {!collapsed && <span className="min-w-0 truncate">{item.label}</span>}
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
        className={cn('flex items-center gap-2.5 border-t border-line-3 py-3 text-left hover:bg-surface-2', collapsed ? 'justify-center px-0' : 'px-3.5')}
      >
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-semibold text-white">
          {initials(user.name, user.email)}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-ink">
                {user.name ?? user.email}
              </span>
              <span className="block text-[11px] text-muted">{es.nav.role}</span>
            </span>
            <span className="ml-auto shrink-0 text-[13px] text-faint">⏎</span>
          </>
        )}
      </button>
    </aside>
  );
}
