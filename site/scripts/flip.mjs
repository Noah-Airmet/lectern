// Page by page, the pages bar, the star and bookmarks, end to end in a real browser at desktop and
// phone width, as on the GSA reader: Page by page from View (More → Display on a desktop), kept on
// the device; turning with the arrow keys, the side buttons (desktop) and a swipe (phone), by a
// spread or a page; no fold with reduced motion; Mark and a quote's highlight page by page; the
// slider; the star into Favorites; Bookmark this page, its tick on the slider and its row in
// Contents → Bookmarks; on Saved, export, clear, import, open and remove; and a link-only page with
// no page pictures and nothing to mark. Saves screenshots along the way.
//   node scripts/flip.mjs <base> <outDir> [link-only reader path]
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const [base = 'http://localhost:4471', out = 'shots-flip', linkOnly = '/d/church/a-blessing-to-the-mission-a-blessing-to-the-mission/v1/b3'] = process.argv.slice(2);
const BOOK = '/d/jod/20/r1';   // 380 pages; page 1 alone, then 2–3…
const QUOTE = 'that we may meet in to attend to the worship of God';   // on p. 41
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

for (const [name, size, touch] of [['1440', { width: 1440, height: 900 }, false], ['390', { width: 390, height: 844 }, true]]) {
  const wide = name === '1440';
  const context = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const press = async (loc) => {
    const b = await loc.boundingBox();
    assert.ok(b, 'the control is on screen');
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  };
  const box = async () => (await page.locator('[data-pg]').textContent()).split(' / ')[0];
  const path = () => page.evaluate(() => location.pathname.split('/').pop());
  const shown = () => page.evaluate(() => [...document.querySelectorAll('.desk .sheet')].filter((s) => s.getBoundingClientRect().height > 0).map((s) => s.id));
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('lectern.saved') || '{}'));
  const settle = () => page.waitForFunction(() => !document.querySelector('.r-curl')).then(() => page.waitForTimeout(250));
  const open = async (anchor, q = '') => {
    await page.goto(`${base}${BOOK}/${anchor}${q}`);
    await page.locator(`#${anchor} [data-textlayer] span`).first().waitFor();
    await page.waitForTimeout(500);
  };
  const openView = async () => {
    if (touch) await press(page.locator('[data-viewbtn]'));
    else { await press(page.locator('[data-morebtn]')); await press(page.locator('[data-do="display"]')); }
    await page.locator('[data-pop="view"]').waitFor();
    await page.waitForTimeout(350);
  };
  // A finger across the page, as a phone sends it.
  const swipe = async (x0, x1, y) => {
    const cdp = await context.newCDPSession(page);
    const at = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await at('touchStart', x0);
    for (let i = 1; i <= 8; i++) { await at('touchMove', x0 + ((x1 - x0) * i) / 8); await page.waitForTimeout(16); }
    await at('touchEnd', x1);
  };

  // Page by page from View; the choice is kept on the device.
  await page.goto(base + '/');
  await page.evaluate(() => localStorage.clear());
  await open('p40');
  await openView();
  await press(page.locator('[data-flow="pages"]'));
  assert.equal(await page.locator('[data-flow="pages"]').getAttribute('aria-checked'), 'true');
  await page.screenshot({ path: `${out}/flip-view-${name}.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.ok(await page.locator('.reader.flow-pages').count(), 'page by page');
  assert.equal(await page.evaluate(() => localStorage.getItem('lectern.flow')), 'pages');
  assert.deepEqual(await shown(), wide ? ['p40', 'p41'] : ['p40']);
  assert.equal(await page.evaluate(() => scrollY), 0, 'the window does not scroll page by page');
  await page.screenshot({ path: `${out}/flip-pages-${name}.png` });

  // Turning: the arrow keys, then the side buttons on a desktop or a swipe on a phone.
  await page.keyboard.press('ArrowRight');
  await settle();
  assert.deepEqual([await box(), await path()], wide ? ['42–43', 'p42'] : ['41', 'p41']);
  assert.deepEqual(await shown(), wide ? ['p42', 'p43'] : ['p41']);
  await page.keyboard.press('ArrowLeft');
  await settle();
  assert.deepEqual([await box(), await path()], wide ? ['40–41', 'p40'] : ['40', 'p40']);
  if (wide) {
    await press(page.locator('[data-turn="1"]'));
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${out}/flip-turning-${name}.png` });
    await settle();
    assert.equal(await box(), '42–43');
    await press(page.locator('[data-turn="-1"]'));
    await settle();
    assert.equal(await box(), '40–41');
  } else {
    await swipe(330, 60, 420);
    await settle();
    assert.deepEqual([await box(), await path()], ['41', 'p41'], 'a swipe to the left turns on');
    await swipe(60, 330, 420);
    await settle();
    assert.deepEqual([await box(), await path()], ['40', 'p40'], 'a swipe to the right turns back');
  }

  // Kept across a reload; Home and End.
  await open('p40');
  assert.ok(await page.locator('.reader.flow-pages').count(), 'still page by page after a reload');
  await page.keyboard.press('End');
  await settle();
  assert.equal(await path(), 'p380');
  await page.keyboard.press('Home');
  await settle();
  assert.equal(await path(), 'p1');

  // Mark, page by page.
  await open(wide ? 'p40' : 'p41');
  await page.locator('#p41 [data-textlayer] span').nth(50).waitFor();
  await page.evaluate(() => {
    const spans = document.querySelectorAll('#p41 [data-textlayer] span');
    const range = document.createRange();
    range.setStart(spans[30].firstChild, 0);
    range.setEnd(spans[42].firstChild, spans[42].textContent.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const sel = page.locator('[data-selpop]');
  await sel.waitFor({ state: 'visible' });
  await press(sel.locator('[data-act="mark"]'));
  await page.waitForFunction(() => document.querySelector('[data-act="mark"]').textContent === 'Marked');
  assert.ok(JSON.stringify((await saved()).marks).includes('/p41'), 'the mark names p. 41');

  // A quote, page by page: its page is shown and the words lit.
  await page.goto(`${base}${BOOK}/p41?q=${encodeURIComponent(QUOTE)}`);
  await page.locator('#p41 .hl').first().waitFor();
  await page.locator('[data-qstatus] .state[data-state="verified"]').waitFor();
  assert.ok((await shown()).includes('p41'), 'the quoted page is the one shown');
  assert.equal(await path(), 'p41');
  await page.screenshot({ path: `${out}/flip-quote-${name}.png` });

  // Reduced motion: the page changes with no fold drawn.
  const still = await browser.newContext({ viewport: size, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce' });
  const sp = await still.newPage();
  await sp.goto(`${base}${BOOK}/p40`);
  await sp.evaluate(() => { localStorage.setItem('lectern.flow', 'pages'); });
  await sp.goto(`${base}${BOOK}/p40`);
  await sp.locator('#p40 [data-textlayer] span').first().waitFor();
  await sp.evaluate(() => { window.__curl = 0; new MutationObserver(() => { if (document.querySelector('.r-curl')) window.__curl++; }).observe(document.body, { childList: true, subtree: true }); });
  await sp.keyboard.press('ArrowRight');
  await sp.waitForTimeout(500);
  assert.equal(await sp.evaluate(() => window.__curl), 0, 'no fold with reduced motion');
  assert.equal(await sp.evaluate(() => location.pathname.split('/').pop()), wide ? 'p42' : 'p41');
  await still.close();

  // The slider: drag to page 120 and let go.
  await open('p40');
  const scrub = page.locator('[data-scrub]');
  if (!wide) assert.ok(await scrub.isVisible(), 'the bar slider on a phone by default');
  await scrub.evaluate((r) => { r.value = '120'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.locator('[data-scrubtag].on').waitFor();
  assert.match(await page.locator('[data-scrubtag]').textContent(), /^120/);
  await page.screenshot({ path: `${out}/flip-scrub-${name}.png` });
  await scrub.evaluate((r) => r.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
  assert.deepEqual([await box(), await path()], wide ? ['120–121', 'p120'] : ['120', 'p120']);

  // The star: Favorite, Favorited, and back.
  const star = page.locator('[data-star]');
  assert.equal(await star.getAttribute('aria-label'), 'Favorite');
  await press(star);
  await page.waitForFunction(() => document.querySelector('[data-star]').getAttribute('aria-pressed') === 'true');
  assert.equal(await star.getAttribute('aria-label'), 'Favorited');
  assert.equal((await saved()).lists.find((l) => l.id === 'fav').items[0].href, '/d/jod/20');
  await press(star);
  await page.waitForFunction(() => document.querySelector('[data-star]').getAttribute('aria-pressed') === 'false');
  assert.equal((await saved()).lists.find((l) => l.id === 'fav').items.length, 0);
  await press(star);
  await page.waitForFunction(() => document.querySelector('[data-star]').getAttribute('aria-pressed') === 'true');

  // Bookmark this page: the button beside the star, its tick on the slider, the row in Contents.
  const mark = page.locator('[data-bookmark]');
  assert.equal(await mark.getAttribute('aria-label'), 'Bookmark this page');
  await press(mark);
  await page.waitForFunction(() => document.querySelector('[data-bookmark]').getAttribute('aria-pressed') === 'true');
  assert.equal(await mark.getAttribute('aria-label'), 'Remove the bookmark');
  assert.deepEqual((await saved()).bookmarks.map((b) => b.href), ['/d/jod/20/r1/p120']);
  assert.equal(await page.locator('[data-ticks] i').count(), 1);
  await page.screenshot({ path: `${out}/flip-star-bookmark-${name}.png` });
  await press(page.locator('[data-rfoot] [data-toc]'));
  await page.locator('[data-panel="toc"]').waitFor();
  await page.waitForTimeout(500);   // the panel slides in
  await press(page.locator('[data-tab="marks"]'));
  await page.locator('[data-bmarks] li').first().waitFor();
  assert.match(await page.locator('[data-bmarks]').textContent(), /120/);
  await page.screenshot({ path: `${out}/flip-bookmarks-tab-${name}.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // The B key takes it off and puts it back; another page is not bookmarked.
  await page.keyboard.press('b');
  await page.waitForFunction(() => document.querySelector('[data-bookmark]').getAttribute('aria-pressed') === 'false');
  await page.keyboard.press('b');
  await page.waitForFunction(() => document.querySelector('[data-bookmark]').getAttribute('aria-pressed') === 'true');
  await open('p40');
  assert.equal(await mark.getAttribute('aria-pressed'), 'false');

  // Saved: the bookmark under its book; export, clear, import; open it; remove it.
  await page.goto(base + '/collections');
  const rows = page.locator('[data-bookmarks] .cl-bm li');
  await rows.first().waitFor();
  assert.match(await page.locator('[data-bookmarks]').textContent(), /Journal of Discourses, Volume 20/);
  await page.screenshot({ path: `${out}/flip-saved-${name}.png`, fullPage: true });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  const file = `${out}/flip-export-${name}.json`;
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.bookmarks.length, 1);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.cl-empty').first().waitFor();
  assert.equal(await rows.count(), 0);
  await page.locator('[data-file]').setInputFiles(file);
  await page.locator('[data-io]', { hasText: 'Imported 1 link, 1 bookmark, 1 mark.' }).waitFor();
  assert.equal(await rows.count(), 1);
  await rows.first().locator('a').click();
  await page.waitForURL(/\/p120$/);
  await page.locator('#p120 [data-textlayer] span').first().waitFor();
  assert.equal(await page.locator('[data-bookmark]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-star]').getAttribute('aria-pressed'), 'true');
  await page.goto(base + '/collections');
  await rows.first().locator('[data-do="unbookmark"]').click();
  assert.equal(await rows.count(), 0);
  assert.equal((await saved()).bookmarks.length, 0);

  // A link-only page stays link-only: no page pictures, no pages bar, no Mark.
  await page.goto(base + linkOnly);
  await page.locator('.sourcecard').waitFor();
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.sheet, .desk img, [data-scrub]').count(), 0);
  await page.evaluate(() => getSelection().selectAllChildren(document.querySelector('.sourcecard h1')));
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-selpop]').isVisible(), false, 'no Mark on a link-only page');
  await page.screenshot({ path: `${out}/flip-linkonly-${name}.png` });

  assert.deepEqual(errors, []);
  console.log(`${name}: page by page from View, kept; turns by ${wide ? 'a spread (keys, side buttons)' : 'a page (keys, swipe)'}; Home/End; Mark and a quote page by page; no fold with reduced motion; slider to 120; star on/off; bookmark add/B/remove, tick, Contents tab; Saved export/clear/import/open/remove; link-only stays link-only`);
  await context.close();
}
await browser.close();
