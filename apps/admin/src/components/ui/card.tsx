import { type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('overflow-hidden rounded-xl border border-line bg-surface shadow-card', className)} {...props} />;
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center justify-between border-b border-line-3 bg-surface-2 px-4 py-3.5', className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-[15px] font-bold text-ink', className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-4 py-4', className)} {...props} />;
}

/**
 * A titled card the way the rutina page draws them (Shopify): the heading above, outside the card,
 * a little bigger, with its hint under it; the card holds only the content.
 */
export function CardSection({
  title,
  hint,
  actions,
  children,
  className,
}: {
  title?: ReactNode;
  hint?: ReactNode;
  /** Buttons at the heading's right. */
  actions?: ReactNode;
  children: ReactNode;
  /** Classes for the card itself (it is a column with gap-4 and p-5). */
  className?: string;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      {(title || actions) && (
        <div className="flex items-end justify-between gap-3 px-0.5">
          <div className="min-w-0">
            {title && <h3 className="flex items-center gap-1.5 text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>}
            {hint && <p className="mt-0.5 text-[12.5px] leading-[18px] text-ink-3">{hint}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={cn('flex flex-col gap-4 rounded-xl border border-line-2 bg-surface p-5 shadow-card', className)}>{children}</div>
    </section>
  );
}
