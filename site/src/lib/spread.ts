// Two pages at a time, paired the way the book is bound. A book puts even printed pages on the
// left. The snapshot builder votes on which scan pages that puts on the left (build/spread.py)
// and stores it in the document card as `spread`; for a card built before that field, one or
// two pages' printed labels stand in for the vote. As in the GSA reader (spreadParity there).

export type Layout = 'single' | 'double' | 'auto';
/** Which scan pages stand on the left: `even` (page 1 alone, then 2–3, 4–5…) or `odd` (1–2, 3–4…). */
export type Spread = 'even' | 'odd';

export const LAYOUTS: Layout[] = ['single', 'double', 'auto'];

/** Auto: two pages only on a wide window that is clearly landscape. */
export function wantSpread(layout: Layout, width: number, height: number, count: number): boolean {
  if (layout === 'single' || count < 3) return false;
  if (layout === 'double') return true;
  return width >= 1080 && width > height * 1.15;
}

/** The pairing one page's label implies: "p. 332 (PDF p. 362)" pairs as 362 − 332 says; "p. 40"
 *  is printed 40 on scan 40. Null when the printed number is not a plain number (front matter). */
export function spreadFromLabel(scan: number, label: string | null | undefined): Spread | null {
  if (!label) return null;
  const m = /^p\. (\d+)(?: \((?:PDF|scan) p\. (\d+)\))?$/.exec(label.trim());
  if (!m) return null;
  const printed = Number(m[1]);
  const at = m[2] ? Number(m[2]) : scan;
  return (at - printed) % 2 === 0 ? 'even' : 'odd';
}

/** A vote over labels (index i is scan page i + 1); with no plain numbers, the cover stands alone. */
export function spreadFromLabels(labels: (string | null | undefined)[]): Spread {
  let even = 0;
  let odd = 0;
  labels.forEach((label, i) => {
    const s = spreadFromLabel(i + 1, label);
    if (s === 'even') even++;
    else if (s === 'odd') odd++;
  });
  return odd > even ? 'odd' : 'even';
}

/** The card's value, if it has one we know. */
export const cardSpread = (value: unknown): Spread | null => (value === 'even' || value === 'odd' ? value : null);

/** The pages shown together with page n: [left, right], right 0 when a page stands alone. */
export function pairOf(n: number, spread: Spread | null, count: number): [number, number] {
  if (!spread) return [n, 0];
  const left = spread === 'even' ? n - (n % 2) : n - ((n - 1) % 2);
  if (left < 1) return [n, 0];   // page 1 alone, with a blank to its left
  return [left, left + 1 <= count ? left + 1 : 0];
}

/** The first page of the next (dir 1) or previous (dir −1) page or spread from n. */
export function step(n: number, dir: 1 | -1, spread: Spread | null, count: number): number {
  const [left, right] = pairOf(n, spread, count);
  const to = dir > 0 ? (right || left) + 1 : left - 1;
  if (to < 1) return 1;
  if (to > count) return pairOf(count, spread, count)[0];
  return pairOf(to, spread, count)[0];
}

/** "40–41" for a pair, "40" for a page alone. */
export const pairLabel = ([a, b]: [number, number] | [string, string]) => (b ? `${a}–${b}` : `${a}`);

/** The page number in what someone typed: "41", "40–41", "p. 41". */
export function typedPage(value: string, count: number): number {
  const m = /\d+/.exec(value);
  return Math.min(Math.max(1, m ? Number(m[0]) : 1), count);
}

/** The pages a page turn from page n lands on, in order; none at the first or last page or spread. */
export function turnTo(n: number, dir: 1 | -1, spread: Spread | null, count: number): number[] {
  const k = step(n, dir, spread, count), here = pairOf(n, spread, count);
  if (k === here[0] || (dir > 0 && k <= n)) return [];
  return pairOf(k, spread, count).filter(Boolean);
}
