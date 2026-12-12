import { describe, expect, it } from 'vitest';
import { Catalog } from './catalog';
import { parseRutina } from './parse';
import { joinSections, splitSections } from './sections';

describe('section texts', () => {
  const parts = {
    main: '# suave\nFor time cap 20 min\n  3 rondas:\n    10 dominadas\n\n40 burpees\n',
    goal: '60 burpees\n',
  };
  it('joins into one document with an indented «Objetivo» and splits back to the same texts', () => {
    const doc = joinSections(parts);
    expect(doc).toBe(`# suave
For time cap 20 min
  3 rondas:
    10 dominadas

40 burpees

Objetivo
  60 burpees
`);
    expect(splitSections(doc)).toEqual(parts);
    const p = parseRutina(doc, { catalog: new Catalog([]) });
    expect(p.goals.map((g) => g.rawName)).toEqual(['burpees']);
    expect(p.groups).toHaveLength(2);
  });
  it('leaves an empty «Objetivo» out and tolerates a document with no headers', () => {
    expect(joinSections({ main: '10 burpees', goal: '  \n' })).toBe('10 burpees\n');
    expect(splitSections('10 burpees\n')).toEqual({ main: '10 burpees\n', goal: '' });
    expect(joinSections({ main: '', goal: '' })).toBe('');
  });
});
