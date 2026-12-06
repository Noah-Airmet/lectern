// Mark, end to end in a real browser at phone and desktop width: select words in the reader,
// Mark them (the button and the M key), see them on Saved, export, clear, import, and follow a
// mark back to its page. A link-only page offers no Mark. Saves screenshots of the selection bar
// and the Saved page.
//   node scripts/marks.mjs <base> <outDir> [open reader path] [link-only reader path]
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [base = 'http://localhost:4412', out = 'shots-marks', open = '/d/jod/01/r1/p10', linkOnly = '/d/church/a-blessing-to-the-mission-a-blessing-to-the-mission/v1/b3'] = process.argv.slice(2);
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
  const unit = open.split('/').pop();

  await page.goto(base + open);
  await page.locator(`#${unit} [data-textlayer] span`).nth(60).waitFor();
  const first = await select(page, unit, 20, 34);
  const bar = page.locator('[data-selpop]');
  await bar.waitFor({ state: 'visible' });
  const mark = bar.locator('[data-act="mark"]');
  assert.equal(await mark.textContent(), 'Mark');
  if (touch) assert.ok(await bar.evaluate((b) => b.classList.contains('below')), 'with touch the bar sits under the selection');
  await page.screenshot({ path: `${out}/mark-select-${name}.png` });
  await (touch ? mark.tap() : mark.click());
  await page.waitForFunction(() => document.querySelector('[data-act="mark"]').textContent === 'Marked');
  await bar.waitFor({ state: 'hidden' });

  // The keyboard: select, press M.
  const second = await select(page, unit, 40, 52);
  await bar.waitFor({ state: 'visible' });
  await page.keyboard.press('m');
  await page.waitForFunction(() => document.querySelector('[data-act="mark"]').textContent === 'Marked');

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

  // Saved: newest first, quote lines with the citation and the link.
  await page.goto(base + '/collections');
  const marks = page.locator('.cl-marks li');
  await marks.first().waitFor();
  assert.equal(await marks.count(), 2);
  assert.equal(await marks.nth(0).locator('q').textContent(), second);
  assert.equal(await marks.nth(1).locator('q').textContent(), first);
  const credit = await marks.nth(0).locator('.sub').textContent();
  await page.screenshot({ path: `${out}/mark-saved-${name}.png`, fullPage: true });

  // Export, clear, import: the marks come back.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = `${out}/export-${name}.json`;
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.marks.length, 2);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.cl-empty').first().waitFor();
  assert.equal(await page.locator('.cl-marks li').count(), 0);
  await page.locator('[data-file]').setInputFiles(file);
  await page.locator('[data-io]', { hasText: 'Imported 0 links, 2 marks.' }).waitFor();
  assert.equal(await marks.count(), 2);
  assert.equal(await marks.nth(0).locator('q').textContent(), second);
  const href = await marks.nth(0).locator('a').getAttribute('href');

  // The mark goes back to its page with its words highlighted.
  await marks.nth(0).locator('a').click();
  await page.locator(`#${unit} .hl`).first().waitFor();
  assert.ok(await page.locator(`#${unit} .hl`).first().isVisible());

  // Remove.
  await page.goto(base + '/collections');
  await marks.nth(0).locator('[data-do="unmark"]').click();
  assert.equal(await marks.count(), 1);

  assert.deepEqual(errors, []);
  console.log(`${name}: marked “${first.slice(0, 40)}…” and “${second.slice(0, 40)}…”; ${credit}; ${href}; export, clear, import, open, remove ok`);
  await context.close();
}
await browser.close();
