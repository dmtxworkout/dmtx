'use client';

// The welcome screen as the app draws it (apps/mobile/src/app/(auth)/intro.tsx),
// on a phone (phone-frame.tsx). What it is drawn with (sizes, gaps, the
// button's look, the background's place and layer) comes from @dmtx/schemas,
// so both draw the same. The builder wraps each block to select it and drag it.
import type { ReactNode } from 'react';
import { WELCOME_RATIO, boldOf, brandPalette, cornersStyle, isDark, welcomeButton, welcomeColorAt, welcomeLayerCss, welcomeList, welcomeMark, welcomeRepeat, welcomeScene, welcomeText, welcomeTone, welcomeType, type AnyIcon, type Brand, type BrandFont, type BrandPalette, type Mode, type Welcome, type WelcomeAlign, type WelcomeBlock, type WelcomeImageBlock, type WelcomeListBlock, type WelcomeParagraph, type WelcomeScene, type WelcomeTextList } from '@dmtx/schemas';
import { cn } from '@/lib/utils';
import { fontCss } from '@/components/brand/fonts';
import { BrandLogo, useMediaUrl } from '@/components/brand/logo';
import { FramedImage } from '@/components/cover-crop';
import { PHONE_INSET, PhoneFrame, px } from '@/components/phone-frame';

/** What the blocks are drawn with. */
export interface WelcomeLook {
  brand: Brand;
  fonts: BrandFont[];
  /** The colors of what is behind: a picture's, the background's, or the phone's mode. */
  palette: BrandPalette;
  /** Over a picture. */
  over: boolean;
}
export interface WelcomeScreen extends WelcomeLook {
  /** The phone's, the one looked at. */
  mode: Mode;
  /** As that mode shows it. */
  scene: WelcomeScene;
  /** What is behind the logo: with a gradient, not always as dark as what is behind the blocks. */
  top: Mode;
}
export function welcomeLook(w: Welcome, brand: Brand, fonts: BrandFont[], mode: Mode): WelcomeScreen {
  const scene = welcomeScene(w, mode);
  const over = !!scene.background.imageAssetId;
  return { mode, scene, brand, fonts, palette: brandPalette(brand, welcomeTone(scene, over) ?? mode), over, top: welcomeTone(scene, over, 'logo') ?? mode };
}
/** The color behind the text, for the editor's box. */
export const welcomeBehind = (look: WelcomeScreen) => (look.over ? (isDark(look.palette.bg) ? '#26262b' : '#f1f1f3') : (welcomeColorAt(look.scene, 'blocks') ?? look.palette.surface));

const REPEAT = { none: 'no-repeat', both: 'repeat', x: 'repeat-x', y: 'repeat-y' } as const;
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

/** Points within a text: a dot or its number. */
function TextList({ list, gap, look }: { list: WelcomeTextList; gap: number; look: WelcomeLook }) {
  return (
    // Its marks stay in a column: it is the whole of it that goes to the middle.
    <div className={cn('flex max-w-full flex-col', SELF[list.align ?? 'left'])} style={{ gap: px(gap) }}>
      {list.items.map((p, i) => {
        const t = welcomeType(look.brand, p);
        return (
          <div key={i} className="flex items-start" style={{ gap: px(8) }}>
            <span className="shrink-0 text-right" style={{ ...fontCss(t.family, t.weight, look.fonts), fontSize: px(t.size), lineHeight: `${px(t.lineHeight)}px`, color: p.runs[0]?.color, minWidth: px(list.marker === 'number' ? t.size * 1.2 : t.size * 0.6) }}>
              {list.marker === 'number' ? `${i + 1}.` : '•'}
            </span>
            <Paragraph p={p} look={look} />
          </div>
        );
      })}
    </div>
  );
}

export const MarkIcon = ({ icon, size }: { icon: AnyIcon; size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={icon.fill ? 'currentColor' : 'none'} stroke={icon.fill ? 'none' : 'currentColor'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d={icon.d} />
  </svg>
);

function List({ b, look }: { b: WelcomeListBlock; look: WelcomeLook }) {
  const s = welcomeList(look.brand, look.palette, b, look.over);
  const t = s.type;
  return (
    <div className="flex flex-col">
      <div className={cn('flex max-w-full flex-col', SELF[b.align])} style={{ gap: px(b.gap) }}>
        {b.items.map((item, i) => {
          const mark = welcomeMark(b, i);
          return (
            <div key={item.id} className="flex items-start" style={{ gap: px(s.indent) }}>
              <span className="flex shrink-0 items-center justify-center" style={{ height: px(s.row), minWidth: px(s.icon.box), color: s.icon.color }}>
                <span className="flex items-center justify-center" style={{ ...cornersStyle(s.icon.radius, px), minWidth: px(s.icon.box), height: px(s.icon.box), background: s.icon.bg ?? undefined }}>
                  {'number' in mark ? <span style={{ ...fontCss(t.family, 700, look.fonts), fontSize: px(s.numberSize), lineHeight: 1 }}>{mark.number}</span> : <MarkIcon icon={mark} size={px(s.icon.size)} />}
                </span>
              </span>
              <div className="flex min-w-0 flex-col justify-center" style={{ minHeight: px(s.row) }}>
                <span className={cn('whitespace-pre-wrap break-words', !item.text.trim() && 'opacity-45')} style={{ ...fontCss(t.family, t.weight, look.fonts), fontSize: px(t.size), lineHeight: `${px(t.lineHeight)}px`, color: s.color }}>
                  {item.text.trim() ? item.text : 'Escribe aquí…'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Picture({ b }: { b: WelcomeImageBlock }) {
  const asset = useMediaUrl(b.assetId);
  const ratio = WELCOME_RATIO[b.ratio];
  const box = { width: `${b.width}%`, ...cornersStyle(b.radius, px), aspectRatio: ratio ?? undefined };
  return (
    <div className="flex flex-col">
      {asset?.viewUrl ? (
        // Not draggable: the block is what is dragged.
        b.crop ? (
          <div className={cn('pointer-events-none relative overflow-hidden', SELF[b.align])} style={box}>
            <FramedImage src={asset.viewUrl} crop={b.crop} />
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset.viewUrl} alt="" draggable={false} className={cn('block object-cover', SELF[b.align])} style={box} />
        )
      ) : (
        <span className={cn('flex items-center justify-center border border-dashed border-current text-center text-[12px] opacity-45', SELF[b.align], b.assetId && 'animate-pulse')} style={{ ...box, aspectRatio: ratio ?? 16 / 9 }}>
          {!b.assetId ? 'Elige una imagen' : asset ? 'Procesando…' : ''}
        </span>
      )}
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
          style={{ ...fontCss(s.family, s.weight, look.fonts), height: px(s.height), fontSize: px(s.size), ...cornersStyle(s.radius, px), background: s.bg, color: s.color, border: s.borderWidth ? `${px(s.borderWidth)}px solid ${s.border}` : undefined, lineHeight: `${px(s.line)}px`, padding: [s.inside.top, s.inside.right, s.inside.bottom, s.inside.left].map((n) => `${px(Math.max(0, n - s.borderWidth))}px`).join(' ') }}
        >
          <span className="truncate">{b.label.trim() || 'Texto del botón'}</span>
        </div>
      </div>
    );
  }
  if (b.type === 'list') return <List b={b} look={look} />;
  if (b.type === 'image') return <Picture b={b} />;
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
      {b.doc.map((n, i) => (n.kind === 'list' ? <TextList key={i} list={n} gap={b.gap} look={look} /> : <Paragraph key={i} p={n} look={look} />))}
    </div>
  );
}

export function WelcomePhone({ look, phoneRef, children }: { look: WelcomeScreen; phoneRef?: (el: HTMLElement | null) => void; /** The blocks, drawn by the builder. */ children: ReactNode }) {
  const w = look.scene;
  const b = w.background;
  const src = useMediaUrl(b.imageAssetId)?.viewUrl;
  return (
    <PhoneFrame
      screenRef={phoneRef}
      background={b.color && b.gradient ? `linear-gradient(${b.gradient.angle}deg, ${b.color}, ${b.gradient.to})` : (b.color ?? (look.over ? '#000000' : look.palette.surface))}
      status={look.top === 'dark' ? '#ffffff' : '#000000'}
      home={isDark(look.palette.bg) ? '#ffffff' : '#000000'}
    >
      {src && <div className="absolute inset-0" style={{ backgroundRepeat: REPEAT[welcomeRepeat(b)], backgroundImage: `url('${src}')`, backgroundSize: b.size === 'custom' ? `${b.pct}% auto` : b.size, backgroundPosition: `${b.x}% ${b.y}%` }} />}
      {look.over && <div className="absolute inset-0" style={{ background: welcomeLayerCss(w) }} />}
      <div className="absolute inset-x-0 flex flex-col overflow-y-auto [scrollbar-width:none]" style={{ top: px(PHONE_INSET.top), bottom: px(PHONE_INSET.bottom), padding: `${px(16)}px ${px(24)}px ${px(24)}px`, color: look.palette.ink }}>
        {w.logo !== 'none' && (
          <div className={cn('flex shrink-0', { left: 'justify-start', center: 'justify-center', right: 'justify-end' }[w.logo])} style={{ paddingBottom: px(32) }}>
            <BrandLogo brand={look.brand} height={px(w.logoHeight)} color={brandPalette(look.brand, look.top).ink} dark={look.top === 'dark'} />
          </div>
        )}
        <div className={cn('flex grow flex-col', { top: 'justify-start', center: 'justify-center', bottom: 'justify-end' }[w.position])}>{children}</div>
      </div>
    </PhoneFrame>
  );
}
