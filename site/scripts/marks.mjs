// Mark, end to end in a real browser at phone and desktop width: select words in the reader,
// Mark them (the button and the M key), see them on Saved, export, clear, import, and follow a
// mark back to its page. A link-only page offers no Mark. Saves screenshots of the selection bar
// and the Saved page.
//   node scripts/marks.mjs <base> <outDir> [link-only reader path]
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [base = 'http://localhost:4412', out = 'shots-marks', linkOnly = '/d/church/a-blessing-to-the-mission-a-blessing-to-the-mission/v1/b3'] = process.argv.slice(2);
// Three marks in two books, made out of reading order: JoD p. 12, then JoD p. 10 (with M), then a Journal of Hebrew Scriptures article.
const BOOK1 = '/d/jod/01/r1', BOOK2 = '/d/jhs/20648/v1';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

// Select words [from, to] of a page's text layer the way a drag or a pair of handles leaves them.
const select = (page, unit, from, to) => page.evaluate(([unit, from, to]) => {
  const spans = document.querySelectorAll(`#${unit} [data-textlayer] span`);
  const range = document.createRange();
  range.setStart(spans[from].firstChild, 0);
  range.setEnd(spans[to].firstChild, spans[to].textContent.length);
  getSelection().removeAllRanges();
  getSelection().addRange(range);
  return getSelection().toString().replace(/\s+/g, ' ').trim();
}, [unit, from, to]);

for (const [name, size, touch] of [['390', { width: 390, height: 844 }, true], ['1440', { width: 1440, height: 900 }, false]]) {
  const context = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const bar = page.locator('[data-selpop]');
  const markOn = async (path, unit, from, to, how) => {
    await page.goto(base + path);
    await page.locator(`#${unit} [data-textlayer] span`).nth(to + 5).waitFor();
    const words = await select(page, unit, from, to);
    await bar.waitFor({ state: 'visible' });
    const mark = bar.locator('[data-act="mark"]');
    assert.equal(await mark.textContent(), 'Mark');
    if (touch) assert.ok(await bar.evaluate((b) => b.classList.contains('below')), 'with touch the bar sits under the selection');
    if (how === 'shot') await page.screenshot({ path: `${out}/mark-select-${name}.png` });
    if (how === 'key') await page.keyboard.press('m');
    else await (touch ? mark.tap() : mark.click());
    await page.waitForFunction(() => document.querySelector('[data-act="mark"]').textContent === 'Marked');
    await bar.waitFor({ state: 'hidden' });
    return words;
  };
  const p12 = await markOn(`${BOOK1}/p12`, 'p12', 20, 32, 'shot');
  const p10 = await markOn(`${BOOK1}/p10`, 'p10', 40, 52, 'key');
  const aes = await markOn(`${BOOK2}/p30`, 'p30', 10, 20, 'button');

  // A link-only page: its text is at the publisher's site, and there is nothing to mark.
  await page.goto(base + linkOnly);
  await page.locator('.sourcecard').waitFor();
  await page.waitForTimeout(800);
  const words = await page.evaluate(() => {
    const el = document.querySelector('.sourcecard [data-excerpt]:not([hidden])') || document.querySelector('.sourcecard h1');
    getSelection().selectAllChildren(el);
    return getSelection().toString().length;
  });
  await page.waitForTimeout(400);
  assert.ok(words > 3, 'selected something on the link-only page');
  assert.equal(await page.locator('[data-selpop]').isVisible(), false, 'no Mark on a link-only page');

  // Saved: by book, the latest book first; in a book, reading order.
  const shape = () => page.evaluate(() => [...document.querySelectorAll('.cl-book')].map((h) => [h.textContent, [...h.nextElementSibling.querySelectorAll('q')].map((q) => q.textContent)]));
  const want = [['An Optative Indicative? A Real Factual Past? Toward A Cognitive-Typological Approach to the Precative QatalAlexander Andrason', [aes]], ['Journal of Discourses, Volume 1', [p10, p12]]];
  await page.goto(base + '/collections');
  const marks = page.locator('.cl-marks li');
  await marks.first().waitFor();
  assert.deepEqual(await shape(), want);
  await page.screenshot({ path: `${out}/mark-saved-${name}.png`, fullPage: true });

  // Export, clear, import: the marks come back, in the same books and order.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = `${out}/export-${name}.json`;
  await download.saveAs(file);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).marks.length, 3);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.cl-empty').first().waitFor();
  assert.equal(await marks.count(), 0);
  await page.locator('[data-file]').setInputFiles(file);
  await page.locator('[data-io]', { hasText: 'Imported 0 links, 3 marks.' }).waitFor();
  assert.deepEqual(await shape(), want);

  // A mark goes back to its page with its words highlighted.
  const jod = page.locator('.cl-marks').nth(1).locator('li').first();
  const href = await jod.locator('a').getAttribute('href');
  await jod.locator('a').click();
  await page.locator('#p10 .hl').first().waitFor();

  // Remove.
  await page.goto(base + '/collections');
  await marks.first().locator('[data-do="unmark"]').click();
  assert.equal(await marks.count(), 2);
  assert.equal(await page.locator('.cl-book').count(), 1);

  assert.deepEqual(errors, []);
  console.log(`${name}: 3 marks in 2 books, grouped and in reading order; ${href}; export, clear, import, open, remove ok`);
  await context.close();
}
await browser.close();
