'use client';

import Link from 'next/link';
import { useRef, useState, type SyntheticEvent } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from '@/lib/auth-client';
import { es } from '@/i18n/es';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/logo';
import { Popover } from '@/components/ui/popover';
import { NotificationPanel, useNotifications } from '@/components/notifications';

/** Lucide outlines (24 × 24, stroke): several paths per icon. «Configuración»'s own menu has none: it is beside this one's. */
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
  // clapperboard
  '/biblioteca': ['M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z', 'm6.2 5.3 3.1 3.9', 'm12.4 3.4 3.1 4', 'M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z'],
  // users
  '/usuarios': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  // credit-card
  '/cobros': ['M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M2 10h20'],
  // settings
  '/configuracion': ['M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  // chart-column
  '/reportes': ['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3'],
};

type Item = { href: string; label: string };
export type NavGroup = { label?: string; items: Item[] };

const ITEMS: Item[] = [
  { href: '/', label: es.nav.dashboard },
  { href: '/usuarios', label: es.nav.users },
  { href: '/ejercicios', label: es.nav.exercises },
  { href: '/rutinas', label: es.nav.workouts },
  { href: '/bloques', label: es.nav.savedBlocks },
  { href: '/programas', label: es.nav.programs },
  { href: '/skills', label: es.nav.skills },
  { href: '/biblioteca', label: es.nav.media },
  { href: '/cobros', label: es.nav.payments },
  { href: '/reportes', label: es.nav.reports },
];

const ROW = 'flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[7px] pl-[11px] pr-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

function Icon({ paths, className }: { paths: string[]; className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('shrink-0', className)}>
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

function NavItem({ href, label, pathname, open }: Item & { pathname: string; open: boolean }) {
  const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
  return (
    <Link
      href={href}
      data-tip={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className={cn(ROW, active ? 'bg-[#f3efe8] font-semibold text-ink' : 'font-medium text-ink-3 hover:bg-surface-2 hover:text-ink')}
    >
      {ICON[href] && <Icon paths={ICON[href]} className={active ? 'text-accent' : 'text-ink-3'} />}
      <span className={cn('min-w-0 truncate transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>{label}</span>
    </Link>
  );
}

/** The items of «Configuración»'s menu, by groups. */
export function NavGroups({ groups, pathname }: { groups: NavGroup[]; pathname: string }) {
  return groups.map((group, i) => (
    <div key={i} role="group" aria-label={group.label} className="flex shrink-0 flex-col gap-0.5">
      {group.label && <p className="truncate pb-1 pl-[11px] pt-4 text-[11.5px] font-semibold text-muted">{group.label}</p>}
      {group.items.map((item) => (
        <NavItem key={item.href} {...item} pathname={pathname} open />
      ))}
    </div>
  ));
}

function initials(name?: string | null, email?: string): string {
  const src = (name ?? email ?? '').trim();
  if (!src) return 'DM';
  const parts = src.split(/\s+/);
  const combined =
    parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : src.slice(0, 2);
  return combined.toUpperCase() || 'DM';
}

/** How many notifications are new: at the right end of the logo's row, or on the logo's corner with the menu collapsed. */
function BellCount({ n, className }: { n: number; className?: string }) {
  if (!n) return null;
  return (
    <span aria-hidden="true" className={cn('flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none tabular-nums text-white', className)}>
      {n > 9 ? '9+' : n}
    </span>
  );
}

/** The menu collapses to icons in the editors (a program, rutina, skill or saved block), which get the whole width, and in «Configuración», which has a menu of its own beside it. */
const COLLAPSED_ON = /^\/((programas|rutinas|skills|bloques)\/[^/]+|configuracion(\/|$))/;

export function Sidebar({ user }: { user: { email: string; name?: string | null } }) {
  const pathname = usePathname();
  const router = useRouter();
  const open = !COLLAPSED_ON.test(pathname);
  const account = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const bell = useNotifications();
  // Collapsed, the name of the icon under the pointer (or focused) shows beside it. Outside the menu's box, which clips.
  const [tip, setTip] = useState<{ label: string; top: number } | null>(null);
  const showTip = (e: SyntheticEvent<HTMLElement>) => {
    const el = (e.target as Element).closest<HTMLElement>('[data-tip]');
    if (!el) return setTip(null);
    const r = el.getBoundingClientRect();
    setTip({ label: el.dataset.tip!, top: r.top + r.height / 2 - e.currentTarget.getBoundingClientRect().top });
  };
  const hideTip = () => setTip(null);

  return (
    <aside
      onMouseOver={showTip}
      onMouseLeave={hideTip}
      onFocus={showTip}
      onBlur={hideTip}
      className={cn('relative z-30 shrink-0 transition-[width] duration-200 ease-out', open ? 'w-[244px]' : 'w-[60px]')}
    >
      <div className="flex h-full flex-col overflow-hidden border-r border-line bg-surface">
        {/* The logo opens the notifications, with how many are new on it. */}
        <button
          type="button"
          data-bell
          onClick={bell.toggle}
          aria-haspopup="dialog"
          aria-expanded={bell.open}
          data-tip="Notificaciones"
          aria-label={bell.count ? `Notificaciones, ${bell.count} por ver` : 'Notificaciones'}
          className={cn(
            'mb-2 mt-3 flex shrink-0 items-end gap-2 rounded-[9px] py-2 text-left outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
            open ? 'mx-2.5 px-2' : 'mx-1 px-2',
            bell.open && 'bg-surface-2',
          )}
        >
          <span className="relative shrink-0">
            <Logo className="h-7 shrink-0" />
            {!open && <BellCount n={bell.count} className="absolute -right-2 -top-1.5 ring-2 ring-surface" />}
          </span>
          <div aria-hidden="true" className={cn('flex flex-col gap-[3px] transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the brand's own lettering */}
            <img src="/logo-wordmark.png" alt="" className="h-[15px] w-[61px] skew-x-[12deg] select-none" />
            <span className="select-none whitespace-nowrap text-[8.5px] font-bold uppercase leading-none tracking-[0.245em] text-ink">Workout</span>
          </div>
          {open && <BellCount n={bell.count} className="ml-auto self-center" />}
        </button>

        <nav onScroll={hideTip} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden px-2.5 pb-3 pt-1.5 [scrollbar-width:none]">
          {ITEMS.map((item) => (
            <NavItem key={item.href} {...item} pathname={pathname} open={open} />
          ))}
        </nav>

        <button
          ref={account}
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-haspopup="menu"
          aria-expanded={menu}
          data-tip={user.name ?? user.email}
          aria-label={user.name ?? user.email}
          className={cn(
            'flex items-center gap-2.5 whitespace-nowrap border-t border-line-3 py-3 pl-[15px] pr-3.5 text-left outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
            menu && 'bg-surface-2',
          )}
        >
          <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-ink text-xs font-semibold text-white">
            {initials(user.name, user.email)}
          </span>
          <span className={cn('min-w-0 transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
            <span className="block truncate text-[13px] font-semibold text-ink">{user.name ?? user.email}</span>
            <span className="block text-[11px] text-muted">{es.nav.role}</span>
          </span>
          <Icon paths={['M7 15l5 5 5-5', 'M7 9l5-5 5 5']} className={cn('ml-auto h-4 w-4 text-ink-3 transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')} />
        </button>
      </div>
      <NotificationPanel bell={bell} left={open ? 244 : 60} />
      {menu && (
        <Popover anchor={account} onClose={() => setMenu(false)} width={224} bare>
          <div role="menu" aria-label={user.name ?? user.email} className="flex flex-col p-1">
            <Link
              href="/configuracion"
              role="menuitem"
              onClick={() => setMenu(false)}
              className={cn(ROW, 'font-medium text-ink-2 hover:bg-surface-2')}
            >
              <Icon paths={ICON['/configuracion']!} className="text-ink-3" />
              {es.nav.settings}
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={async () => {
                setMenu(false);
                await signOut();
                router.replace('/login');
              }}
              className={cn(ROW, 'font-medium text-ink-2 hover:bg-surface-2')}
            >
              <Icon paths={['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'M16 17l5-5-5-5', 'M21 12H9']} className="text-ink-3" />
              {es.app.signOut}
            </button>
          </div>
        </Popover>
      )}
      {!open && !menu && !bell.open && tip && (
        <span aria-hidden="true" style={{ top: tip.top }} className="pointer-events-none absolute left-full ml-2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white shadow-lg">
          {tip.label}
        </span>
      )}
    </aside>
  );
}
