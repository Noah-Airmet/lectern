import { beforeAll, describe, expect, it } from 'vitest';
import { foldClip, foldMirror, guessScan, printedOf, scrubAt, sheetWidth, tapZone, turnCommits, typedNumber, zoomStep } from '../src/lib/turn';
import { turnTo } from '../src/lib/spread';

describe('page by page: where a turn lands', () => {
  it('turns one page at a time in single layout, and stops at the ends', () => {
    expect(turnTo(40, 1, null, 380)).toEqual([41]);
    expect(turnTo(40, -1, null, 380)).toEqual([39]);
    expect(turnTo(1, -1, null, 380)).toEqual([]);
    expect(turnTo(380, 1, null, 380)).toEqual([]);
  });

  it('turns a spread at a time, the way the book is bound', () => {
    expect(turnTo(40, 1, 'even', 380)).toEqual([42, 43]);
    expect(turnTo(41, 1, 'even', 380)).toEqual([42, 43]);
    expect(turnTo(42, -1, 'even', 380)).toEqual([40, 41]);
    expect(turnTo(2, -1, 'even', 380)).toEqual([1]);   // page 1 stands alone
    expect(turnTo(1, -1, 'even', 380)).toEqual([]);
    expect(turnTo(380, 1, 'even', 380)).toEqual([]);   // the last spread, 380–381 cut to 380
    expect(turnTo(378, 1, 'even', 380)).toEqual([380]);
    expect(turnTo(41, 1, 'odd', 380)).toEqual([43, 44]);
  });
});

describe('page by page: the drag', () => {
  it('finishes a turn that got a third of the way, or was flicked on, and not one flicked back', () => {
    expect(turnCommits(0.5, 0)).toBe(true);
    expect(turnCommits(0.2, 0)).toBe(false);
    expect(turnCommits(0.05, 0.5)).toBe(true);
    expect(turnCommits(0.9, -0.5)).toBe(false);
  });

  it('turns back from the left quarter, on from the right, and leaves the middle for the bars', () => {
    expect(tapZone(10, 0, 400)).toBe(-1);
    expect(tapZone(200, 0, 400)).toBe(0);
    expect(tapZone(390, 0, 400)).toBe(1);
    expect(tapZone(150, 100, 400)).toBe(-1);
  });

  it('cuts a sheet along the fold into two parts that make the whole', () => {
    const area = (p: [number, number][]) => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
    const spine = foldClip(400, 600, 300, 0.2, true), lift = foldClip(400, 600, 300, 0.2, false);
    expect(area(spine) + area(lift)).toBeCloseTo(400 * 600);
    expect(area(foldClip(400, 600, 300, 0, false))).toBeCloseTo(100 * 600);
  });

  it('mirrors a point on the fold onto itself, and a point off it across', () => {
    const [a, b, c, d, e, f] = foldMirror(600, 300, 0);
    const at = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];
    expect(at(300, 100)[0]).toBeCloseTo(300);
    expect(at(350, 100)[0]).toBeCloseTo(250);
    expect(at(350, 100)[1]).toBeCloseTo(100);
  });
});

describe('page size, zoom and the slider', () => {
  const base = { roomW: 1392, roomH: 784, gap: 10, two: false, ratio: 612 / 792, natural: 816, fit: 'auto' as const, scale: 1, pages: false, narrow: false };
  it('shows a whole page in a spread or page by page, and up to 125% scrolling one page', () => {
    expect(sheetWidth({ ...base, two: true })).toBe(Math.floor(784 * 612 / 792));
    expect(sheetWidth({ ...base, pages: true })).toBe(Math.floor(784 * 612 / 792));
    expect(sheetWidth(base)).toBe(1020);
    expect(sheetWidth({ ...base, roomW: 350, narrow: true })).toBe(350);
    expect(sheetWidth({ ...base, fit: 'width', two: true })).toBe(691);
    expect(sheetWidth({ ...base, fit: 'custom', scale: 0.5 })).toBe(408);
  });

  it('zooms in steps of about a tenth between 25% and 500%', () => {
    expect(zoomStep(1, 1)).toBe(1.1);
    expect(zoomStep(1, -1)).toBe(0.9);
    expect(zoomStep(0.25, -1)).toBe(0.25);
    expect(zoomStep(5, 1)).toBe(5);
  });

  it('puts the slider at the start for page 1 and the end for the last', () => {
    expect(scrubAt(1, 380)).toBe(0);
    expect(scrubAt(380, 380)).toBe(100);
    expect(scrubAt(1, 1)).toBe(0);
  });
});

describe('go to page', () => {
  it('reads a typed page number', () => {
    expect(typedNumber('36')).toBe(36);
    expect(typedNumber('p. 36')).toBe(36);
    expect(typedNumber('page 36')).toBe(36);
    expect(typedNumber('pg36')).toBe(36);
    expect(typedNumber('thirty')).toBe(0);
  });

  it('reads the printed number from a label, and guesses where a printed page is', () => {
    expect(printedOf('p. 332 (PDF p. 362)')).toBe(332);
    expect(printedOf('p. 40')).toBe(40);
    expect(printedOf('p. xii (PDF p. 14)')).toBe(0);
    expect(guessScan(331, { scan: 362, printed: 332 }, 1498)).toBe(361);
    expect(guessScan(2000, { scan: 362, printed: 332 }, 1498)).toBe(0);
    expect(guessScan(5, null, 100)).toBe(0);
  });
});

describe('Saved: the star and bookmarks', () => {
  const mem = new Map<string, string>();
  let saved: any;
  beforeAll(async () => {
    (globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) };
    // @ts-ignore: plain JS, served as it is from public/
    saved = await import('../public/collect.js');
  });
  const file = (data: unknown) => { const t = JSON.stringify(data); return { size: t.length, text: async () => t }; };
  const bm = (p: number) => ({ href: `/d/jod/20/r1/p${p}`, title: 'Journal of Discourses, Volume 20', by: '', place: `scan p. ${p}` });

  it('stars and unstars a book into Favorites', () => {
    mem.clear();
    const book = { href: '/d/jod/20', title: 'Journal of Discourses, Volume 20', sub: '' };
    expect(saved.isFavorite('/d/jod/20')).toBe(false);
    expect(saved.toggleFavorite(book)).toBe(true);
    expect(saved.isFavorite('/d/jod/20')).toBe(true);
    expect(saved.exportData().lists.find((l: any) => l.id === 'fav').items[0].href).toBe('/d/jod/20');
    expect(saved.toggleFavorite(book)).toBe(false);
    expect(saved.isFavorite('/d/jod/20')).toBe(false);
    expect(saved.toggleFavorite({ href: 'https://evil.example/x', title: 'x' })).toBe(false);
  });

  it('bookmarks a page once, finds it from either page of a spread, and removes it', () => {
    mem.clear();
    const made = saved.addBookmark(bm(41));
    expect(made.cite).toBe('jod:20/r1/p41');
    expect(saved.addBookmark(bm(41)).id).not.toBe(made.id);   // the same page again replaces it
    expect(saved.bookmarks()).toHaveLength(1);
    expect(saved.bookmarkAt(['/d/jod/20/r1/p40', '/d/jod/20/r1/p41'])?.place).toBe('scan p. 41');
    expect(saved.bookmarkAt(['/d/jod/20/r1/p42'])).toBeNull();
    expect(saved.removeBookmark(saved.bookmarks()[0].id)).toBe(true);
    expect(saved.bookmarks()).toHaveLength(0);
  });

  it('refuses a bookmark that is not a page or paragraph address here', () => {
    expect(saved.addBookmark({ href: 'https://evil.example/d/a/b/r1/p1' })).toBeNull();
    expect(saved.addBookmark({ href: '/d/jod/20' })).toBeNull();
    expect(saved.addBookmark({ href: '/d/church/x/v1/b3', title: 'A talk' })?.place).toBe('b3');
  });

  it('round-trips bookmarks through the export file without duplicating them', async () => {
    mem.clear();
    saved.addBookmark(bm(40));
    saved.addBookmark(bm(120));
    const out = JSON.parse(JSON.stringify(saved.exportData()));
    expect(out.bookmarks.map((b: any) => b.href)).toEqual(['/d/jod/20/r1/p120', '/d/jod/20/r1/p40']);
    mem.clear();
    expect(await saved.importFile(file(out))).toBe('Imported 0 links, 2 bookmarks.');
    expect(await saved.importFile(file(out))).toBe('Imported 0 links.');
    expect(saved.bookmarks().map((b: any) => b.href)).toEqual(['/d/jod/20/r1/p120', '/d/jod/20/r1/p40']);
  });

  it('skips a bad bookmark in an imported file', async () => {
    mem.clear();
    const data = { lists: [], bookmarks: [bm(7), { href: 'javascript:alert(1)' }, { href: '/d/x/y/r1/p2?next=//evil' }] };
    expect(await saved.importFile(file(data))).toBe('Imported 0 links, 1 bookmark; 2 skipped.');
  });
});
