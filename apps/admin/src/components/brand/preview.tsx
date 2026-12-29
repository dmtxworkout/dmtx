'use client';

// How the app looks with the brand: a page with a bit of everything it changes.
import type { ReactNode } from 'react';
import { brandButton, brandPalette, cornersStyle, isDark, type Brand, type BrandFont, type ButtonKind, type Mode } from '@dmtx/schemas';
import { fontCss } from '@/components/brand/fonts';
import { BrandLogo } from '@/components/brand/logo';
import { PhoneFrame, px } from '@/components/phone-frame';

export function BrandPreview({ brand, fonts, mode }: { brand: Brand; fonts: BrandFont[]; mode: Mode }) {
  const c = brandPalette(brand, mode);
  const { heading, body, detail } = brand.fonts;
  const text = (size: number, weight: number, color: string, children: ReactNode) => <p style={{ ...fontCss(body.family, weight, fonts), fontSize: px(size), lineHeight: 1.45, color }}>{children}</p>;
  const label = (children: ReactNode, color = c.ink3) => <p style={{ ...fontCss(detail.family, 500, fonts), fontSize: px(11), letterSpacing: '0.06em', textTransform: 'uppercase', color }}>{children}</p>;
  const button = (kind: ButtonKind, children: ReactNode) => {
    const s = brandButton(brand, c, kind);
    return (
      <div className="flex items-center justify-center" style={{ ...fontCss(s.family, s.weight, fonts), height: px(s.height), fontSize: px(s.size), ...cornersStyle(s.radius, px), background: s.bg, color: s.color, border: s.borderWidth ? `${px(s.borderWidth)}px solid ${s.border}` : undefined }}>
        {children}
      </div>
    );
  };
  return (
    <PhoneFrame background={c.bg} status={isDark(c.bg) ? '#ffffff' : '#000000'} home={isDark(c.bg) ? '#ffffff' : '#000000'}>
      <div className="flex h-full flex-col" style={{ padding: `${px(75)}px ${px(20)}px ${px(40)}px`, gap: px(20) }}>
        <div className="flex items-center">
          <BrandLogo brand={brand} height={px(34)} color={c.ink} dark={mode === 'dark'} />
        </div>
        <div className="flex flex-col" style={{ gap: px(6) }}>
          {label('Tu programa', c.accent)}
          <h3 style={{ ...fontCss(heading.family, heading.weight, fonts), fontSize: px(30), lineHeight: 1.08, color: c.ink }}>Fuerza en 8 semanas</h3>
          {text(14, 400, c.ink2, 'Entrena cuatro días a la semana y sigue tu avance en cada sesión.')}
        </div>
        <div className="overflow-hidden" style={{ background: c.surface, border: `1px solid ${c.line}`, borderRadius: px(16) }}>
          <div className="flex items-center justify-between" style={{ height: px(120), background: c.surface2, padding: px(14), alignItems: 'flex-end' }}>
            <span style={{ ...fontCss(detail.family, 600, fonts), background: c.accent, color: c.onAccent, fontSize: px(10), borderRadius: px(6), padding: `${px(3)}px ${px(8)}px` }}>45 MIN</span>
          </div>
          <div className="flex flex-col" style={{ padding: px(14), gap: px(4) }}>
            {text(16, 700, c.ink, 'Piernas A')}
            {text(13, 400, c.ink3, '6 ejercicios · Gym')}
            <div className="overflow-hidden rounded-full" style={{ height: px(4), background: c.surface3, marginTop: px(8) }}>
              <div className="h-full w-[45%]" style={{ background: c.accent }} />
            </div>
          </div>
        </div>
        <div className="mt-auto flex flex-col" style={{ gap: px(12) }}>
          {button('primary', 'Comenzar')}
          {button('secondary', 'Ver el programa')}
        </div>
      </div>
    </PhoneFrame>
  );
}
