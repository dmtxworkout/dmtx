'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { NavGroups, type NavGroup } from '@/components/sidebar';
import { es } from '@/i18n/es';

const GROUPS: NavGroup[] = [
  {
    items: [
      { href: '/configuracion/marca', label: es.nav.brand },
      { href: '/configuracion/bienvenida', label: es.nav.welcome },
      { href: '/configuracion/planes', label: es.nav.plan },
    ],
  },
  {
    label: es.nav.sections.catalogo,
    items: [
      { href: '/configuracion/musculos', label: es.nav.muscles },
      { href: '/configuracion/equipos', label: es.nav.equipment },
      { href: '/configuracion/variantes', label: es.nav.variants },
    ],
  },
];

/** «Configuración»: its own menu, beside the portal's (collapsed to icons here), with what is set once for the whole app. */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-[208px] shrink-0 flex-col border-r border-line bg-surface">
        {/* As tall as the page's header beside it. */}
        <div className="flex h-[57px] shrink-0 items-center px-[18px]">
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{es.nav.settings}</h2>
        </div>
        <nav aria-label={es.nav.settings} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-3">
          <NavGroups groups={GROUPS} pathname={pathname} />
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
    </div>
  );
}
