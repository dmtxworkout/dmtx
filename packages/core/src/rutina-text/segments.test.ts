import { describe, expect, it } from 'vitest';
import { parseRutina, toWorkoutInput } from './parse';
import { joinSegments, splitSegments } from './sections';
import { serializeRutina } from './serialize';

const catalog = [
  { id: 'a', name: 'Peso muerto', aliases: [] },
  { id: 'b', name: 'Flexiones', aliases: [] },
  { id: 'c', name: 'Remo', aliases: [] },
];

const day = `Calentamiento
  10 Flexiones

== Fuerza ==
Peso muerto 3x5 @60 kg

== Metcon ==
AMRAP 4 min
  5 Flexiones
EMOM 4 min
  8 Remo

==
Circuito 3 rondas
  12 Remo

Estiramiento
  Flexiones 30s
`;

describe('segments', () => {
  it('stamps each top-level main block with its segment, headers first', () => {
    const p = parseRutina(day, { catalog });
    expect(p.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(p.segments.map((s) => [s.index, s.label, s.variant])).toEqual([
      [0, 'Fuerza', null],
      [1, 'Metcon', null],
      [2, null, null],
    ]);
    const main = p.blocks.filter((b) => b.section === 'main');
    expect(main.map((b) => b.segment?.index)).toEqual([0, 1, 1, 2]);
    expect(main.map((b) => b.segment?.label)).toEqual(['Fuerza', 'Metcon', 'Metcon', null]);
    // Other sections carry no segment; nested blocks inherit their top block's in the API input.
    expect(p.blocks.filter((b) => b.section !== 'main').every((b) => !b.segment)).toBe(true);
    const input = toWorkoutInput(p);
    const amrap = input.blocks.find((b) => b.kind === 'part' && b.format === 'amrap')!;
    expect(amrap.segmentIndex).toBe(1);
    expect(amrap.segmentVariant).toBeNull();
    expect(amrap.blocks[0]?.segmentIndex).toBe(1);
    expect(amrap.blocks[0]?.segmentLabel).toBe('Metcon');
    expect(p.lines.filter((l) => l.kind === 'segment')).toHaveLength(3);
  });

  it('counts content before the first header as an unnamed first segment', () => {
    const p = parseRutina(`Peso muerto 3x5\n\n== Metcon ==\n10 Remo\n`, { catalog });
    expect(p.segments.map((s) => [s.index, s.label])).toEqual([
      [0, null],
      [1, 'Metcon'],
    ]);
    expect(p.blocks.map((b) => b.segment?.index)).toEqual([0, 1]);
  });

  it('is one implicit segment without headers', () => {
    const p = parseRutina(`Peso muerto 3x5\n10 Remo\n`, { catalog });
    expect(p.segments).toEqual([]);
    expect(p.blocks.every((b) => b.segment?.index === 0 && b.segment.label === null && b.segment.variant === null)).toBe(true);
    expect(toWorkoutInput(p).blocks.every((b) => b.segmentIndex === 0 && b.segmentLabel === null && b.segmentVariant === null)).toBe(true);
  });

  it('reads versions of a block: same name after « · » or «@», or the block before when unnamed', () => {
    const text = `== Fuerza ==\nPeso muerto 3x5\n\n== Metcon ==\n10 Remo\n\n== Metcon · Escalada ==\n5 Remo\n\n== metcon @ RX ==\n15 Remo\n\n== Accesorio ==\n12 Flexiones\n\n== · Casa ==\n20 Flexiones\n`;
    const p = parseRutina(text, { catalog });
    expect(p.segments.map((s) => [s.index, s.label, s.variant])).toEqual([
      [0, 'Fuerza', null],
      [1, 'Metcon', null],
      [1, 'Metcon', 'Escalada'],
      [1, 'Metcon', 'RX'],
      [2, 'Accesorio', null],
      [2, 'Accesorio', 'Casa'],
    ]);
    const main = p.blocks.filter((b) => b.section === 'main');
    expect(main.map((b) => `${b.segment?.index}:${b.segment?.variant ?? ''}`)).toEqual(['0:', '1:', '1:Escalada', '1:RX', '2:', '2:Casa']);
    // A version with no block of its name yet opens the block itself.
    const only = parseRutina(`== Metcon · Escalada ==\n5 Remo\n`, { catalog });
    expect(only.segments.map((s) => [s.index, s.label, s.variant])).toEqual([[0, 'Metcon', 'Escalada']]);
  });

  it('splits the main text into segment texts and joins them back', () => {
    const main = `== Fuerza ==\nPeso muerto 3x5 @60 kg\n\n== Metcon ==\nAMRAP 4 min\n  5 Flexiones\n\n== Metcon · Escalada ==\n5 Remo\n`;
    const segs = splitSegments(main);
    expect(segs).toEqual([
      { label: 'Fuerza', variant: '', text: 'Peso muerto 3x5 @60 kg\n' },
      { label: 'Metcon', variant: '', text: 'AMRAP 4 min\n  5 Flexiones\n' },
      { label: 'Metcon', variant: 'Escalada', text: '5 Remo\n' },
    ]);
    expect(joinSegments(segs)).toBe(main);
    // One unnamed segment needs no header; an unnamed one among several gets a bare «==».
    expect(joinSegments([{ label: '', variant: '', text: '10 Remo\n' }])).toBe('10 Remo\n');
    expect(splitSegments('10 Remo\n')).toEqual([{ label: '', variant: '', text: '10 Remo\n' }]);
    expect(
      joinSegments([
        { label: '', variant: '', text: '10 Remo\n' },
        { label: 'B', variant: '', text: '5 Remo\n' },
      ]),
    ).toBe('==\n10 Remo\n\n== B ==\n5 Remo\n');
    expect(joinSegments([{ label: '', variant: 'Casa', text: '10 Remo\n' }])).toBe('== · Casa ==\n10 Remo\n');
    expect(splitSegments('')).toEqual([{ label: '', variant: '', text: '' }]);
    // A block just added (a header with nothing under it yet) stays a segment.
    expect(splitSegments('== A ==\n10 Remo\n\n==\n')).toEqual([
      { label: 'A', variant: '', text: '10 Remo\n' },
      { label: '', variant: '', text: '' },
    ]);
  });

  it('serializes the headers back and round-trips, versions included', () => {
    const text0 = day.replace('Estiramiento', '== Metcon · Escalada ==\n5 Remo\n\nEstiramiento');
    const p = parseRutina(text0, { catalog });
    const text = serializeRutina({ blocks: toWorkoutInput(p).blocks }, catalog);
    expect(text).toContain('== Fuerza ==');
    expect(text).toContain('== Metcon · Escalada ==');
    const again = parseRutina(text, { catalog });
    expect(again.segments.map((s) => [s.index, s.label, s.variant])).toEqual(p.segments.map((s) => [s.index, s.label, s.variant]));
    expect(toWorkoutInput(again).blocks.map((b) => [b.section, b.segmentIndex, b.segmentVariant])).toEqual(
      toWorkoutInput(p).blocks.map((b) => [b.section, b.segmentIndex, b.segmentVariant]),
    );
  });
});
