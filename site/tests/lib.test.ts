import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { citePath, parseCite, anchorLabel, placeLabel, sourceLink, shortLabel } from '../src/lib/cite';
import { findQuote, highlightRects, spanInUnit } from '../src/lib/quote';
import { markOf, MARK_MAX } from '../src/lib/mark';
import type { UnitText } from '../src/lib/types';

describe('cite', () => {
  it('parses cite strings and makes reader paths', () => {
    expect(parseCite('arxiv:2305.15324/v2/p6')).toEqual({ ns: 'arxiv', local: '2305.15324', version: 'v2', anchor: 'p6' });
    expect(parseCite('arxiv:2305.15324')?.version).toBeUndefined();
    expect(parseCite('not a cite')).toBeNull();
    expect(citePath('arxiv:2305.15324/v2/p6', 'main tools')).toBe('/d/arxiv/2305.15324/v2/p6?q=main%20tools');
    expect(anchorLabel('p6-p8')).toBe('pp. 6–8');
    expect(sourceLink('https://x.org/a.pdf', 'p6', true)).toBe('https://x.org/a.pdf#page=6');
  });

  it('shows the printed page and the scan number when they differ', () => {
    expect(placeLabel('p362', 'p. 332 (PDF p. 362)')).toBe('p. 332 (scan p. 362)');
    expect(placeLabel('p14', 'p. xii (PDF p. 14)')).toBe('p. xii (scan p. 14)');
    expect(placeLabel('p5', 'p. 5')).toBe('scan p. 5');
    expect(placeLabel('p6-p8')).toBe('scan pp. 6–8');
    expect(placeLabel('b2', 'Results ¶2')).toBe('¶2');
  });
});

describe('shortLabel', () => {
  it('names the author, not the translator or editor', () => {
    expect(shortLabel({ authors: ['Plato', 'Harold North Fowler (tr.)'], org: null, published: '1914', title: 'Euthyphro' })).toBe('Plato 1914');
    expect(shortLabel({ authors: ['Philip Schaff (ed.)'], org: null, published: '1892', title: 'Athanasius' })).toBe('Schaff 1892');
    expect(shortLabel({ authors: ['Pliny the Younger', 'William Melmoth (tr.)'], org: null, published: '1915', title: 'Letters' })).toBe('Pliny 1915');
    expect(shortLabel({ authors: [], org: null, published: '1854', title: 'Journal of Discourses, Volume 1' })).toBe('Journal of Discourses, Volume 1');
  });
});

describe('findQuote', () => {
  const page = 'Model evaluation is\nnot the only tool avail-\nable for AI risk assessment. They are unable to refuse 3.5% of cases.';
  it('finds words across line breaks, hyphenation and case', () => {
    const [[s, e]] = findQuote(page, 'NOT the only tool available for AI risk assessment')!;
    expect(page.slice(s, e)).toBe('not the only tool avail-\nable for AI risk assessment');
  });
  it('does not skip words or match inside a word', () => {
    expect(findQuote(page, 'Model evaluation is the only tool')).toBeNull();
    expect(findQuote(page, 'able to refuse')).toBeNull();
  });
  it('finds fragments around an ellipsis, in order', () => {
    expect(findQuote(page, 'Model evaluation is … for AI risk assessment')).toHaveLength(2);
    expect(findQuote(page, 'for AI risk assessment … Model evaluation is')).toBeNull();
  });
});

describe('highlight', () => {
  const unit = { width: 100, height: 100, spine_start: 50, spine_end: 70, text: 'one two three',
    words: [[0, 3, 10, 10, 20, 14], [4, 7, 22, 10, 30, 14], [8, 13, 10, 16, 24, 20]] } as unknown as UnitText;
  it('draws one box per line', () => {
    expect(highlightRects(unit, 0, 13)).toHaveLength(2);
    expect(highlightRects(unit, 4, 7)).toHaveLength(1);
  });
  it('clips a spine span to the unit', () => {
    expect(spanInUnit(unit, [40, 60])).toEqual([0, 10]);
    expect(spanInUnit(unit, [80, 90])).toBeNull();
  });
});

describe('mark', () => {
  const doc = { authors: ['Brigham Young'], org: null, published: '1854-04-06', title: 'Journal of Discourses, Volume 1' };
  it('keeps the words, the citation and a link that highlights them', () => {
    const m = markOf('  the  glory of God\nis intelligence ', doc, 'jod:01/r1', { anchor: 'p12', label: 'p. 6 (scan p. 12)' });
    expect(m).toMatchObject({ text: 'the glory of God is intelligence', cut: false, cite: 'jod:01/r1/p12', title: doc.title, by: 'Brigham Young', place: 'p. 6 (scan p. 12)' });
    expect(m.href).toBe('/d/jod/01/r1/p12?q=the%20glory%20of%20God%20is%20intelligence');
    expect(m.credit).toBe('Young, “Journal of Discourses, Volume 1”, 1854, p. 6 (scan p. 12)');
  });
  it('links a selection across paragraphs to the range, with nothing to highlight', () => {
    const m = markOf('one two', doc, 'x:y/r1', { anchor: 'b3', label: '¶3' }, { anchor: 'b5', label: '¶5' });
    expect(m.href).toBe('/d/x/y/r1/b3-b5');
    expect(m.credit.endsWith('¶3 to ¶5')).toBe(true);
  });
  it('names a book with no author once, by its title', () => {
    const jod = { authors: [], org: null, published: '1853', title: 'Journal of Discourses, Volume 1' };
    expect(markOf('words here', jod, 'jod:01/r1', { anchor: 'p10', label: 'scan p. 10' }).credit).toBe('“Journal of Discourses, Volume 1”, 1853, scan p. 10');
  });
  it('keeps the first 1,000 characters of a long selection, at a word break, and says so', () => {
    const m = markOf('word '.repeat(400), doc, 'x:y/r1', { anchor: 'b1', label: '¶1' });
    expect(m.cut).toBe(true);
    expect(m.text.length).toBeLessThanOrEqual(MARK_MAX);
    expect(m.text.endsWith('word')).toBe(true);
    expect(decodeURIComponent(m.href.split('?q=')[1]).length).toBeLessThanOrEqual(300);
  });
});

describe('Saved: marks in the export file', () => {
  const mem = new Map<string, string>();
  let saved: any;
  beforeAll(async () => {
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) };
    // @ts-ignore: plain JS, served as it is from public/
    saved = await import('../public/collect.js');
  });
  const file = (data: unknown) => { const t = JSON.stringify(data); return { size: t.length, text: async () => t }; };
  const doc = { authors: ['Plato'], org: null, published: '1914', title: 'Euthyphro' };

  it('round-trips marks, newest first, without duplicating them', async () => {
    mem.clear();
    expect(saved.addMark(markOf('first words here', doc, 'loeb:plato/r1', { anchor: 'p3', label: 'scan p. 3' }))).toBe(true);
    expect(saved.addMark(markOf('second words here', doc, 'loeb:plato/r1', { anchor: 'p4', label: 'scan p. 4' }))).toBe(true);
    const out = JSON.parse(JSON.stringify(saved.exportData()));
    expect(out.marks.map((m: any) => m.text)).toEqual(['second words here', 'first words here']);
    mem.clear();
    expect(await saved.importFile(file(out))).toBe('Imported 0 links, 2 marks.');
    expect(await saved.importFile(file(out))).toBe('Imported 0 links.');
    expect(saved.exportData().marks.map((m: any) => m.text)).toEqual(['second words here', 'first words here']);
  });

  it('imports an export from before marks, and keeps marks already here', async () => {
    const older = { lectern_saved: 1, lists: [{ id: 'fav', name: 'Favorites', items: [{ href: '/d/loeb/plato', title: 'Euthyphro', sub: '' }] }] };
    expect(await saved.importFile(file(older))).toBe('Imported 1 link.');
    expect(saved.exportData().marks).toHaveLength(2);
    expect(saved.exportData().lists[0].items[0].href).toBe('/d/loeb/plato');
  });

  it('groups marks by book, the latest book first, each in reading order', () => {
    const m = (cite: string, at: number, title = 'Euthyphro', by = 'Plato') => ({ cite, at, title, by });
    const groups = saved.byBook([m('a:x/r1/p12', 1), m('b:y/r1/b3-b5', 2, 'Discourses', ''), m('a:x/r1/p2', 3), m('a:x/r1/p12', 4), m('b:y/r1/b1', 0, 'Discourses', '')]);
    expect(groups.map((g: any) => [g.title, g.by])).toEqual([['Euthyphro', 'Plato'], ['Discourses', '']]);
    expect(groups[0].marks.map((x: any) => [x.cite, x.at])).toEqual([['a:x/r1/p2', 3], ['a:x/r1/p12', 1], ['a:x/r1/p12', 4]]);
    expect(groups[1].marks.map((x: any) => x.cite)).toEqual(['b:y/r1/b1', 'b:y/r1/b3-b5']);
  });

  it('skips a mark whose link is not a reader address here, and caps its words', async () => {
    const bad = { lists: [], marks: [
      { href: 'https://evil.example/d/x/y', text: 'x' },
      { href: '/d/x/y/r1/b1?q=a&next=//evil', text: 'x' },
      { href: '/d/x/y/r1/b1', text: '' },
      { href: '/d/x/y/r1/b1?q=ok', text: 'y'.repeat(5000), credit: '<b>hi</b>' },
    ] };
    expect(await saved.importFile(file(bad))).toBe('Imported 0 links, 1 mark; 3 skipped.');
    const m = saved.exportData().marks.find((x: any) => x.href === '/d/x/y/r1/b1?q=ok');
    expect(m.text).toHaveLength(MARK_MAX);
    expect(m.cut).toBe(true);
  });
});
