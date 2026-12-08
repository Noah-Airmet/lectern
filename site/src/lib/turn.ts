// Page by page, and the paper page turn, as in the GSA reader (wirePageTurns there). The turn is
// drawn over the page from copies of the page pictures: the page you are leaving, the page beneath
// it, and the back of the lifted leaf, cut along a fold. This file is the arithmetic; the drawing is
// in scripts/pageturn.ts.

/** A point on a sheet, in pixels from its top left. */
export type Pt = [number, number];

/** The part of a w×h sheet on one side of the fold x = fx + (y − h/2)·t, as polygon points: the
 *  spine side (left), or the side that lifts. */
export function foldClip(w: number, h: number, fx: number, t: number, spineSide: boolean): Pt[] {
  const side = (x: number, y: number) => (x - (fx + (y - h / 2) * t)) * (spineSide ? -1 : 1);
  const pts: Pt[] = [[0, 0], [w, 0], [w, h], [0, h]];
  const out: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4], sa = side(...a), sb = side(...b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) {
      const k = sa / (sa - sb);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  }
  return out;
}

/** The CSS matrix that mirrors a sheet across that fold: the lifted part folded over onto the spine side. */
export function foldMirror(h: number, fx: number, t: number): [number, number, number, number, number, number] {
  const th = Math.atan(t), a = -Math.cos(2 * th), b = Math.sin(2 * th), d = -a, cy = h / 2;
  return [a, b, b, d, fx - (a * fx + b * cy), cy - (b * fx + d * cy)];
}

/** Does a released drag finish the turn? q: how far it got (0–1); v: its speed toward finishing,
 *  px/ms (negative: flicked back). */
export function turnCommits(q: number, v: number): boolean {
  if (v < -0.2) return false;
  return q > 0.33 || (v > 0.3 && q > 0.02);
}

export const easeOut = (k: number) => 1 - (1 - k) ** 3;
export const easeInOut = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);

/** A tap across the page: the outer quarters turn back (−1) and on (1), the middle (0) shows or hides the bars. */
export function tapZone(x: number, left: number, width: number): -1 | 0 | 1 {
  const k = (x - left) / width;
  return k < 0.25 ? -1 : k > 0.75 ? 1 : 0;
}

/** How wide each page is drawn. `room` is the space for the pages (between the bars), `natural` the
 *  page's width at 100% (its width in points × 4/3, as PDF.js counts), `ratio` its width over its height.
 *  Fit: `width` fills the room across; `page` shows the whole page; `auto` is the GSA's: a whole page
 *  in a spread or page by page, otherwise the room across up to 125% on a desktop and the room across
 *  on a phone; `custom` is `scale` × natural. */
export type Fit = 'auto' | 'width' | 'page' | 'custom';
export function sheetWidth(o: { roomW: number; roomH: number; gap: number; two: boolean; ratio: number; natural: number; fit: Fit; scale: number; pages: boolean; narrow: boolean }): number {
  const across = o.two ? (o.roomW - o.gap) / 2 : o.roomW;
  const whole = Math.min(across, o.roomH * o.ratio);
  let w: number;
  if (o.fit === 'width') w = across;
  else if (o.fit === 'page') w = whole;
  else if (o.fit === 'custom') w = o.natural * o.scale;
  else if (o.pages || o.two) w = whole;
  else w = o.narrow ? across : Math.min(across, o.natural * 1.25);
  return Math.max(40, Math.floor(w));
}

/** The zoom steps of PDF.js's + and −: a tenth at a time, about 10% each, between 25% and 500%. */
export function zoomStep(scale: number, dir: 1 | -1): number {
  const next = dir > 0 ? Math.ceil(scale * 1.1 * 10) / 10 : Math.floor((scale / 1.1) * 10) / 10;
  return Math.min(5, Math.max(0.25, next === scale ? scale + dir * 0.1 : next));
}

/** Where the slider's thumb sits for page n of `count`, 0–100. */
export const scrubAt = (n: number, count: number) => ((n - 1) / Math.max(1, count - 1)) * 100;

/** The number someone typed into Go to page: "36", "p. 36", "pg 36", "page 36" all mean 36. */
export function typedNumber(raw: string): number {
  const bare = raw.trim().toLowerCase().replace(/^(?:page|pg|p)\.?\s*(?=\S)/, '');
  return /^\d+$/.test(bare) ? Number(bare) : 0;
}

/** The printed number on a page's label: "p. 332 (PDF p. 362)" → 332, "p. 40" → 40; 0 for none. */
export function printedOf(label: string | null | undefined): number {
  const m = /^p\. (\d+)(?: \((?:PDF|scan) p\. \d+\))?$/.exec(label?.trim() ?? '');
  return m ? Number(m[1]) : 0;
}

/** Where printed page `printed` is likely to be, from one page whose printed and scan numbers are
 *  known (books number their pages straight through). 0 when that falls outside the book. */
export function guessScan(printed: number, known: { scan: number; printed: number } | null, count: number): number {
  if (!printed || !known?.printed) return 0;
  const n = printed + (known.scan - known.printed);
  return n >= 1 && n <= count ? n : 0;
}
