// An iPhone 390 wide, shrunk to `K`, with what the system draws over any app:
// the hour, the signal, the wifi and the battery above, and the bar to go home below.
import type { ReactNode, Ref } from 'react';

/** Real sizes rather than a CSS scale: what is dragged is measured as it is seen. */
const K = 0.8;
export const px = (n: number) => Math.round(n * K * 100) / 100;
/** The room the system keeps for itself. */
export const PHONE_INSET = { top: 59, bottom: 34 };

export function PhoneFrame({ background, status, home, screenRef, children }: { background: string; /** The color of the status bar: what reads on what is behind it. */ status: string; /** And of the bar below. */ home: string; screenRef?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div className="shrink-0 rounded-[52px] bg-ink p-2.5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.45)]">
      <div ref={screenRef} className="relative overflow-hidden rounded-[42px]" style={{ width: px(390), height: px(844), background }}>
        {children}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-40" style={{ height: px(PHONE_INSET.top), color: status }}>
          <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-black" style={{ top: px(11), width: px(125), height: px(37) }} />
          <span className="absolute flex items-center justify-center tabular-nums" style={{ left: 0, top: px(11), height: px(37), width: px(132), paddingLeft: px(14), fontFamily: "-apple-system, 'SF Pro Text', system-ui, sans-serif", fontWeight: 600, fontSize: px(17) }}>
            9:41
          </span>
          <span className="absolute flex items-center justify-center" style={{ right: 0, top: px(11), height: px(37), width: px(132), paddingRight: px(10), gap: px(6) }}>
            <svg width={px(19)} height={px(12)} viewBox="0 0 19 12" fill="currentColor">
              <rect x="0" y="8" width="3.2" height="4" rx="0.9" />
              <rect x="5.2" y="5.5" width="3.2" height="6.5" rx="0.9" />
              <rect x="10.4" y="3" width="3.2" height="9" rx="0.9" />
              <rect x="15.6" y="0" width="3.2" height="12" rx="0.9" />
            </svg>
            <svg width={px(17)} height={px(12)} viewBox="0 0 17 12" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 4.2a10.8 10.8 0 0 1 15 0M3.7 7.1a6.9 6.9 0 0 1 9.6 0" />
              <path d="M8.5 11.8 6 9.3a3.6 3.6 0 0 1 5 0z" fill="currentColor" stroke="none" />
            </svg>
            <svg width={px(27)} height={px(13)} viewBox="0 0 27 13" fill="none">
              <rect x="0.5" y="0.5" width="23" height="12" rx="3.8" stroke="currentColor" opacity="0.4" />
              <path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill="currentColor" opacity="0.45" />
              <rect x="2" y="2" width="20" height="9" rx="2.5" fill="currentColor" />
            </svg>
          </span>
        </div>
        <span aria-hidden className="pointer-events-none absolute left-1/2 z-40 -translate-x-1/2 rounded-full" style={{ bottom: px(8), width: px(139), height: px(5), background: home }} />
      </div>
    </div>
  );
}
