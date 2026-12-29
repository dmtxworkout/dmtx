import { describe, expect, it } from 'vitest';
import { recommend, type MemberSignals, type Piece, type PieceKind } from './recommend';

const piece = (key: string, zones: string[], more: Partial<Piece> = {}): Piece => ({ key, kind: key.split(':')[0] as PieceKind, difficulty: null, ageDays: 100, zones, ...more });
const none: MemberSignals = { trained: [], liked: [], halfway: [], opened: [], searchedZones: [], searched: [], following: [], followed: [], popularity: new Map(), inProgress: null, level: null };
const catalog = [
  piece('workout:arms1', ['arms']),
  piece('workout:arms2', ['arms']),
  piece('workout:arms3', ['arms']),
  piece('workout:legs1', ['legs']),
  piece('workout:legs2', ['legs']),
  piece('workout:core1', ['core']),
  piece('program:arms', ['arms']),
  piece('program:legs', ['legs']),
  piece('skill:arms', ['arms']),
  piece('skill:legs', ['legs']),
  piece('skill:core', ['core']),
  piece('skill:back', ['back']),
];
const keys = (xs: { key: string }[]) => xs.map((x) => x.key);

describe('recommend', () => {
  it('starts a new member with what is popular among people like them, and claims to know nothing', () => {
    const r = recommend(catalog, { ...none, popularity: new Map([['program:legs', 5], ['workout:core1', 2]]) }, 'a');
    expect(r.hero).toEqual({ key: 'program:legs', why: 'popular' });
    expect(r.forYou).toEqual([]);
    expect(r.different).toEqual([]);
  });

  it('leans to what they train, and leaves out what they did these days', () => {
    const r = recommend(catalog, { ...none, trained: [{ key: 'workout:arms1', daysAgo: 2 }] }, 'a');
    expect(keys([r.hero!, ...r.forYou]).sort()).toEqual(['program:arms', 'skill:arms', 'workout:arms2', 'workout:arms3']);
    expect(r.forYou.every((x) => x.why === 'trained')).toBe(true);
    expect(r.order.workout.at(-1)).toBe('workout:arms1');
  });

  it('puts what was left half-way first, even when done lately', () => {
    const r = recommend(catalog, { ...none, trained: [{ key: 'workout:legs1', daysAgo: 5 }], halfway: [{ key: 'workout:legs1', daysAgo: 1 }] }, 'a');
    expect(r.hero).toEqual({ key: 'workout:legs1', why: 'halfway' });
  });

  it('does not offer what is in progress, which the home shows apart', () => {
    const r = recommend(catalog, { ...none, halfway: [{ key: 'workout:legs1', daysAgo: 1 }], inProgress: 'workout:legs1' }, 'a');
    expect(keys([r.hero!, ...r.forYou])).not.toContain('workout:legs1');
    expect(r.hero!.key).toContain('legs');
    expect(r.order.workout).toContain('workout:legs1');
  });

  it('counts what was opened more than once, not once', () => {
    const only = (times: number) => recommend([piece('workout:a', []), piece('workout:b', [])], { ...none, opened: [{ key: 'workout:b', times, daysAgo: 1 }] }, 'a').hero;
    expect(only(1)!.why).toBe('other');
    expect(only(3)).toEqual({ key: 'workout:b', why: 'opened' });
  });

  it('tells what they opened from what is like it', () => {
    const r = recommend(catalog, { ...none, opened: [{ key: 'workout:legs1', times: 4, daysAgo: 1 }] }, 'a');
    expect(r.hero).toEqual({ key: 'workout:legs1', why: 'opened' });
    expect(r.forYou.length).toBeGreaterThan(0);
    expect(r.forYou.every((x) => x.why === 'seen')).toBe(true);
  });

  it('learns from searches, by zone and by name', () => {
    const r = recommend(catalog, { ...none, searchedZones: [{ zone: 'back', daysAgo: 1 }], searched: [{ key: 'program:legs', daysAgo: 0 }] }, 'a');
    expect(keys([r.hero!, ...r.forYou]).sort()).toEqual(['program:legs', 'skill:back']);
    expect([r.hero!, ...r.forYou].every((x) => x.why === 'searched')).toBe(true);
  });

  it('never recommends what they already follow, followed or liked', () => {
    const r = recommend(catalog, { ...none, liked: ['workout:arms1'], following: ['program:arms'], followed: ['skill:arms'] }, 'a');
    const shown = keys([r.hero!, ...r.forYou]);
    for (const k of ['workout:arms1', 'program:arms', 'skill:arms']) expect(shown).not.toContain(k);
    expect(shown).toContain('workout:arms2');
    expect(r.order.program).toEqual(['program:legs', 'program:arms']);
  });

  it('keeps a skill under way at the head of its row', () => {
    expect(recommend(catalog, { ...none, following: ['skill:back'] }, 'a').order.skill[0]).toBe('skill:back');
  });

  it('mixes one to discover after every two they should like, and drops nothing', () => {
    const r = recommend(catalog, { ...none, liked: ['program:arms'] }, 'a');
    const theirs = r.order.workout.map((k) => k.includes('arms'));
    expect(theirs).toEqual([true, true, false, true, false, false]);
    expect([...r.order.workout, ...r.order.program, ...r.order.skill].sort()).toEqual(keys(catalog).sort());
  });

  it('offers a row unlike what they do', () => {
    const r = recommend(catalog, { ...none, trained: [{ key: 'workout:arms1', daysAgo: 1 }] }, 'a');
    expect(r.different.length).toBeGreaterThanOrEqual(4);
    expect(r.different.some((k) => k.includes('arms'))).toBe(false);
  });

  it('has no rows of their own for a small catalog, or for new things when all is new', () => {
    const small = recommend(catalog.slice(0, 6), { ...none, trained: [{ key: 'workout:arms1', daysAgo: 1 }] }, 'a');
    expect([small.different, small.fresh]).toEqual([[], []]);
    expect(recommend(catalog.map((p) => ({ ...p, ageDays: 3 })), none, 'a').fresh).toEqual([]);
    expect(recommend(catalog.map((p, i) => ({ ...p, ageDays: i < 4 ? i : 90 })), none, 'a').fresh).toEqual(keys(catalog.slice(0, 4)));
  });

  it('prefers the difficulty that suits them', () => {
    const r = recommend([piece('workout:hard', ['arms'], { difficulty: 2 }), piece('workout:easy', ['arms'], { difficulty: 0 })], { ...none, level: 0, searchedZones: [{ zone: 'arms', daysAgo: 1 }] }, 'a');
    expect(r.hero!.key).toBe('workout:easy');
  });

  it('never puts more than two of a kind together while there is another', () => {
    const many = ['workout:1', 'workout:2', 'workout:3', 'workout:4', 'program:1', 'skill:1'].map((k) => piece(k, ['arms']));
    const kinds = keys(recommend(many, { ...none, searchedZones: [{ zone: 'arms', daysAgo: 1 }] }, 'a').forYou).map((k) => k.split(':')[0]);
    expect(kinds.slice(0, 3)).not.toEqual(['workout', 'workout', 'workout']);
  });

  it('is the same all day and changes what there is to discover on another', () => {
    const at = (seed: string) => recommend(catalog, none, seed).order.workout.join();
    expect(at('u:1')).toBe(at('u:1'));
    expect(new Set(['1', '2', '3', '4', '5'].map((d) => at(`u:${d}`))).size).toBeGreaterThan(1);
  });

  it('has nothing to say without content', () => {
    expect(recommend([], none, 'a')).toEqual({ hero: null, forYou: [], order: { workout: [], program: [], skill: [] }, different: [], fresh: [] });
  });
});
