// The page reader's layouts, end to end in a real browser at desktop and phone width: Auto (two
// pages on a wide landscape window, one on a phone), Single and Two pages from View and the 2 key,
// kept on the device; the spread's pairing, size and page box; turning by a spread; the landing
// under the bar; and Mark and a quote's highlight on the right-hand page of a spread.
// Saves screenshots of each layout, the View panel, the More menu and the selection bar.
//   node scripts/spread.mjs <base> <outDir>
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [base = 'http://localhost:4471', out = 'shots-spread'] = process.argv.slice(2);
const BOOK = '/d/jod/20/r1';   // 380 pages, printed number = scan number: page 1 stands alone, then 2–3…
const QUOTE = 'that we may meet in to attend to the worship of God';   // on p. 41
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const near = (a, b, tol = 1.5) => Math.abs(a - b) <= tol;

for (const [name, size, touch] of [['1440', { width: 1440, height: 900 }, false], ['390', { width: 390, height: 844 }, true]]) {
  const context = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Press where the control is on screen: Playwright's own click first scrolls a control in the
  // sticky bar 'into view', which moves the page under it.
  const press = async (loc) => {
    const b = await loc.boundingBox();
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  const box = () => page.locator('[data-goto] input').inputValue();
  const path = () => page.evaluate(() => location.pathname.split('/').pop());
  const state = () => page.evaluate(() => {
    const r = (id) => { const b = document.getElementById(id)?.getBoundingClientRect(); return b && { left: b.left, top: b.top, width: b.width, height: b.height }; };
    const bar = document.querySelector('.rbar').getBoundingClientRect().bottom;
    return { two: document.querySelector('.desk').classList.contains('two'), bar, gap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet-gap')), sizes: document.querySelector('#p40 img').sizes, p1: r('p1'), p40: r('p40'), p41: r('p41'), w: innerWidth, h: innerHeight, pad: !document.querySelector('.sheet-pad').hidden };
  });
  const open = async (anchor, q = '') => {
    await page.goto(`${base}${BOOK}/${anchor}${q}`);
    await page.locator(`#${anchor} [data-textlayer] span`).first().waitFor();
    await page.waitForTimeout(500);
  };
  const layoutTo = async (which) => {
    await press(page.locator('[data-view] summary'));
    await page.locator('[data-view] .rpop-body').waitFor();
    await press(page.locator(`[data-layout="${which}"]`));
    assert.equal(await page.locator(`[data-layout="${which}"]`).getAttribute('aria-checked'), 'true');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  };

  // Auto, the first time: a spread at 1440 × 900, one page on a phone.
  await open('p40');
  let s = await state();
  const wide = name === '1440';
  assert.equal(s.two, wide, `auto at ${name}`);
  assert.ok(near(s.p40.top, s.bar + s.gap, 2), `p. 40 lands just under the bar (${s.p40.top} vs ${s.bar} + ${s.gap})`);
  if (wide) {
    assert.equal(await box(), '40–41');
    assert.ok(near(s.p40.top, s.p41.top) && near(s.p40.width, s.p41.width), 'p. 40 and p. 41 side by side, the same size');
    assert.ok(near(s.p41.left - (s.p40.left + s.p40.width), s.gap), 'a narrow gap between them');
    assert.ok(s.p40.height <= s.h - s.bar - 2 * s.gap + 1, 'the spread fits under the bar');
    assert.ok(s.p40.width <= (s.w - s.gap) / 2, 'each page at most half the room');
    assert.equal(s.sizes, '50vw');
  } else {
    assert.equal(await box(), '40');
    assert.ok(s.p41.top > s.p40.top + s.p40.height, 'p. 41 under p. 40');
    assert.match(s.sizes, /100vw/);
  }
  await page.screenshot({ path: `${out}/auto-w${name}.png` });

  // Two pages, from View; on a phone too, as on the GSA. Kept on the device.
  await press(page.locator('[data-view] summary'));
  await page.locator('[data-view] .rpop-body').waitFor();
  await page.screenshot({ path: `${out}/view-panel-w${name}.png` });
  await page.keyboard.press('Escape');
  await layoutTo('double');
  s = await state();
  assert.ok(s.two && near(s.p40.top, s.p41.top), 'two pages from View');
  assert.equal(await box(), '40–41');
  assert.equal(await page.evaluate(() => localStorage.getItem('lectern.layout')), 'double');
  await page.screenshot({ path: `${out}/two-w${name}.png` });

  // The pairing: page 1 stands alone on the right, a blank before it; then 2–3.
  await page.keyboard.press('g');
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  s = await state();
  assert.ok(s.pad && s.p1.left >= s.w / 2 - 1, 'page 1 alone on the right');
  assert.equal(await box(), '1');
  await page.keyboard.press('n');
  await page.waitForTimeout(300);
  assert.equal(await box(), '2–3');
  assert.equal(await path(), 'p2');

  // Turning moves by a spread: keys, and the buttons by the page box on a desktop.
  await open('p40');
  await page.keyboard.press('n');
  await page.waitForTimeout(300);
  assert.deepEqual([await box(), await path()], ['42–43', 'p42']);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  assert.deepEqual([await box(), await path()], ['40–41', 'p40']);
  if (wide) {
    await press(page.locator('[data-turn="1"]'));
    await page.waitForTimeout(300);
    assert.equal(await box(), '42–43');
    await press(page.locator('[data-turn="-1"]'));
    await page.waitForTimeout(300);
  }
  // G and a right-hand page: its row, and the box names both pages.
  await page.keyboard.press('g');
  await page.keyboard.type('101');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  assert.deepEqual([await box(), await path()], ['100–101', 'p100']);

  // Mark on the right-hand page of a spread.
  await open('p40');
  await page.locator('#p41 [data-textlayer] span').nth(50).waitFor();
  const words = await page.evaluate(() => {
    const spans = document.querySelectorAll('#p41 [data-textlayer] span');
    const range = document.createRange();
    range.setStart(spans[30].firstChild, 0);
    range.setEnd(spans[42].firstChild, spans[42].textContent.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return getSelection().toString().replace(/\s+/g, ' ').trim();
  });
  const bar = page.locator('[data-selpop]');
  await bar.waitFor({ state: 'visible' });
  const barBox = await bar.boundingBox();
  const p41 = await page.locator('#p41').boundingBox();
  assert.ok(barBox.x + barBox.width / 2 > (wide ? p41.x : 0), 'the bar is over the right-hand page');
  await page.screenshot({ path: `${out}/mark-in-spread-w${name}.png` });
  await press(bar.locator('[data-act="mark"]'));
  await page.waitForFunction(() => document.querySelector('[data-act="mark"]').textContent === 'Marked');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lectern.saved')).marks.at(-1));
  assert.ok(JSON.stringify(saved).includes('/p41'), 'the mark names p. 41');
  assert.ok(JSON.stringify(saved).includes(words.split(' ').slice(1, 4).join(' ')), 'with the selected words');

  // A quote on the right-hand page: highlighted there, and the address keeps the cited page.
  await page.goto(`${base}${BOOK}/p41?q=${encodeURIComponent(QUOTE)}`);
  await page.locator('#p41 .hl').first().waitFor();
  await page.locator('[data-qstatus] .state[data-state="verified"]').waitFor();
  await page.waitForTimeout(800);
  assert.ok(await page.locator('.desk.two').count(), 'still two pages');
  assert.equal(await path(), 'p41');
  assert.equal(await box(), '40–41');
  await page.screenshot({ path: `${out}/quote-in-spread-w${name}.png` });

  // The 2 key back to one page; Single kept across a reload; Auto again.
  await page.keyboard.press('2');
  await page.waitForTimeout(300);
  assert.equal((await state()).two, false);
  assert.equal(await page.evaluate(() => localStorage.getItem('lectern.layout')), 'single');
  await open('p40');
  s = await state();
  assert.equal(s.two, false);
  assert.equal(await box(), '40');
  assert.ok(near(s.p40.top, s.bar + s.gap, 2), 'one page lands just under the bar');
  await page.screenshot({ path: `${out}/single-w${name}.png` });
  await layoutTo('auto');
  assert.equal((await state()).two, wide, 'auto again');

  // More: the link to this page and its citation.
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  await press(page.locator('[data-more] summary'));
  await page.locator('[data-more] .rpop-body').waitFor();
  await page.screenshot({ path: `${out}/more-menu-w${name}.png` });
  await press(page.locator('[data-do="cite"]'));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'jod:20/r1/p40');

  assert.deepEqual(errors, []);
  console.log(`${name}: auto ${wide ? 'two pages' : 'one page'}; View single/two/auto kept; page 1 alone, then 2–3; turns by a spread; Mark on p. 41 in a spread; quote highlighted on p. 41; lands under the bar`);
  await context.close();
}
await browser.close();
