'use client';

import { useId, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { GORILLA_GAIT, GORILLA_PATHS, GORILLA_PIECES, GORILLA_VIEWBOX, type GorillaPiece } from '@dmtx/core';
import { cn } from '@/lib/utils';

const { x, y, width, height } = GORILLA_VIEWBOX;
const LIMBS = GORILLA_GAIT.limbs;

const limbStyle = (piece: keyof typeof LIMBS) => {
  const limb = LIMBS[piece];
  return {
    transformOrigin: `${limb.origin[0]}px ${limb.origin[1]}px`,
    '--swing': `${limb.swing}deg`,
    '--lift': limb.lift,
    animationDelay: `calc(var(--gorilla-offset, 0ms) - ${limb.phase * GORILLA_GAIT.period}ms)`,
  } as CSSProperties;
};

/**
 * The logo's gorilla walking in place: the loading mark. Its pieces keep the logo's
 * gaps when they overlap by an outline in `--gorilla-bg` (default: the page's paper
 * color); set that on another background, as `onSurface` does.
 */
export function GorillaWalk({ className }: { className?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  // In step with the clock: when one loader hands over to another (the session's,
  // then the page's) the walk carries on instead of starting over.
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    ref.current?.style.setProperty('--gorilla-offset', `${-(Date.now() % GORILLA_GAIT.period)}ms`);
  }, []);

  const piece = (name: GorillaPiece) => {
    const d = GORILLA_PATHS[name];
    if (name === 'head') {
      return (
        <g key={name} className="gorilla-head" style={{ transformOrigin: `${GORILLA_GAIT.head.origin.join('px ')}px` }}>
          <path d={d} />
        </g>
      );
    }
    const joint = 'joint' in LIMBS[name] ? LIMBS[name].joint : undefined;
    // The near arm and leg bend at their joint: the part above it stays still.
    return joint === undefined ? (
      <g key={name} className="gorilla-limb" style={limbStyle(name)}>
        <path d={d} />
      </g>
    ) : (
      <g key={name}>
        <path d={d} clipPath={`url(#${uid}${name}-top)`} />
        <g className="gorilla-limb" style={limbStyle(name)}>
          <path d={d} clipPath={`url(#${uid}${name}-bottom)`} />
        </g>
      </g>
    );
  };

  return (
    <svg
      ref={ref}
      viewBox={`${x} ${y} ${width} ${height}`}
      className={cn('gorilla-walk', className)}
      style={{ '--gorilla-period': `${GORILLA_GAIT.period}ms`, '--gorilla-bob': `${-GORILLA_GAIT.bob}px` } as CSSProperties}
      aria-hidden
    >
      <defs>
        {(['hip', 'chest'] as const).map((name) => (
          <g key={name}>
            {/* The two halves overlap a little so no seam shows. */}
            <clipPath id={`${uid}${name}-top`}>
              <rect x={x} y={y} width={width} height={LIMBS[name].joint + 2 - y} />
            </clipPath>
            <clipPath id={`${uid}${name}-bottom`}>
              <rect x={x} y={LIMBS[name].joint} width={width} height={height} />
            </clipPath>
          </g>
        ))}
      </defs>
      <g className="gorilla-body">{GORILLA_PIECES.map(piece)}</g>
    </svg>
  );
}

/** A section or page still loading: the walking gorilla, centered. */
export function Loader({ className, onSurface = false }: { className?: string; onSurface?: boolean }) {
  return (
    <div
      role="status"
      aria-label="Cargando"
      className={cn('flex items-center justify-center p-10', onSurface && '[--gorilla-bg:var(--color-surface)]', className)}
    >
      <GorillaWalk className="w-14 text-ink-3" />
    </div>
  );
}
