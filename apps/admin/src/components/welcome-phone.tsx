'use client';

// The welcome screen as the app draws it (apps/mobile/src/app/(auth)/intro.tsx),
// on a phone 390 wide shrunk to `K`. What it is drawn with (sizes, gaps, the
// button's look, the background's place and layer) comes from @dmtx/schemas,
// so both draw the same. The builder wraps each block to select it and drag it.
import type { CSSProperties, ReactNode } from 'react';
import { boldOf, brandPalette, isDark, welcomeButton, welcomeLayerCss, welcomeText, welcomeTone, welcomeType, withAlpha, type Brand, type BrandFont, type BrandPalette, type Mode, type Welcome, type WelcomeAlign, type WelcomeBlock, type WelcomeList, type WelcomeParagraph } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { fontCss } from '@/components/brand/fonts';
import { BrandLogo, useMediaUrl } from '@/components/brand/logo';

/** Real sizes rather than a CSS scale: what is dragged is measured as it is seen. */
const K = 0.8;
export const px = (n: number) => Math.round(n * K * 100) / 100;

/** What the blocks are drawn with. */
export interface WelcomeLook {
  brand: Brand;
  fonts: BrandFont[];
  /** The colors of what is behind: a picture's, the background's, or the phone's mode. */
  palette: BrandPalette;
  /** Over a picture. */
  over: boolean;
}
export function welcomeLook(w: Welcome, brand: Brand, fonts: BrandFont[], mode: Mode): WelcomeLook & { mode: Mode } {
  const tone = welcomeTone(w, !!w.imageAssetId) ?? mode;
  return { brand, fonts, palette: brandPalette(brand, tone), over: !!w.imageAssetId, mode: tone };
}
/** The color behind the text, for the editor's box. */
export const welcomeBehind = (w: Welcome, look: WelcomeLook) => (look.over ? (isDark(look.palette.bg) ? '#26262b' : '#f1f1f3') : (w.background.color ?? look.palette.surface));

const SELF: Record<WelcomeAlign, string> = { left: 'self-start', center: 'self-center', right: 'self-end' };

function Paragraph({ p, look, align }: { p: WelcomeParagraph; look: WelcomeLook; align?: WelcomeAlign }) {
  const t = welcomeType(look.brand, p);
  return (
    <div className="min-w-0 whitespace-pre-wrap break-words" style={{ ...fontCss(t.family, t.weight, look.fonts), fontSize: px(t.size), lineHeight: `${px(t.lineHeight)}px`, letterSpacing: px(t.track), textAlign: align ?? p.align ?? 'left', minHeight: px(t.lineHeight) }}>
      {p.runs.map((r, i) => (
        <span
          key={i}
          style={{
            ...((r.bold || r.italic) && fontCss(t.family, r.bold ? boldOf(t.weight) : t.weight, look.fonts, r.italic)),
            color: r.color,
            backgroundColor: r.highlight,
            textDecoration: [(r.underline || r.link) && 'underline', r.strike && 'line-through'].filter(Boolean).join(' ') || undefined,
          }}
        >
          {r.text}
        </span>
      ))}
    </div>
  );
}

function List({ list, gap, look }: { list: WelcomeList; gap: number; look: WelcomeLook }) {
  const { palette: c } = look;
  return (
    // Its marks stay in a column: it is the whole of it that goes to the middle.
    <div className={cn('flex max-w-full flex-col', SELF[list.align ?? 'left'])} style={{ gap: px(gap) }}>
      {list.items.map((p, i) => {
        const t = welcomeType(look.brand, p);
        const color = p.runs[0]?.color;
        const box: CSSProperties = { minHeight: px(t.lineHeight), fontSize: px(t.size), lineHeight: `${px(t.lineHeight)}px` };
        return (
          <div key={i} className="flex items-start" style={{ gap: px(list.marker === 'check' ? 12 : 8) }}>
            {list.marker === 'check' ? (
              <span className="flex shrink-0 items-center" style={{ height: px(Math.max(24, t.lineHeight)) }}>
                <span className="flex items-center justify-center rounded-full" style={{ width: px(24), height: px(24), background: look.over ? withAlpha(c.ink, 0.2) : c.surface2, color: color ?? (look.over ? c.ink : c.accent) }}>
                  <svg width={px(14)} height={px(14)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
              </span>
            ) : (
              <span className="shrink-0 text-right" style={{ ...box, ...fontCss(t.family, t.weight, look.fonts), color, minWidth: px(list.marker === 'number' ? t.size * 1.2 : t.size * 0.6) }}>
                {list.marker === 'number' ? `${i + 1}.` : '•'}
              </span>
            )}
            <div className="flex min-w-0 flex-col justify-center" style={{ minHeight: list.marker === 'check' ? px(24) : undefined }}>
              <Paragraph p={p} look={look} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BlockView({ b, look }: { b: WelcomeBlock; look: WelcomeLook }) {
  if (b.type === 'button') {
    const s = welcomeButton(look.brand, look.palette, b, look.over);
    const wide = b.full && b.look !== 'link';
    return (
      <div className="flex flex-col">
        <div
          className={cn('flex max-w-full items-center justify-center', !wide && SELF[b.align], b.look === 'link' && 'underline underline-offset-2')}
          style={{ ...fontCss(s.family, s.weight, look.fonts), height: px(s.height), fontSize: px(s.size), borderRadius: px(s.radius), background: s.bg, color: s.color, border: s.borderWidth ? `${px(s.borderWidth)}px solid ${s.border}` : undefined, padding: b.look === 'link' ? 0 : `0 ${px(wide ? 20 : b.padX)}px` }}
        >
          <span className="truncate">{b.label.trim() || 'Texto del botón'}</span>
        </div>
      </div>
    );
  }
  if (!welcomeText(b.doc).trim()) {
    const p = b.doc.flatMap((n) => (n.kind === 'list' ? n.items : [n]))[0] ?? { kind: 'p' as const, runs: [] };
    return (
      <div className="opacity-45">
        <Paragraph p={{ ...p, runs: [{ text: 'Escribe aquí…' }] }} look={look} />
      </div>
    );
  }
  return (
    <div className="flex flex-col" style={{ gap: px(b.gap) }}>
      {b.doc.map((n, i) => (n.kind === 'list' ? <List key={i} list={n} gap={b.gap} look={look} /> : <Paragraph key={i} p={n} look={look} />))}
    </div>
  );
}

export function WelcomePhone({ w, look, phoneRef, children }: { w: Welcome; look: WelcomeLook & { mode: Mode }; phoneRef?: (el: HTMLElement | null) => void; /** The blocks, drawn by the builder. */ children: ReactNode }) {
  const src = useMediaUrl(w.imageAssetId)?.viewUrl;
  const b = w.background;
  return (
    <div className="shrink-0 rounded-[48px] bg-ink p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.45)]">
      <div ref={phoneRef} className="relative overflow-hidden rounded-[38px]" style={{ width: px(390), height: px(844), background: b.color ?? (look.over ? '#000000' : look.palette.surface), color: look.palette.ink }}>
        {src && <div className="absolute inset-0 bg-no-repeat" style={{ backgroundImage: `url('${src}')`, backgroundSize: b.size === 'custom' ? `${b.pct}% auto` : b.size, backgroundPosition: `${b.x}% ${b.y}%` }} />}
        {look.over && <div className="absolute inset-0" style={{ background: welcomeLayerCss(w) }} />}
        <div className="absolute inset-0 flex flex-col overflow-y-auto" style={{ padding: `${px(75)}px ${px(24)}px ${px(58)}px` }}>
          {w.logo !== 'none' && (
            <div className={cn('flex shrink-0', { left: 'justify-start', center: 'justify-center', right: 'justify-end' }[w.logo])} style={{ paddingBottom: px(32) }}>
              <BrandLogo brand={look.brand} which="logo" height={px(w.logoHeight)} color={look.palette.ink} dark={look.mode === 'dark'} />
            </div>
          )}
          <div className={cn('flex grow flex-col', { top: 'justify-start', center: 'justify-center', bottom: 'justify-end' }[w.position])}>{children}</div>
        </div>
      </div>
    </div>
  );
}
