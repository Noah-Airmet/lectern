import { describe, expect, it } from 'vitest';
import { cardSpread, pairLabel, pairOf, spreadFromLabel, spreadFromLabels, step, typedPage, wantSpread } from '../src/lib/spread';

describe('pairing, the way the book is bound', () => {
  it('reads the pairing from one page label', () => {
    expect(spreadFromLabel(40, 'p. 40')).toBe('even');                  // printed = scan: even scans left
    expect(spreadFromLabel(362, 'p. 332 (PDF p. 362)')).toBe('even');   // 30 apart: still even
    expect(spreadFromLabel(361, 'p. 330 (PDF p. 361)')).toBe('odd');    // 31 apart: odd scans left
    expect(spreadFromLabel(361, 'p. 330 (scan p. 361)')).toBe('odd');
    expect(spreadFromLabel(14, 'p. xii (PDF p. 14)')).toBeNull();       // front matter says nothing
    expect(spreadFromLabel(5, null)).toBeNull();
  });

  it('votes over a book, and stands the cover alone when nothing is printed', () => {
    const offset = (shift: number, n: number) => Array.from({ length: n }, (_, i) => (i < 4 ? `p. ${['i', 'ii', 'iii', 'iv'][i]} (PDF p. ${i + 1})` : `p. ${i + 1 - shift} (PDF p. ${i + 1})`));
    expect(spreadFromLabels(offset(4, 40))).toBe('even');
    expect(spreadFromLabels(offset(3, 40))).toBe('odd');
    // a few plates out of step do not outvote the rest
    const plates = offset(3, 40);
    plates[10] = 'p. 8 (PDF p. 11)';
    plates[20] = 'p. 18 (PDF p. 21)';
    expect(spreadFromLabels(plates)).toBe('odd');
    expect(spreadFromLabels([null, null, 'p. ix (PDF p. 3)'])).toBe('even');
    expect(spreadFromLabels([])).toBe('even');
  });

  it('takes only the values it knows from a card', () => {
    expect(cardSpread('odd')).toBe('odd');
    expect(cardSpread('even')).toBe('even');
    expect(cardSpread(undefined)).toBeNull();
    expect(cardSpread(2)).toBeNull();
  });

  it('pairs pages: even keeps page 1 alone, odd starts 1–2', () => {
    expect(pairOf(1, 'even', 380)).toEqual([1, 0]);
    expect(pairOf(40, 'even', 380)).toEqual([40, 41]);
    expect(pairOf(41, 'even', 380)).toEqual([40, 41]);
    expect(pairOf(380, 'even', 380)).toEqual([380, 0]);   // the last page alone on the left
    expect(pairOf(1, 'odd', 380)).toEqual([1, 2]);
    expect(pairOf(40, 'odd', 380)).toEqual([39, 40]);
    expect(pairOf(380, 'odd', 380)).toEqual([379, 380]);
    expect(pairOf(379, 'odd', 379)).toEqual([379, 0]);
    expect(pairOf(40, null, 380)).toEqual([40, 0]);
  });

  it('turns by a spread, and by a page when single', () => {
    expect(step(40, 1, 'even', 380)).toBe(42);
    expect(step(41, 1, 'even', 380)).toBe(42);
    expect(step(41, -1, 'even', 380)).toBe(38);
    expect(step(1, 1, 'even', 380)).toBe(2);
    expect(step(2, -1, 'even', 380)).toBe(1);
    expect(step(1, -1, 'even', 380)).toBe(1);
    expect(step(380, 1, 'even', 380)).toBe(380);
    expect(step(379, 1, 'odd', 380)).toBe(379);
    expect(step(40, 1, null, 380)).toBe(41);
    expect(step(40, -1, null, 380)).toBe(39);
  });

  it('chooses two pages on a wide landscape window only, unless told', () => {
    expect(wantSpread('auto', 1440, 900, 380)).toBe(true);
    expect(wantSpread('auto', 1080, 900, 380)).toBe(true);    // 1080 > 1035
    expect(wantSpread('auto', 1079, 600, 380)).toBe(false);
    expect(wantSpread('auto', 1200, 1100, 380)).toBe(false);  // not landscape enough
    expect(wantSpread('auto', 390, 844, 380)).toBe(false);
    expect(wantSpread('double', 390, 844, 380)).toBe(true);
    expect(wantSpread('single', 1440, 900, 380)).toBe(false);
    expect(wantSpread('double', 1440, 900, 2)).toBe(false);   // a two-page document reads one at a time
  });

  it('labels a spread and reads a typed page', () => {
    expect(pairLabel([40, 41])).toBe('40–41');
    expect(pairLabel([1, 0])).toBe('1');
    expect(typedPage('40–41', 380)).toBe(40);
    expect(typedPage('999', 380)).toBe(380);
    expect(typedPage('', 380)).toBe(1);
  });
});
