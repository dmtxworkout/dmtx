import type { ReactNode } from 'react';

/**
 * A message whose names come between «» (as the API writes them): each name is
 * shown in bold, without the marks.
 */
export function Emph({ text }: { text: ReactNode }) {
  if (typeof text !== 'string' || !text.includes('«')) return <>{text}</>;
  return (
    <>
      {text.split(/«([^»]*)»/g).map((part, i) => (i % 2 ? <strong key={i} className="font-semibold">{part}</strong> : part))}
    </>
  );
}
