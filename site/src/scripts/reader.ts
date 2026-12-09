// The reader. One static shell serves every /d/<ns>/<id>/<version>/<anchor> address (the host
// rewrites those paths to it; see site/README.md), and this script draws the document from the
// snapshot's static files: the card, then page images with a text layer (open PDFs), the text
// re-set in our template (open web documents), or the source card (documents read at source).
//
// The bars are the GSA reader's (gsa-dash/static/reader/reader.js in homelab): back on the left,
// the book in the middle, the star, the bookmark and at most two more tools on the right, the rest
// in More; for a book of pages a foot with Contents, the slider and the page. Both bars step aside
// while you read and come back when you scroll up, reach for an edge, tap the middle or press Esc.
import { KINDS, anchorLabel, citePath, outlineHtml, formatDate, hostOf, licenceName, placeLabel, shortLabel, sourceLink } from '../lib/cite';
import { API_BASE, DATA_BASE, mcpUrl } from '../lib/env';
import { creditOf, markOf, MARK_MAX } from '../lib/mark';
import { findQuote, highlightRects } from '../lib/quote';
import { LAYOUTS, cardSpread, pairOf, spreadFromLabel, step, turnTo, wantSpread, type Layout, type Spread } from '../lib/spread';
import { guessScan, printedOf, scrubAt, sheetWidth, typedNumber, zoomStep, type Fit } from '../lib/turn';
import { wireTurns } from './pageturn';
import type { DocumentCard, QuoteCheck, UnitText } from '../lib/types';

const icon = (name: string, small = false) => `<svg class="i${small ? ' i-sm' : ''}" aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const getJson = async <T>(url: string): Promise<T | null> => {
  try {
    const r = await fetch(url);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
};
const WINDOW = 150;   // paragraphs drawn either side of the target in a very long web document
const html = document.documentElement;
const coarse = matchMedia('(pointer: coarse)');
const narrow = () => innerWidth <= 720;   // the GSA reader's phone width
// The reader's settings, kept on the device as the GSA keeps its own: page tone, layout, reading
// (scroll or page by page), zoom, and on a phone whether the foot is a bar or a button.
const pref = {
  get: (key: string, fallback: string) => { try { return localStorage.getItem(`lectern.${key}`) ?? fallback; } catch { return fallback; } },
  set: (key: string, value: string) => { try { localStorage.setItem(`lectern.${key}`, value); } catch {} },
};
const TONES = ['paper', 'sepia', 'night'] as const;
html.dataset.tone = pref.get('tone', 'paper');
// The saved-things store (public/collect.js), not bundled: loaded at once, it paints the star and the bookmark.
type Collect = {
  isFavorite(href: string): boolean; toggleFavorite(item: { href: string; title: string; sub: string }): boolean;
  bookmarks(): { id: string; href: string; place: string; cite: string }[]; bookmarkAt(hrefs: string[]): { id: string; href: string } | null;
  addBookmark(b: { href: string; title: string; by: string; place: string }): unknown; removeBookmark(id: string): boolean;
  addMark(m: unknown): boolean; pick(button: HTMLElement): void;
};
const collect = () => import(/* @vite-ignore */ String('/collect.js')) as Promise<Collect>;

async function open(root: HTMLElement) {
  const m = /^\/d\/([a-z0-9-]+)\/([A-Za-z0-9._-]+)\/([vr]\d+)\/([pb])(\d+)(?:-[pb]?(\d+))?\/?$/.exec(location.pathname);
  if (!m) return missing(root, 'Not the address of a page or paragraph.');
  const [, ns, local, version, letter, first, last] = m;
  const docId = `${ns}:${local}`;
  const inline = document.getElementById('doc-card')?.textContent;
  let doc = inline ? (JSON.parse(inline) as DocumentCard) : await getJson<DocumentCard>(`${DATA_BASE}/docs/${ns}/${local}.json`);
  if (!doc) return missing(root, 'This document is not in the library.', '/library', 'Library');
  // The published card is the latest version's. An older version's comes from the server.
  if (doc.version !== version) doc = (await getJson<DocumentCard>(`${API_BASE}/api/doc/${ns}/${local}/${version}`)) ?? doc;
  const summary = doc.versions.find((v) => v.version === version);
  const record = citePath(docId);
  if (!summary) return missing(root, `There is no version ${version} of this document.`, record, doc.title);
  const count = doc.version === version ? doc.unit_count : 0;
  const n = Number(first);
  const kind = doc.version === version ? (doc.anchor_kind === 'page' ? 'p' : 'b') : letter;
  if (letter !== kind || n < 1 || (count && n > count)) {
    return missing(root, `There is no ${anchorLabel(letter + first)}. This version has ${count} ${kind === 'p' ? 'pages' : 'paragraphs'}.`, record, doc.title);
  }
  start(root, { doc, version, target: `${letter}${n}`, end: last ? `${letter}${last}` : null, count: count || n, open: summary.tier === 'open', licence: summary.licence });
}

function missing(root: HTMLElement, why: string, href = '/search', label = 'Search') {
  document.title = 'Not found · Lectern';
  root.innerHTML = `<div class="wrap"><header class="head"><h1 class="title">Not in the library</h1><p class="byline">${esc(why)}</p><p class="actions"><a class="btn btn-primary" href="${esc(href)}">${esc(label)}</a></p></header></div>`;
}

interface Opened { doc: DocumentCard; version: string; target: string; end: string | null; count: number; open: boolean; licence: string }

function start(root: HTMLElement, o: Opened) {
  const { doc, version, target, count } = o;
  const ref = `${doc.doc_id}/${version}`;
  const paged = target[0] === 'p';
  const n = Number(target.slice(1));
  const mode = !o.open ? 'source' : paged ? 'pages' : 'text';
  const params = new URLSearchParams(location.search);
  const quote = params.get('q')?.trim() || null;
  const endAnchor = o.end ?? params.get('end');
  const host = hostOf(doc.source_url);
  const short = shortLabel(doc);
  const outline = doc.version === version ? doc.outline : [];
  const textUrl = (anchor: string) => `${DATA_BASE}/text/${ref.replace(':', '/')}/${anchor}.json`;
  const image = (anchor: string, width: number) => `${DATA_BASE}/pages/${ref.replace(':', '/')}/${anchor}.${width}.webp`;
  const cache = new Map<string, Promise<UnitText | null>>();
  const known = new Map<string, UnitText>();
  const unit = (anchor: string) => {
    if (!cache.has(anchor)) cache.set(anchor, getJson<UnitText>(textUrl(anchor)).then((u) => { if (u) known.set(anchor, u); return u; }));
    return cache.get(anchor)!;
  };
  const what = paged ? 'page' : 'paragraph';
  const by = doc.authors.join(', ');
  const recordHref = citePath(doc.version === version ? doc.doc_id : ref);
  const searchHref = `/search?doc=${encodeURIComponent(doc.doc_id)}`;

  document.title = `${short}, ${placeLabel(target)} · Lectern`;
  root.dataset.mode = mode;
  root.innerHTML = `
    <header class="rbar" data-rbar>
      <div class="rbar-in">
        <div class="rz l"><a class="rib" href="${recordHref}" aria-label="Back to the record" title="Back to the record">${icon('back')}</a><span class="rbackto">Record</span></div>
        <div class="rplace"><b title="${esc(doc.title)}">${esc(doc.title)}</b>${by ? `<small>${esc(by)}</small>` : ''}</div>
        <div class="rz r">
          ${mode !== 'pages' ? `<span class="here" data-here>${esc(paged ? placeLabel(target) : anchorLabel(target))}${!paged && count ? ` / ${count}` : ''}</span>` : ''}
          ${mode !== 'pages' && outline.length ? `<button class="rib" type="button" data-toc aria-label="Contents" title="Contents (C)" aria-expanded="false">${icon('contents')}</button>` : ''}
          <button class="rib" type="button" data-star aria-pressed="false" aria-label="Favorite" title="Favorite">${icon('star')}</button>
          <button class="rib" type="button" data-bookmark aria-pressed="false" aria-label="Bookmark this ${what}" title="Bookmark this ${what} (B)" aria-keyshortcuts="B">${icon('bookmark')}</button>
          <a class="rib rsearch" href="${searchHref}" aria-label="Search in this book" title="Search in this book (/)">${icon('search')}</a>
          ${mode === 'pages' ? `<button class="rib rview" type="button" data-viewbtn aria-haspopup="dialog" aria-expanded="false"><span>View</span></button>` : ''}
          <button class="rib" type="button" data-morebtn aria-label="More" title="More" aria-haspopup="menu" aria-expanded="false">${icon('more')}</button>
        </div>
      </div>
      <p class="qstatus" data-qstatus hidden></p>
    </header>
    <div class="r-prog" data-prog aria-hidden="true"><i></i></div>
    <div data-body></div>
    ${mode === 'pages' ? `
    <footer class="rfoot" data-rfoot>
      <div class="rfl"><button class="rib" type="button" data-toc aria-label="Contents" title="Contents (C)" aria-expanded="false">${icon('contents')}</button></div>
      <div class="rscrub"><span class="rticks" data-ticks aria-hidden="true"></span><input type="range" data-scrub min="1" max="${count}" value="${n}" aria-label="Page" /><span class="rscrubtag" data-scrubtag aria-hidden="true"></span></div>
      <div class="rwhere"><span class="rsec" data-sec></span><button class="rpg" type="button" data-pg aria-haspopup="dialog" aria-expanded="false" title="Go to page (G)"></button></div>
    </footer>
    <button class="rfab rfrost" type="button" data-fab aria-expanded="false"></button>
    <button class="rturnb prev rfrost" type="button" data-turn="-1" aria-label="Previous page">${icon('back')}</button>
    <button class="rturnb next rfrost" type="button" data-turn="1" aria-label="Next page">${icon('forward')}</button>
    <div class="rtag rfrost" data-tag aria-hidden="true"></div>` : ''}
    <div class="rpop rmenu rfrost" data-pop="more" role="menu" aria-label="More" hidden>
      ${mode === 'pages' ? `<button type="button" role="menuitem" data-do="display">${icon('textsize')}Display<small data-tonename></small></button>` : ''}
      <button type="button" role="menuitem" data-do="bookmark" aria-pressed="false">${icon('bookmark')}<span>Bookmark this ${what}</span><small class="key">B</small></button>
      <button type="button" role="menuitem" data-do="collect">${icon('collections')}<span>Add to collection…</span></button>
      <a role="menuitem" class="rmsearch" href="${searchHref}">${icon('search')}<span>Search in this book</span></a>
      <hr />
      <button type="button" role="menuitem" data-do="link">${icon('link')}<span>Copy link to this ${what}</span></button>
      <button type="button" role="menuitem" data-do="cite">${icon('copy')}<span>Copy citation</span></button>
      ${host === location.host ? `<a role="menuitem" href="${esc(DATA_BASE)}/files/${esc(ref.replace(':', '/'))}/source.pdf" download data-source>${icon('download')}<span>Download</span></a>` : `<a role="menuitem" href="${esc(sourceLink(doc.source_url, target, paged))}" rel="noopener" data-source>${icon('external')}<span>Source: ${esc(host)}</span></a>`}
      <button type="button" role="menuitem" data-do="full" hidden>${icon('fullscreen')}<span>Full screen</span><small class="key">F</small></button>
    </div>
    ${mode === 'pages' ? `
    <div class="rpop rfrost" data-pop="view" role="dialog" aria-label="View" hidden>
      <div class="vrow"><span class="vlabel">Page</span><div class="tones" role="radiogroup" aria-label="Page tone">
        <button class="tone paper" type="button" role="radio" data-tone="paper" aria-checked="false"><i></i><span><span class="wide-only">Paper</span><span class="phone-only">Light</span></span></button>
        <button class="tone sepia" type="button" role="radio" data-tone="sepia" aria-checked="false"><i></i><span>Sepia</span></button>
        <button class="tone night" type="button" role="radio" data-tone="night" aria-checked="false"><i></i><span><span class="wide-only">Night</span><span class="phone-only">Dark</span></span></button>
      </div></div>
      <div class="vrow vlayout"><span class="vlabel">Layout</span><div class="tiles" role="radiogroup" aria-label="Layout">
        <button class="tile" type="button" role="radio" data-layout="single" aria-checked="false"><i>${icon('layout-single')}</i><span>Single</span></button>
        <button class="tile" type="button" role="radio" data-layout="double" aria-checked="false" aria-keyshortcuts="2"><i>${icon('layout-double')}</i><span>Two pages</span></button>
        <button class="tile" type="button" role="radio" data-layout="auto" aria-checked="false"><i>${icon('layout-auto')}</i><span>Auto</span></button>
      </div></div>
      <div class="vrow"><span class="vlabel">Reading</span><div class="tiles two" role="radiogroup" aria-label="Reading">
        <button class="tile" type="button" role="radio" data-flow="scroll" aria-checked="false"><i>${icon('flow-scroll')}</i><span>Scroll</span></button>
        <button class="tile" type="button" role="radio" data-flow="pages" aria-checked="false"><i>${icon('flow-pages')}</i><span>Page by page</span></button>
      </div></div>
      <div class="vrow vscrub"><span class="vlabel">Scrubber</span><div class="seg" role="radiogroup" aria-label="Scrubber">
        <button type="button" role="radio" data-scrubpref="bar" aria-checked="false">Bar</button><button type="button" role="radio" data-scrubpref="button" aria-checked="false">Button</button>
      </div></div>
      <div class="vrow"><span class="vlabel">Zoom</span><div class="zoom">
        <button class="rib" type="button" data-zoom="-1" aria-label="Zoom out">−</button>
        <div class="seg" role="radiogroup" aria-label="Fit"><button type="button" role="radio" data-fit="width" aria-checked="false">Width</button><button type="button" role="radio" data-fit="page" aria-checked="false">Page</button></div>
        <button class="rib" type="button" data-zoom="1" aria-label="Zoom in">+</button>
        <span class="zval" data-zval></span>
      </div></div>
    </div>
    <div class="rpop rgoto rfrost" data-pop="goto" role="dialog" aria-label="Go to page" hidden>
      <form class="gform" data-gform autocomplete="off">
        <input type="text" inputmode="numeric" enterkeyhint="go" spellcheck="false" autocapitalize="off" placeholder="Page" aria-label="Page" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="goto-list" data-gq />
        <button class="gfill" type="submit" data-ggo disabled>Go</button>
      </form>
      <div class="glist" id="goto-list" role="listbox" aria-label="Pages" data-glist></div>
      <p class="ghint" data-ghint aria-live="polite"></p>
    </div>` : ''}
    <aside class="rpanel rfrost" data-panel="toc" aria-label="Contents" hidden>
      <div class="phead">
        <div class="seg" role="tablist" data-tabs>
          <button type="button" role="tab" data-tab="toc">Contents</button>
          ${mode === 'pages' ? '<button type="button" role="tab" data-tab="pages">Pages</button>' : ''}
          <button type="button" role="tab" data-tab="marks">Bookmarks</button>
        </div>
        <b data-ptitle hidden></b>
        <button class="rib" type="button" data-close aria-label="Close">${icon('close')}</button>
      </div>
      <div class="pbody"><ol class="outline" data-outline>${outlineHtml(outline)}</ol><div class="thumbs" data-thumbs hidden></div><ol class="bmarks" data-bmarks hidden></ol></div>
    </aside>
    <div class="rscrim" data-scrim></div>
    <div class="selpop" data-selpop hidden role="toolbar" aria-label="Selection">
      <button data-act="mark" aria-keyshortcuts="M" title="Mark: keep these words on the Saved page (M)">Mark</button><button data-act="quote">Copy quote</button><button data-act="link">Copy link</button><button data-act="check">Check</button>
    </div>`;
  const body = root.querySelector<HTMLElement>('[data-body]')!;
  const status = root.querySelector<HTMLElement>('[data-qstatus]')!;
  const bar = root.querySelector<HTMLElement>('[data-rbar]')!;
  const prog = root.querySelector<HTMLElement>('[data-prog]')!;
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => root.querySelector<T>(s);
  const $$ = <T extends HTMLElement = HTMLElement>(s: string) => [...root.querySelectorAll<T>(s)];
  const say = (state: 'verified' | 'rejected', words: string, extra = '') => {
    status.hidden = false;
    status.innerHTML = `<span class="state" data-state="${state}">${esc(words)}</span><q></q>${extra}`;
    status.querySelector('q')!.textContent = quote!.length > 140 ? quote!.slice(0, 140) + '…' : quote!;
  };
  const checkLink = () => `<a class="link" href="/check?text=${encodeURIComponent(`"${quote}" (${ref}/${target})`)}">Check</a>`;
  // The top bar's height (it grows with a quote's verdict) sets where the pages start.
  new ResizeObserver(() => html.style.setProperty('--rtop', `${bar.offsetHeight}px`)).observe(bar);
  html.style.setProperty('--rtop', `${bar.offsetHeight}px`);

  // ---- the bars come and go: they leave when you start reading and come back when you scroll up,
  // reach for an edge with the mouse, tap the middle of the page, press Esc or open anything from them.
  let quietUntil = 0;
  const quiet = (ms = 900) => { quietUntil = Date.now() + ms; };   // a jump we made scrolls too; that isn't the reader scrolling away
  const anyOpen = () => $$('.rpop:not([hidden]), .rpanel:not([hidden])').length > 0;
  const chrome = (show: boolean) => {
    if (!show && anyOpen()) return;
    root.classList.toggle('chrome-off', !show);
    if (!show) scrubCard(false);
  };
  const toggleChrome = () => chrome(root.classList.contains('chrome-off'));
  const scrubCard = (on: boolean) => {
    root.classList.toggle('scrub-open', on);
    $('[data-fab]')?.setAttribute('aria-expanded', String(on));
  };
  {
    let lastY = scrollY, touched = 0;
    for (const t of ['wheel', 'touchmove', 'keydown', 'pointerdown']) addEventListener(t, () => { touched = Date.now(); }, { passive: true, capture: true });
    addEventListener('scroll', () => {
      const y = scrollY, dy = y - lastY;
      if (Math.abs(dy) < 6) return;
      if (Date.now() < quietUntil || Date.now() - touched > 1200) { lastY = y; return; }
      if (dy > 0 && y > 120) chrome(false);
      else if (dy < -30) chrome(true);
      lastY = y;
    }, { passive: true });
    addEventListener('mousemove', (e) => { if (!coarse.matches && (e.clientY < 72 || e.clientY > innerHeight - 72)) chrome(true); }, { passive: true });
  }

  // ---- popovers and panels. On a phone each is a sheet from the bottom that a drag down sends away.
  let closing = 0;
  const showLayer = (el: HTMLElement, btn?: HTMLElement | null) => {
    clearTimeout(closing);
    $$('.rpop, .rpanel').forEach((p) => { p.classList.remove('out'); p.style.removeProperty('transform'); });
    el.hidden = false;
    btn?.setAttribute('aria-expanded', 'true');
    root.classList.add('sheet-open');
    chrome(true);
  };
  const closeAll = (instant = false) => {
    const open = $$('.rpop:not([hidden]), .rpanel:not([hidden])');
    if (open.some((p) => p.contains(document.activeElement))) (document.activeElement as HTMLElement).blur();
    $$('[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    root.classList.remove('sheet-open', 'panel-open');
    const done = () => { open.forEach((p) => { p.hidden = true; p.classList.remove('out'); p.style.removeProperty('transform'); }); closing = 0; };
    if (instant || !narrow() || !open.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    open.forEach((p) => { p.style.removeProperty('transform'); p.classList.add('out'); });
    closing = window.setTimeout(done, 300);
  };
  const openPop = (name: string, btn?: HTMLElement | null) => {
    const pop = $(`[data-pop="${name}"]`)!;
    const was = !pop.hidden && !pop.classList.contains('out');
    closeAll(!was);
    if (!was) showLayer(pop, btn);
    return !was;
  };
  $$('.rpop, .rpanel').forEach((sheet) => {
    const grab = document.createElement('div');
    grab.className = 'grab';
    grab.setAttribute('aria-hidden', 'true');
    sheet.prepend(grab);
    let y0: number | null = null, t0 = 0, dy = 0, dragging = false;
    sheet.addEventListener('touchstart', (e) => {
      y0 = null;
      if (!narrow() || e.touches.length !== 1) return;
      const list = (e.target as Element).closest('.pbody');
      if (list && list.scrollTop > 0) return;
      y0 = e.touches[0].clientY; t0 = Date.now(); dy = 0; dragging = false;
    }, { passive: true });
    sheet.addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      const d = e.touches[0].clientY - y0;
      if (!dragging) {
        if (d > 8) { dragging = true; sheet.classList.add('dragging'); (document.activeElement as HTMLElement)?.blur?.(); }
        else if (d < -8) { y0 = null; return; }
        else return;
      }
      e.preventDefault();
      dy = d > 0 ? d : d / 5;   // past the top it resists, like a rubber band
      sheet.style.transform = `translateY(${dy}px)`;
    }, { passive: false });
    const end = () => {
      if (!dragging) { y0 = null; return; }
      const v = dy / Math.max(1, Date.now() - t0);
      sheet.classList.remove('dragging');
      y0 = null; dragging = false;
      if (dy > 110 || (v > 0.5 && dy > 30)) requestAnimationFrame(() => closeAll());
      else sheet.style.removeProperty('transform');
    };
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
  });
  $('[data-scrim]')!.addEventListener('click', () => closeAll());
  $$('[data-close]').forEach((b) => b.addEventListener('click', () => closeAll()));
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Element;
    if (t.closest('.rpop, .rpanel, .rbar, .rfoot, .cl-pop')) return;
    if ($$('.rpop:not([hidden])').length) closeAll();
  }, true);
  document.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('.rfoot, .rfab, .rpop, .rpanel')) scrubCard(false); }, true);
  $('[data-morebtn]')!.addEventListener('click', (e) => openPop('more', e.currentTarget as HTMLElement));

  // ---- the star: this book in Favorites, one press (Saved, on this device); the bookmark: this page
  const star = $('[data-star]')!;
  const bookItem = { href: citePath(doc.doc_id), title: doc.title, sub: by };
  const paintStar = (on: boolean) => {
    star.setAttribute('aria-pressed', String(on));
    star.setAttribute('aria-label', on ? 'Favorited' : 'Favorite');
    star.title = on ? 'Favorited' : 'Favorite';
  };
  const bmButtons = $$('[data-bookmark], [data-do="bookmark"]');
  // The place a bookmark is for: the page (or both pages of a spread) or paragraph you are on.
  let placeHere = (): { anchors: string[]; anchor: string; label: string } => ({ anchors: [target], anchor: target, label: paged ? placeLabel(target) : anchorLabel(target) });
  const bmHref = (anchor: string) => citePath(`${ref}/${anchor}`);
  let paintBookmarks = () => {};
  const paintBookmark = () => collect().then((c) => {
    const here = placeHere();
    const on = !!c.bookmarkAt(here.anchors.map(bmHref));
    for (const b of bmButtons) {
      b.setAttribute('aria-pressed', String(on));
      const words = on ? 'Remove the bookmark' : `Bookmark this ${what}`;
      if (b.dataset.do) b.querySelector('span')!.textContent = words;
      else { b.setAttribute('aria-label', words); b.title = `${words} (B)`; }
    }
    paintBookmarks();
  });
  const toggleBookmark = () => collect().then((c) => {
    const here = placeHere();
    const on = c.bookmarkAt(here.anchors.map(bmHref));
    if (on) c.removeBookmark(on.id);
    else c.addBookmark({ href: bmHref(here.anchor), title: doc.title, by, place: here.label });
    chrome(true);
    return paintBookmark();
  });
  collect().then((c) => paintStar(c.isFavorite(bookItem.href))).catch(() => {});
  star.addEventListener('click', () => collect().then((c) => paintStar(c.toggleFavorite(bookItem))));
  $('[data-bookmark]')!.addEventListener('click', () => toggleBookmark());
  addEventListener('storage', (e) => {
    if (e.key !== 'lectern.saved') return;
    collect().then((c) => paintStar(c.isFavorite(bookItem.href)));
    paintBookmark();
  });

  // What the reader's keys do beyond the page itself; the page mode fills in its own.
  const keys: { turn?: (dir: 1 | -1, held?: boolean) => void; goto?: () => void; two?: () => void; tone?: () => void; first?: () => void; last?: () => void } = {};

  // ---- the Contents panel: the outline, the pages (page mode) and this book's bookmarks
  const panel = $('[data-panel="toc"]')!;
  const tabs = $$('[data-tab]');
  const bmList = $('[data-bmarks]')!;
  const thisBook = (href: string) => href.startsWith(citePath(`${ref}/`));
  // The section a page falls in, from the outline.
  const sections = outline.filter((i) => i.anchor[0] === target[0]).map((i) => ({ at: Number(i.anchor.slice(1)), title: i.title, anchor: i.anchor }));
  const sectionAt = (k: number) => sections.reduce<(typeof sections)[number] | null>((best, s) => (s.at <= k && (!best || s.at >= best.at) ? s : best), null);
  let jump = (anchor: string) => { location.href = citePath(`${ref}/${anchor}`); };
  let buildThumbs = () => {};
  let markThumb = () => {};
  let paintTicks = (_: string[]) => {};
  let sectionLine = (_: number) => {};
  const showTab = (tab: string) => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('[data-outline]')!.hidden = tab !== 'toc';
    $('[data-thumbs]')!.hidden = tab !== 'pages';
    bmList.hidden = tab !== 'marks';
    if (tab === 'pages') { buildThumbs(); $('[data-thumbs] .on')?.scrollIntoView({ block: 'center' }); }
    if (tab === 'toc') $('[data-outline] .on')?.scrollIntoView({ block: 'center' });
  };
  // Tabs only when there is more than one thing to show; alone, the panel is titled.
  paintBookmarks = () => collect().then((c) => {
    const mine = c.bookmarks().filter((b) => thisBook(b.href)).sort((a, b) => Number(a.href.split('/').pop()!.slice(1)) - Number(b.href.split('/').pop()!.slice(1)));
    bmList.innerHTML = mine.map((b) => `<li><button type="button" class="bmk" data-to="${esc(b.href.split('/').pop()!)}"><b>${esc(b.place)}</b>${sectionAt(Number(b.href.split('/').pop()!.slice(1))) ? `<span>${esc(sectionAt(Number(b.href.split('/').pop()!.slice(1)))!.title)}</span>` : ''}</button><button class="rib" type="button" data-x="${esc(b.id)}" aria-label="Remove the bookmark">${icon('close')}</button></li>`).join('');
    const have = { toc: outline.length > 0, pages: mode === 'pages', marks: mine.length > 0 };
    tabs.forEach((b) => (b.hidden = !have[b.dataset.tab as keyof typeof have]));
    const shown = tabs.filter((b) => !b.hidden);
    $('[data-tabs]')!.hidden = shown.length < 2;
    const title = $('[data-ptitle]')!;
    title.hidden = shown.length > 1;
    title.textContent = shown[0]?.textContent ?? 'Contents';
    if (!bmList.hidden && !mine.length) showTab(have.toc ? 'toc' : 'pages');
    paintTicks(mine.map((b) => b.href.split('/').pop()!));
  });
  bmList.addEventListener('click', (e) => {
    const x = (e.target as Element).closest<HTMLElement>('[data-x]'), to = (e.target as Element).closest<HTMLElement>('[data-to]');
    if (x) collect().then((c) => { c.removeBookmark(x.dataset.x!); paintBookmark(); });
    else if (to) { jump(to.dataset.to!); if (narrow()) closeAll(); }
  });
  tabs.forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab!)));
  const openPanel = (btn?: HTMLElement | null) => {
    const was = !panel.hidden && !panel.classList.contains('out');
    closeAll(!was);
    if (was) return;
    showLayer(panel, btn);
    root.classList.add('panel-open');
    const first = tabs.find((b) => !b.hidden && b.dataset.tab !== 'marks') ?? tabs.find((b) => !b.hidden);
    showTab(first?.dataset.tab ?? 'toc');
  };
  $$('[data-toc]').forEach((b) => b.addEventListener('click', () => openPanel(b)));
  root.querySelectorAll<HTMLAnchorElement>('[data-jump]').forEach((a) =>
    a.addEventListener('click', (event) => {
      event.preventDefault();
      jump(a.dataset.jump!);
      if (narrow()) closeAll();
    }),
  );
  void paintBookmark();

  // ---- pages: images with a text layer on demand, the highlight, the foot and the page turn
  if (mode === 'pages') {
    // One page at a time, or two the way the book is bound (lib/spread.ts); scrolled, or page by page.
    // Each choice is kept on the device.
    let layout = pref.get('layout', 'auto') as Layout;
    if (!LAYOUTS.includes(layout)) layout = 'auto';
    let flow: 'scroll' | 'pages' = pref.get('flow', 'scroll') === 'pages' ? 'pages' : 'scroll';
    let fit = pref.get('fit', 'auto') as Fit;
    if (!['auto', 'width', 'page', 'custom'].includes(fit)) fit = 'auto';
    let scale = Math.min(5, Math.max(0.25, Number(pref.get('zoom', '1')) || 1));
    let pairing: Spread = cardSpread(doc.spread) ?? 'even';
    let two = wantSpread(layout, innerWidth, innerHeight, count);
    root.classList.toggle('flow-pages', flow === 'pages');
    root.classList.toggle('scrub-button', pref.get('scrub', 'bar') === 'button');
    body.className = two ? 'desk two' : 'desk';
    body.innerHTML = `<div class="sheet-pad" aria-hidden="true"${two && pairing === 'even' ? '' : ' hidden'}></div>` + Array.from({ length: count }, (_, i) => {
      const a = `p${i + 1}`;
      const near = Math.abs(i + 1 - n) <= (two ? 2 : 1);
      return `<figure class="sheet" id="${a}" data-unit="${a}"><img src="${image(a, 800)}" srcset="${image(a, 800)} 800w, ${image(a, 1600)} 1600w" sizes="(max-width: 900px) 100vw, 860px" alt="${esc(doc.title)}, ${placeLabel(a)}" loading="${near ? 'eager' : 'lazy'}" decoding="async"${a === target ? ' fetchpriority="high"' : ''} /><div class="textlayer" data-textlayer></div></figure>`;
    }).join('');
    const pad = body.querySelector<HTMLElement>('.sheet-pad')!;
    const sheets = [...body.querySelectorAll<HTMLElement>('.sheet')];
    sheets.forEach((sheet) => sheet.querySelector('img')!.addEventListener('error', () => {
      sheet.classList.add('noimg');
      delete sheet.querySelector<HTMLElement>('[data-textlayer]')!.dataset.done;
      layer(sheet);
    }, { once: true }));
    const measure = document.createElement('canvas').getContext('2d')!;
    measure.font = `100px ${getComputedStyle(document.documentElement).getPropertyValue('--sans')}`;
    const shape = (sheet: HTMLElement, page: UnitText) => { if (page.width && page.height) sheet.style.aspectRatio = `${page.width}/${page.height}`; };

    const layer = async (sheet: HTMLElement) => {
      const holder = sheet.querySelector<HTMLElement>('[data-textlayer]')!;
      if (holder.dataset.done) return;
      holder.dataset.done = '1';
      const page = await unit(sheet.dataset.unit!);
      if (page) {
        sheet.dataset.label = placeLabel(page.anchor, page.anchor_label);
        sheet.querySelector('img')!.alt = `${doc.title}, ${sheet.dataset.label}`;
      }
      // No picture of the page: show its text instead.
      if (sheet.classList.contains('noimg')) {
        holder.innerHTML = page?.text ? `<p class="plain">${esc(page.text)}</p>` : '';
        return;
      }
      if (!page?.words || !page.text || !page.width || !page.height) return;
      shape(sheet, page);
      const parts: string[] = [];
      page.words.forEach(([s, e, x0, y0, x1, y1], i) => {
        const next = page.words![i + 1]?.[0] ?? page.text!.length;
        const word = page.text!.slice(s, e);
        const size = ((y1 - y0) / page.width!) * 100 * 0.86;
        const natural = (measure.measureText(word).width / 100) * size;
        const scaleX = natural ? (((x1 - x0) / page.width!) * 100) / natural : 1;
        const text = esc(word + page.text!.slice(e, next).replace(/-?\n/, (m) => (m === '\n' ? ' ' : m)));
        parts.push(`<span style="left:${((x0 / page.width!) * 100).toFixed(3)}%;top:${((y0 / page.height!) * 100).toFixed(3)}%;font-size:${size.toFixed(3)}cqw;transform:scaleX(${scaleX.toFixed(4)})">${text}</span>`);
      });
      holder.innerHTML = parts.join('');
    };

    // ---- size: how wide a page is drawn, from the room between the bars, the layout, the reading and the zoom
    let pageW = 612, pageH = 792;   // the cited page's size in points, until it arrives
    const ratioOf = (k: number) => { const u = known.get(`p${k}`); return u?.width && u.height ? u.width / u.height : pageW / pageH; };
    const BAR = 58;
    let sw = 0;
    const size = () => {
      const foot = narrow() && root.classList.contains('scrub-button') && flow === 'scroll' ? 0 : BAR;
      const gut = narrow() ? 20 : 24;
      sw = sheetWidth({
        roomW: html.clientWidth - 2 * gut, roomH: innerHeight - BAR - foot, gap: 10, two, ratio: pageW / pageH,
        natural: (pageW * 4) / 3, fit, scale, pages: flow === 'pages', narrow: narrow(),
      });
      root.style.setProperty('--sw', `${sw}px`);
      root.style.setProperty('--gut', `${gut}px`);
      const sizes = `${Math.ceil(sw)}px`;
      if (sheets[0].querySelector('img')!.sizes !== sizes) sheets.forEach((s) => (s.querySelector('img')!.sizes = sizes));
      const zval = $('[data-zval]');
      if (zval) zval.textContent = `${Math.round((sw / ((pageW * 4) / 3)) * 100)}%`;
    };

    // ---- where you are
    let settled = false;
    let currentPage = target;
    let at = n;   // the page you are on: the cited one, then the one you turn, scroll or jump to
    const shown = (k: number) => (two ? pairOf(k, pairing, count) : ([k, 0] as [number, number]));
    // Two pages side by side report the left one, or the cited page when it is one of them.
    const reported = (anchor: string) => {
      const pair = shown(Number(anchor.slice(1)));
      return pair.includes(n) ? target : `p${pair[0]}`;
    };
    // A page's printed number, when its label says it differs from the scan number ("p. 331 (PDF p. 361)").
    const printedLabel = (k: number) => { const l = known.get(`p${k}`)?.anchor_label; return l?.includes(' (PDF p. ') ? String(printedOf(l)) : ''; };
    const source = root.querySelector<HTMLAnchorElement>('[data-source]')!;
    const pg = $('[data-pg]')!, fab = $('[data-fab]')!, scrub = $<HTMLInputElement>('[data-scrub]')!, tag = $('[data-tag]')!;
    let scrubbing = false, lastShown = 0, tagT = 0;
    // The page, as on the GSA: "p. 331 · 361 / 1498" (printed, then scan), "40–41 / 380" in a spread.
    const paintPage = () => {
      const [a, b] = shown(at), la = printedLabel(a), lb = b ? printedLabel(b) : '';
      const idx = b ? `${a}–${b}` : `${a}`, lab = b ? (la && lb ? `${la}–${lb}` : la || lb) : la;
      // The accessible names open with the visible text (WCAG 2.5.3, label in name).
      pg.textContent = lab ? `p. ${lab} · ${idx} / ${count}` : `${idx} / ${count}`;
      pg.setAttribute('aria-label', `${pg.textContent}. Go to page`);
      fab.textContent = lab ? `p. ${lab}` : `${idx} / ${count}`;
      fab.setAttribute('aria-label', `${fab.textContent}. Contents and the scrubber`);
      if (!scrubbing) scrub.value = String(at);
      scrub.style.setProperty('--fill', `${scrubAt(at, count).toFixed(2)}%`);
      prog.querySelector('i')!.style.width = `${((at / count) * 100).toFixed(2)}%`;
      const sec = sectionAt(at);
      const secEl = $('[data-sec]')!; secEl.textContent = sec?.title ?? ''; secEl.title = sec?.title ?? '';
      root.querySelectorAll('[data-outline] a.on').forEach((x) => x.classList.remove('on'));
      if (sec) root.querySelector(`[data-outline] a[data-jump="${sec.anchor}"]`)?.classList.add('on');
      markThumb();
      if (root.classList.contains('chrome-off') && lastShown && at !== lastShown) {
        tag.textContent = la ? `p. ${la}` : `${at} / ${count}`;
        tag.classList.add('on');
        clearTimeout(tagT);
        tagT = window.setTimeout(() => tag.classList.remove('on'), 1100);
      }
      lastShown = at;
    };
    const onPage = async (anchor: string) => {
      currentPage = anchor;
      const pair = shown(at);
      paintPage();
      void paintBookmark();
      if (host !== location.host) source.href = sourceLink(doc.source_url, anchor, true);
      history.replaceState(null, '', citePath(`${ref}/${anchor}`) + (anchor === target ? location.search : ''));
      const pages = await Promise.all(pair.map((p) => (p ? unit(`p${p}`) : null)));
      if (currentPage !== anchor) return;
      paintPage();
      document.title = `${short}, ${placeLabel(anchor, pages[pair.indexOf(Number(anchor.slice(1)))]?.anchor_label)} · Lectern`;
    };
    placeHere = () => {
      const pair = shown(at).filter(Boolean);
      return { anchors: pair.map((p) => `p${p}`), anchor: currentPage, label: known.get(currentPage)?.anchor_label ?? anchorLabel(currentPage) };
    };

    // Page by page: only the page (or the two) you are on is drawn, fitted between the bars.
    const present = (k: number) => {
      const pair = shown(k);
      at = pair[0] || k;
      if (pair.includes(n)) at = n;
      const on = new Set(pair.filter(Boolean));
      sheets.forEach((s, i) => s.classList.toggle('on', on.has(i + 1)));
      pad.classList.toggle('on', two && pairing === 'even' && pair[0] === 1 && !pair[1]);
      for (const p of on) layer(sheets[p - 1]);
      // the pages either side are fetched now, so a turn shows them at once
      for (let p = Math.max(1, pair[0] - 2); p <= Math.min(count, (pair[1] || pair[0]) + 2); p++) sheets[p - 1].querySelector('img')!.loading = 'eager';
      body.scrollTo(0, 0);
      void onPage(reported(`p${k}`));
    };
    const go = (anchor: string, record = false) => {
      quiet();
      const k = Number(anchor.slice(1));
      if (flow === 'pages') return present(k);
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
      if (record) {
        at = shown(k)[0] || k;
        if (shown(k).includes(n)) at = n;
        void onPage(reported(anchor));
      }
    };
    jump = (anchor) => go(anchor, true);
    const here = new IntersectionObserver(
      (entries) => {
        if (flow !== 'scroll' || !settled) return;
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)[0];
        if (!top) return;
        const anchor = reported((top.target as HTMLElement).dataset.unit!);
        const k = Number((top.target as HTMLElement).dataset.unit!.slice(1));
        at = shown(k).includes(n) ? n : shown(k)[0] || k;
        if (currentPage !== anchor || lastShown !== at) void onPage(anchor);
      },
      { rootMargin: '-25% 0px -70% 0px' },
    );

    // ---- the page turn (scripts/pageturn.ts)
    const turns = wireTurns({
      on: () => flow === 'pages',
      band: body,
      pages: () => shown(at).filter(Boolean),
      next: (dir) => turnTo(at, dir, two ? pairing : null, count),
      sheet: (k) => sheets[k - 1] ?? null,
      ratio: ratioOf,
      go: (k) => present(k),
      toggleChrome,
    });
    // Turn by a page, or by a spread: the side buttons, the keys, the slider's neighbours.
    const turn = (dir: 1 | -1, held = false) => {
      const k = step(at, dir, two ? pairing : null, count);
      if (flow === 'pages') {
        if (held) return go(`p${k}`, true);   // a held key flips straight through
        return void turns.turnPage(dir);
      }
      go(`p${k}`, true);
    };
    $$('[data-turn]').forEach((b) => b.addEventListener('click', () => turn(Number(b.dataset.turn) as 1 | -1)));

    // ---- the slider: drag to see where you'd land, let go to go there
    const scrubTag = $('[data-scrubtag]')!;
    let tagFetch = 0;
    const paintScrubTag = (k: number) => {
      const lab = printedLabel(k);
      const sec = sectionAt(k)?.title;
      scrubTag.innerHTML = `<b>${esc(lab ? `p. ${lab}` : `${k}`)}</b>${sec ? `<span>${esc(sec)}</span>` : ''}`;
      scrubTag.classList.add('on');
      scrubTag.style.setProperty('--x', `${scrubAt(k, count).toFixed(2)}%`);
      scrub.style.setProperty('--fill', `${scrubAt(k, count).toFixed(2)}%`);
      clearTimeout(tagFetch);
      if (!known.has(`p${k}`)) tagFetch = window.setTimeout(() => unit(`p${k}`).then(() => { if (scrubbing && Number(scrub.value) === k) paintScrubTag(k); }), 160);
    };
    scrub.addEventListener('input', () => { scrubbing = true; paintScrubTag(Number(scrub.value)); });
    scrub.addEventListener('change', () => { scrubbing = false; scrubTag.classList.remove('on'); go(`p${scrub.value}`, true); });
    scrub.addEventListener('pointerup', () => { if (scrubbing) scrub.dispatchEvent(new Event('change')); });
    const ticks = $('[data-ticks]')!;
    paintTicks = (anchors) => {
      ticks.replaceChildren(...anchors.map((a) => {
        const i = document.createElement('i');
        i.style.setProperty('--x', `${scrubAt(Number(a.slice(1)), count).toFixed(2)}%`);
        return i;
      }));
    };
    fab.addEventListener('click', () => scrubCard(true));

    // ---- go to a page. Books are cited by their printed page numbers, which rarely match the scan's
    // (a cover and roman-numbered front matter come first), so what you type is tried as a printed
    // number first, then as a scan page; both show where they land, and Enter takes the highlighted one.
    const gq = $<HTMLInputElement>('[data-gq]')!, glist = $('[data-glist]')!, ghint = $('[data-ghint]')!, ggo = $<HTMLButtonElement>('[data-ggo]')!;
    let matches: { n: number; printed: boolean }[] = [], active = 0;
    const printedBook = () => [...known.values()].some((u) => u.anchor_label?.includes(' (PDF p. '));
    const range = () => (printedBook() ? `A printed page number, or PDF page 1–${count}` : `1–${count}`);
    const paintGoto = () => {
      const typed = typedNumber(gq.value);
      matches = [];
      if (typed) {
        const ref = [...known.values()].map((u) => ({ scan: Number(u.anchor.slice(1)), printed: printedOf(u.anchor_label) })).filter((x) => x.printed && x.scan === at)[0]
          ?? [...known.values()].map((u) => ({ scan: Number(u.anchor.slice(1)), printed: printedOf(u.anchor_label) })).find((x) => x.printed) ?? null;
        const guess = guessScan(typed, ref, count);
        const u = guess ? known.get(`p${guess}`) : null;
        if (u && printedLabel(guess) && printedOf(u.anchor_label) === typed) matches.push({ n: guess, printed: true });
        else if (guess && !u && guess !== typed) unit(`p${guess}`).then(() => { if (typedNumber(gq.value) === typed) paintGoto(); });
        if (typed <= count && !matches.some((m) => m.n === typed)) matches.push({ n: typed, printed: false });
      }
      active = Math.min(active, Math.max(0, matches.length - 1));
      glist.innerHTML = matches.map((m, i) => {
        const label = printedLabel(m.n), sec = sectionAt(m.n)?.title ?? '';
        const head = !label ? `Page ${m.n}` : m.printed ? `p. ${label}` : `PDF page ${m.n}`;
        const sub = [!label ? '' : m.printed ? `PDF page ${m.n}` : `p. ${label}`, sec].filter(Boolean).join(' · ');
        return `<button type="button" class="gopt" role="option" id="goto-o${i}" data-i="${i}" aria-selected="${i === active}"><b>${esc(head)}</b><span>${esc(sub)}</span></button>`;
      }).join('');
      gq.setAttribute('aria-expanded', String(matches.length > 0));
      if (matches.length) gq.setAttribute('aria-activedescendant', `goto-o${active}`);
      else gq.removeAttribute('aria-activedescendant');
      ggo.disabled = !matches.length;
      const raw = gq.value.trim();
      ghint.textContent = !raw ? range() : matches.length ? '' : `No page “${raw}”. ${range()}.`;
      ghint.hidden = !ghint.textContent;
    };
    const commit = (i: number) => {
      const m = matches[i];
      if (!m) return;
      gq.blur();
      closeAll();
      go(`p${m.n}`, true);
    };
    const openGoto = () => {
      gq.value = ''; active = 0; paintGoto();
      if (openPop('goto', pg)) gq.focus();
    };
    pg.addEventListener('click', openGoto);
    gq.addEventListener('input', () => { active = 0; paintGoto(); });
    gq.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      if (!matches.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
      paintGoto();
    });
    $('[data-gform]')!.addEventListener('submit', (e) => { e.preventDefault(); commit(active); });
    glist.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLElement>('.gopt'); if (b) commit(Number(b.dataset.i)); });
    // a phone's keyboard covers the bottom of the screen; the sheet rides above it
    const vv = window.visualViewport;
    if (vv) {
      const lift = () => root.style.setProperty('--kb', `${Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`);
      vv.addEventListener('resize', lift);
      vv.addEventListener('scroll', lift);
    }

    // ---- View: page tone, layout, reading, scrubber (phones) and zoom
    const view = $('[data-pop="view"]')!;
    const paintView = () => {
      view.querySelectorAll<HTMLElement>('[data-tone]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tone === html.dataset.tone)));
      view.querySelectorAll<HTMLElement>('[data-layout]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.layout === layout)));
      view.querySelectorAll<HTMLElement>('[data-flow]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.flow === flow)));
      view.querySelectorAll<HTMLElement>('[data-fit]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.fit === fit)));
      view.querySelectorAll<HTMLElement>('[data-scrubpref]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.scrubpref === (root.classList.contains('scrub-button') ? 'button' : 'bar'))));
      $('[data-tonename]')!.textContent = { paper: 'Paper', sepia: 'Sepia', night: 'Night' }[html.dataset.tone ?? 'paper'] ?? '';
    };
    // Change the layout, the reading or the zoom and stay on the page you were reading.
    const relayout = () => {
      const was = two;
      two = wantSpread(layout, innerWidth, innerHeight, count);
      body.classList.toggle('two', two);
      pad.hidden = !(two && pairing === 'even');
      root.classList.toggle('flow-pages', flow === 'pages');
      size();
      paintView();
      if (flow === 'pages') return present(at);
      sheets.forEach((s) => s.classList.remove('on'));
      quiet();
      requestAnimationFrame(() => document.getElementById(`p${shown(at)[0] || at}`)?.scrollIntoView({ block: 'start' }));
      if (was !== two) void onPage(reported(`p${at}`));
    };
    const setLayout = (next: Layout) => { layout = next; pref.set('layout', next); relayout(); };
    const setFlow = (next: 'scroll' | 'pages') => { flow = next; pref.set('flow', next); relayout(); };
    const setFit = (next: Fit) => { fit = next; pref.set('fit', next); relayout(); };
    const setTone = (next: string) => { html.dataset.tone = next; pref.set('tone', next); paintView(); };
    view.querySelectorAll<HTMLElement>('[data-tone]').forEach((b) => b.addEventListener('click', () => setTone(b.dataset.tone!)));
    view.querySelectorAll<HTMLElement>('[data-layout]').forEach((b) => b.addEventListener('click', () => setLayout(b.dataset.layout as Layout)));
    view.querySelectorAll<HTMLElement>('[data-flow]').forEach((b) => b.addEventListener('click', () => setFlow(b.dataset.flow as 'scroll' | 'pages')));
    view.querySelectorAll<HTMLElement>('[data-fit]').forEach((b) => b.addEventListener('click', () => setFit(b.dataset.fit as Fit)));
    view.querySelectorAll<HTMLElement>('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
      scale = zoomStep(sw / ((pageW * 4) / 3), Number(b.dataset.zoom) as 1 | -1);
      pref.set('zoom', String(scale));
      setFit('custom');
    }));
    view.querySelectorAll<HTMLElement>('[data-scrubpref]').forEach((b) => b.addEventListener('click', () => {
      pref.set('scrub', b.dataset.scrubpref!);
      root.classList.toggle('scrub-button', b.dataset.scrubpref === 'button');
      scrubCard(false);
      size();
      paintView();
    }));
    const openView = (btn: HTMLElement | null) => { paintView(); if (openPop('view', btn)) view.querySelector<HTMLElement>('[data-tone][aria-checked="true"]')?.focus({ preventScroll: true }); };
    $('[data-viewbtn]')!.addEventListener('click', (e) => openView(e.currentTarget as HTMLElement));
    $('[data-do="display"]')!.addEventListener('click', () => openView($('[data-morebtn]')));
    paintView();
    let resizing = 0;
    addEventListener('resize', () => {
      clearTimeout(resizing);
      resizing = window.setTimeout(() => (layout === 'auto' ? relayout() : (size(), flow === 'pages' && present(at))), 200);
    });
    keys.turn = turn;
    keys.goto = () => { chrome(true); if ($('[data-pop="goto"]')!.hidden) openGoto(); };
    keys.two = () => setLayout(two ? 'single' : 'double');
    keys.tone = () => setTone(TONES[(TONES.indexOf(html.dataset.tone as (typeof TONES)[number]) + 1) % TONES.length]);
    keys.first = () => go('p1', true);
    keys.last = () => go(`p${pairOf(count, two ? pairing : null, count)[0]}`, true);

    // ---- Pages: a picture of every page, drawn as it scrolls into the panel
    const thumbs = $('[data-thumbs]')!;
    buildThumbs = () => {
      if (thumbs.childElementCount) return markThumb();
      thumbs.innerHTML = Array.from({ length: count }, (_, i) => `<button type="button" class="th" data-to="p${i + 1}"><span class="thc"><img src="${image(`p${i + 1}`, 800)}" loading="lazy" decoding="async" alt="" /></span><b>${i + 1}</b></button>`).join('');
      markThumb();
    };
    markThumb = () => {
      if (!thumbs.childElementCount) return;
      thumbs.querySelectorAll('.th.on').forEach((t) => t.classList.remove('on'));
      for (const p of shown(at)) if (p) thumbs.children[p - 1]?.classList.add('on');
    };
    thumbs.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-to]');
      if (!b) return;
      go(b.dataset.to!, true);
      if (narrow()) closeAll();
    });

    // ---- open at the cited page
    prog.classList.add('loading');
    const first = sheets[n - 1].querySelector('img')!;
    const loaded = () => prog.classList.remove('loading');
    if (first.complete) loaded(); else { first.addEventListener('load', loaded, { once: true }); first.addEventListener('error', loaded, { once: true }); }
    size();
    if (flow === 'pages') present(n); else paintPage();
    (async () => {
      // Every sheet takes the cited page's shape until its own arrives, so the page lands where it will stay.
      const page = await unit(target);
      // A card built before `spread`: the cited page's printed number says how the book pairs, or
      // failing that (front matter) the middle page's; failing both, the cover stands alone.
      if (!cardSpread(doc.spread)) {
        const middle = `p${Math.ceil(count / 2)}`;
        pairing = spreadFromLabel(n, page?.anchor_label) ?? spreadFromLabel(Number(middle.slice(1)), (await unit(middle))?.anchor_label) ?? 'even';
        pad.hidden = !(two && pairing === 'even');
      }
      const label = placeLabel(target, page?.anchor_label);
      if (page?.width && page.height) {
        pageW = page.width; pageH = page.height;
        body.style.setProperty('--shape', `${page.width}/${page.height}`);
      }
      size();
      if (flow === 'pages') present(n);
      else { void onPage(target); go(target); }
      const near = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && layer(e.target as HTMLElement)), { rootMargin: '100% 0px' });
      sheets.forEach((s) => { near.observe(s); here.observe(s); });
      if (quote) {
        const lastPage = endAnchor ? Number(endAnchor.slice(1)) : n;
        let firstMark: HTMLElement | null = null;
        let found = false;
        // A quote may run across a page break: look for it on each page of the range.
        for (let p = n; p <= Math.min(lastPage, count); p++) {
          const u = await unit(`p${p}`);
          if (!u?.text) continue;
          const ranges = findQuote(u.text, quote);
          const pieces = ranges ?? (lastPage > n ? somePieces(u.text, quote) : null);
          if (!pieces) continue;
          found = found || !!ranges || lastPage > n;
          const sheet = document.getElementById(`p${p}`)!;
          shape(sheet, u);
          for (const [s, e] of pieces) {
            for (const r of highlightRects(u, s, e)) {
              const mark = document.createElement('div');
              mark.className = 'hl';
              mark.style.cssText = `left:${r.left}%;top:${r.top}%;width:${r.width}%;height:${r.height}%`;
              sheet.append(mark);
              firstMark ??= mark;
            }
          }
        }
        if (found) {
          const last = endAnchor && lastPage > n && lastPage <= count ? await unit(endAnchor) : null;
          const where = last && last.anchor !== target ? `${label} to ${placeLabel(last.anchor, last.anchor_label)}` : label;
          say('verified', `On ${where}`);
          if (flow === 'scroll') firstMark?.scrollIntoView({ block: 'center' });
        } else {
          say('rejected', `Not on ${label}`, checkLink());
          remote(label);
        }
      }
      setTimeout(() => (settled = true), 400);
    })();
  }

  // ---- text: the document's blocks, with the target marked and the quote inside it
  if (mode === 'text') {
    const tags: Record<string, string> = { quote: 'blockquote', code: 'pre' };
    const n0 = count > 2 * WINDOW + 100 ? Math.max(1, n - WINDOW) : 1;
    const n1 = count > 2 * WINDOW + 100 ? Math.min(count, n + WINDOW) : count;
    body.className = 'textdoc';
    body.innerHTML = `<header><h1 class="title">${esc(doc.title)}</h1><p class="byline">${esc(doc.authors.join(', '))}</p><p class="facts">${[doc.org, formatDate(doc.published), licenceName(o.licence)].filter(Boolean).map((part) => `<span>${esc(part!)}</span>`).join('')}</p></header><div data-blocks aria-busy="true"></div>`;
    const holder = body.querySelector<HTMLElement>('[data-blocks]')!;
    const draw = (u: UnitText) => {
      const kind = u.kind ?? 'paragraph';
      const tag = kind === 'heading' ? `h${Math.min(4, (u.level ?? 1) + 1)}` : (tags[kind] ?? 'p');
      const num = u.anchor.slice(1);
      return `<div class="block" id="${u.anchor}" data-unit="${u.anchor}" data-kind="${kind}"><a class="gutter" href="${citePath(u.cite)}" aria-label="Link to paragraph ${num}">¶${num}</a><${tag} class="t">${esc(u.text ?? '')}</${tag}></div>`;
    };
    const load = async (from: number, to: number) => {
      const units = await Promise.all(Array.from({ length: to - from + 1 }, (_, i) => unit(`b${from + i}`)));
      return units.filter((u): u is UnitText => !!u?.text).map(draw).join('');
    };
    const more = (from: number, to: number, label: string, where: InsertPosition) => {
      if (from > to) return;
      const button = document.createElement('button');
      button.className = 'btn morebtn';
      button.textContent = label;
      button.addEventListener('click', async () => {
        button.disabled = true;
        const a = where === 'afterbegin' ? Math.max(from, to - 2 * WINDOW + 1) : from;
        const b = where === 'afterbegin' ? to : Math.min(to, from + 2 * WINDOW - 1);
        button.insertAdjacentHTML(where === 'afterbegin' ? 'afterend' : 'beforebegin', await load(a, b));
        button.remove();
        if (where === 'afterbegin') more(from, a - 1, label, where);
        else more(b + 1, to, label, where);
      });
      holder.insertAdjacentElement(where, button);
    };
    (async () => {
      holder.innerHTML = await load(n0, n1);
      holder.removeAttribute('aria-busy');
      more(1, n0 - 1, 'Earlier paragraphs', 'afterbegin');
      more(n1 + 1, count, 'Later paragraphs', 'beforeend');
      const block = document.getElementById(target);
      if (!block) return;
      block.dataset.target = '';
      if (!quote) return void land(block, 'start');
      const node = block.querySelector('.t')!.firstChild as Text | null;
      const ranges = node ? findQuote(node.data, quote) : null;
      if (node && ranges) {
        for (const [s, e] of [...ranges].reverse()) {
          const range = document.createRange();
          range.setStart(node, s);
          range.setEnd(node, e);
          range.surroundContents(document.createElement('mark'));
        }
        say('verified', `In ${anchorLabel(target)}`);
        land(block.querySelector('mark')!, 'center');
      } else {
        land(block, 'center');
        say('rejected', `Not in ${anchorLabel(target)}`, checkLink());
        remote(anchorLabel(target));
      }
    })();
  }

  // ---- source: what the library knows about this place, and the way to it at the source
  if (mode === 'source') {
    const what = paged ? 'page' : 'paragraph';
    let label = placeLabel(target);
    const section = [...outline].reverse().find((item) => item.anchor[0] === target[0] && Number(item.anchor.slice(1)) <= n);
    const step = (to: number, label: string) => (to >= 1 && (!count || to <= count) ? `<a class="btn" href="${citePath(`${ref}/${target[0]}${to}`)}">${label}</a>` : '<span></span>');
    body.className = 'desk';
    body.innerHTML = `
      <section class="sourcecard" data-unit="${target}">
        <p class="facts">${[doc.org, KINDS[doc.kind] ?? doc.kind, formatDate(doc.published)].filter(Boolean).map((part) => `<span>${esc(part!)}</span>`).join('')}</p>
        <h1>${esc(doc.title)}</h1>
        <p class="where"><span data-label>${esc(label)}${!paged && count ? ` of ${count}` : ''}</span>${section ? `<span class="muted">${esc(section.title)}</span>` : ''}</p>
        <div class="held"><p class="hint" data-hint></p><blockquote class="excerpt" data-excerpt aria-busy="true"></blockquote></div>
        <a class="btn btn-primary" data-open href="${esc(sourceLink(doc.source_url, target, paged))}" rel="noopener">Read this ${what} at ${esc(host)}${icon('external', true)}</a>
        <form class="quotecheck" data-quotecheck>
          <label class="h3" for="qc">Check a quote</label>
          <div><input class="field" id="qc" name="quote" autocomplete="off" placeholder="The words as quoted" /><button class="btn btn-primary">Check</button></div>
          <p class="qc-result" data-result aria-live="polite"></p>
        </form>
        <p class="links">
          <button class="btn btn-quiet" data-copy="${ref}/${target}">Copy citation</button>
          <a class="btn btn-quiet" href="/search?doc=${encodeURIComponent(doc.doc_id)}">Search inside</a>
          <a class="btn btn-quiet" href="${citePath(doc.doc_id)}">Outline</a>
        </p>
        <nav class="pager" aria-label="${paged ? 'Pages' : 'Paragraphs'}">${step(n - 1, `${icon('back', true)}${placeLabel(`${target[0]}${n - 1}`)}`)}${step(n + 1, `${placeLabel(`${target[0]}${n + 1}`)}${icon('forward', true)}`)}</nav>
        <aside class="ai-line" aria-label="Lectern works best with your AI">
          <p><b>Lectern works best with your AI.</b> The text of this ${what} is at ${esc(host)}, so Lectern links to it rather than showing it. Connected to Lectern, your assistant searches every word of it, checks a quotation against the exact text, and gets the passage it matched with a link to read it there. <a class="link" href="/connect">Connect your AI</a></p>
          <div class="codeline"><code tabindex="0">${esc(mcpUrl(location.origin))}</code><button class="ib" data-copy="${esc(mcpUrl(location.origin))}" aria-label="Copy the MCP address">${icon('copy')}</button></div>
        </aside>
        <p class="foot-line">${esc(licenceName(o.licence))}</p>
      </section>`;
    const excerpt = body.querySelector<HTMLElement>('[data-excerpt]')!;
    const hint = body.querySelector<HTMLElement>('[data-hint]')!;
    const openLink = body.querySelector<HTMLAnchorElement>('[data-open]')!;
    // A web page has no page numbers: the link carries the passage's opening words, and the browser scrolls to them.
    const toPassage = (words: string) => {
      if (!paged) openLink.href = sourceLink(doc.source_url, target, false, words.replace(/…/g, '').split(/\s+/).filter(Boolean).slice(0, 8).join(' '));
    };
    const sourceUnit = getJson<UnitText[]>(`${API_BASE}/api/units/${ref.replace(':', '/')}/${target}`).then((units) => {
      excerpt.removeAttribute('aria-busy');
      const u = units?.[0];
      if (u && paged) {
        label = placeLabel(target, u.anchor_label);
        body.querySelector('[data-label]')!.textContent = label;
        root.querySelector('[data-here]')!.textContent = label;
        document.title = `${short}, ${label} · Lectern`;
        openLink.href = u.source_url;
      }
      if (!u?.excerpt) return void (excerpt.hidden = !excerpt.dataset.quoted);
      if (excerpt.dataset.quoted) return;   // a checked quote is already shown
      excerpt.textContent = u.excerpt;
      hint.textContent = 'Opening words';
      if (!paged && !quote) toPassage(u.excerpt);
    });
    const result = body.querySelector<HTMLElement>('[data-result]')!;
    const form = body.querySelector<HTMLFormElement>('[data-quotecheck]')!;
    const input = form.querySelector<HTMLInputElement>('input')!;
    const check = async (words: string) => {
      result.textContent = '';
      const [c] = await Promise.all([verify(words), sourceUnit]);
      if (!c) return void (result.textContent = 'Checker unavailable');
      const where = c.locations[0];
      const head = `<span class="state" data-state="${c.passed ? 'verified' : 'rejected'}">${c.passed ? 'On' : 'Not on'} ${esc(label)}</span> `;
      if (c.passed) {
        result.innerHTML = `${head}<span class="muted">${c.verdict === 'exact' ? 'word for word' : 'ignoring case and punctuation'}</span>`;
        toPassage(words);
        // The words are on the page: show them as the passage, in place of the page's opening words.
        excerpt.removeAttribute('aria-busy');
        excerpt.dataset.quoted = '1';
        excerpt.hidden = false;
        excerpt.textContent = where?.text.replace(/\s+/g, ' ') ?? words;
        hint.textContent = `On this ${what}`;
      } else if (c.verdict === 'elsewhere' && where) result.innerHTML = `${head}<a class="link" href="${citePath(where.cite, words)}">The words are on ${esc(placeLabel(where.anchor, where.anchor_label))}</a>`;
      else if (c.verdict === 'near_miss' && where) {
        result.innerHTML = `${head}<span class="closest"></span>`;
        result.querySelector('.closest')!.textContent = `“${where.text.replace(/\s+/g, ' ')}”`;
      } else result.innerHTML = `${head}<span class="muted">${esc(c.reason)}</span>`;
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (input.value.trim()) check(input.value.trim());
    });
    if (quote) {
      input.value = quote;
      check(quote);
    }
  }

  function verify(words: string) {
    return fetch(`${API_BASE}/api/verify`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quote: words, cite: `${ref}/${target}` }),
    }).then((r) => (r.ok ? (r.json() as Promise<QuoteCheck>) : null)).catch(() => null);
  }

  // Ask the checker for the real verdict: where the words are, or the nearest wording.
  async function remote(label: string) {
    const c = await verify(quote!);   // reading works without the server
    const where = c?.locations[0];
    if (!c || !where) return;
    if (c.verdict === 'elsewhere') say('rejected', `Not on ${label}`, `<a class="link" href="${citePath(where.cite, quote)}">It is on ${esc(placeLabel(where.anchor, where.anchor_label))}</a>`);
    else if (c.verdict === 'near_miss') {
      say('rejected', `Not on ${label}`, `<span class="closest"></span>`);
      status.querySelector('.closest')!.textContent = `“${where.text.replace(/\s+/g, ' ')}”`;
    }
  }

  // ---- copy with citation, or mark: the bar over a selection in the text (never on a page read at
  // its source, whose text Lectern does not show). With a touch screen it sits under the
  // selection, clear of the phone's own menu above it.
  const pop = root.querySelector<HTMLElement>('[data-selpop]')!;
  const coarse = matchMedia('(pointer: coarse)');
  type Unit = { anchor: string; label: string };
  let picked: { text: string; anchor: string; label: string; end: Unit } | null = null;
  const unitAt = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-unit]') ?? null;
  const unitOf = (el: HTMLElement): Unit => ({ anchor: el.dataset.unit!, label: el.dataset.label ?? placeLabel(el.dataset.unit!) });
  const selection = () => {
    const sel = document.getSelection();
    const text = sel?.toString().replace(/-\n/g, '').replace(/\s+/g, ' ').trim() ?? '';
    const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const holder = range ? unitAt(range.startContainer) : null;
    if (!sel || !range || sel.isCollapsed || text.length < 3 || !holder || !body.contains(holder) || mode === 'source' || !o.open) {
      pop.hidden = true;
      picked = null;
      return;
    }
    // A selection that ends at the very start of the next unit (a triple click) ends in the one before.
    let last = unitAt(range.endContainer) ?? holder;
    if (last !== holder && range.endOffset === 0) {
      let prev = last.previousElementSibling as HTMLElement | null;
      while (prev && !prev.dataset.unit) prev = prev.previousElementSibling as HTMLElement | null;
      last = prev ?? holder;
    }
    picked = { text, ...unitOf(holder), end: unitOf(body.contains(last) ? last : holder) };
    const box = range.getBoundingClientRect();
    pop.hidden = false;
    const half = pop.offsetWidth / 2 + 8;
    const below = coarse.matches && box.bottom + 72 < innerHeight;
    pop.classList.toggle('below', below);
    pop.style.left = `${Math.min(Math.max(box.left + box.width / 2, half), innerWidth - half)}px`;
    pop.style.top = `${below ? box.bottom + 28 : Math.max(box.top - 10, 56)}px`;
  };
  let timer = 0;
  document.addEventListener('selectionchange', () => {
    clearTimeout(timer);
    timer = window.setTimeout(selection, 150);
  });
  const done = (button: HTMLElement, words: string) => {
    const was = button.textContent;
    button.textContent = words;
    setTimeout(() => { button.textContent = was; pop.hidden = true; }, words.length > 10 ? 1800 : 900);
  };
  // Mark: one press keeps the words, the citation and the link on this device (public/collect.js,
  // loaded on the first mark). M does the same from the keyboard while words are selected.
  const markIt = (button: HTMLElement) => {
    if (!picked) return;
    const m = markOf(picked.text, doc, ref, picked, picked.end);
    import(/* @vite-ignore */ String('/collect.js')).then((c) => c.addMark(m)).then(
      () => done(button, m.cut ? `Marked (first ${MARK_MAX.toLocaleString("en")})` : 'Marked'),
      () => done(button, 'Not saved'),
    );
  };
  // The same keys as the GSA reader, for what Lectern has: / search in this book; G go to page;
  // C or [ contents; 2 one or two pages; T page tone; F full screen; B bookmark; M mark; ←/→ (page
  // by page), N/J and P/K turn; Space and PgUp/PgDn too, page by page; Esc closes what is open, or
  // shows or hides the bars.
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  const contentsButton = root.querySelector<HTMLElement>('[data-toc]');
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!pop.hidden) { pop.hidden = true; return; }
      if (anyOpen()) { closeAll(); event.preventDefault(); return; }
      if (!document.querySelector('.cl-pop')) toggleChrome();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if ((event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const pages = root.classList.contains('flow-pages');
    const act: Record<string, (() => unknown) | undefined> = {
      m: !pop.hidden && picked ? () => markIt(pop.querySelector<HTMLElement>('[data-act="mark"]')!) : undefined,
      '/': () => (location.href = searchHref),
      b: () => toggleBookmark(),
      g: keys.goto,
      c: contentsButton ? () => openPanel(contentsButton) : undefined,
      '[': contentsButton ? () => openPanel(contentsButton) : undefined,
      '2': keys.two,
      t: keys.tone,
      f: document.fullscreenEnabled ? fullscreen : undefined,
      n: keys.turn && (() => keys.turn!(1)), j: keys.turn && (() => keys.turn!(1)),
      p: keys.turn && (() => keys.turn!(-1)), k: keys.turn && (() => keys.turn!(-1)),
      ArrowRight: keys.turn && (() => keys.turn!(1, event.repeat)), ArrowLeft: keys.turn && (() => keys.turn!(-1, event.repeat)),
      ' ': pages && keys.turn ? () => keys.turn!(event.shiftKey ? -1 : 1, event.repeat) : undefined,
      PageDown: pages && keys.turn ? () => keys.turn!(1, event.repeat) : undefined,
      PageUp: pages && keys.turn ? () => keys.turn!(-1, event.repeat) : undefined,
      Home: pages ? keys.first : undefined,
      End: pages ? keys.last : undefined,
    };
    const run = act[key];
    if (!run) return;
    event.preventDefault();
    run();
  });

  // More: Display, the bookmark, a collection, search in this book, a link to the page you are on,
  // its citation, the PDF or the source, full screen.
  const more = root.querySelector<HTMLElement>('[data-pop="more"]')!;
  const fullItem = more.querySelector<HTMLElement>('[data-do="full"]')!;
  fullItem.hidden = !document.fullscreenEnabled;
  const placeNow = () => location.pathname.split('/').filter(Boolean).pop()!;   // the address follows the page you are on
  more.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-do], [data-source], a');
    if (!item) return;
    const act = item.dataset.do;
    if (act === 'display') return;   // the page mode opens View from here
    if (act === 'bookmark') { toggleBookmark(); setTimeout(() => closeAll(), 450); return; }   // let them see it take
    if (act === 'collect') {
      closeAll(true);
      // the collections picker, for the book, under the star
      star.dataset.href = bookItem.href; star.dataset.title = bookItem.title; star.dataset.sub = bookItem.sub;
      collect().then((c) => c.pick(star)).then(() => new MutationObserver((_, obs) => {
        if (document.querySelector('.cl-pop')) return;
        obs.disconnect();
        collect().then((c) => paintStar(c.isFavorite(bookItem.href)));
      }).observe(document.body, { childList: true }));
      return;
    }
    const cite = `${ref}/${placeNow()}`;
    if (act === 'link' || act === 'cite') {
      navigator.clipboard.writeText(act === 'link' ? location.origin + citePath(cite) : cite);
      const label = item.querySelector('span')!;
      const was = label.textContent;
      label.textContent = 'Copied';
      setTimeout(() => { label.textContent = was; closeAll(); }, 900);
      return;
    }
    if (act === 'full') fullscreen();
    closeAll(true);
  });
  pop.addEventListener('mousedown', (event) => event.preventDefault());
  pop.addEventListener('click', (event) => {
    const act = (event.target as HTMLElement).dataset.act;
    if (!act || !picked) return;
    if (act === 'mark') return markIt(event.target as HTMLElement);
    const cite = `${ref}/${picked.anchor}`;
    const brief = picked.text.length > 300 ? picked.text.slice(0, picked.text.lastIndexOf(' ', 300)) : picked.text;
    const url = location.origin + citePath(cite, brief);
    if (act === 'check') {
      location.href = `/check?text=${encodeURIComponent(`"${picked.text}" (${cite})`)}`;
      return;
    }
    const text = act === 'link' ? url : `“${picked.text}” (${creditOf(doc, picked.label)}) ${url}`;
    navigator.clipboard.writeText(text);
    done(event.target as HTMLElement, 'Copied');
  });

}

/** Scroll to a place and stay on it while the text reflows (fonts arrive for a few seconds), until the reader scrolls. */
function land(el: Element, block: ScrollLogicalPosition) {
  const go = () => el.scrollIntoView({ block });
  go();
  document.fonts.addEventListener('loadingdone', go);
  const stop = () => document.fonts.removeEventListener('loadingdone', go);
  for (const type of ['wheel', 'touchstart', 'keydown', 'mousedown']) addEventListener(type, stop, { once: true, passive: true });
  setTimeout(stop, 4000);
}

/** For a quote that runs over a page break: the fragments of it that are on this page. */
function somePieces(text: string, quote: string): [number, number][] | null {
  const words = quote.split(/\s+/);
  for (let cut = words.length - 1; cut >= 3; cut--) {
    const head = findQuote(text, words.slice(0, cut).join(' '));
    if (head) return head;
    const tail = findQuote(text, words.slice(words.length - cut).join(' '));
    if (tail) return tail;
  }
  return null;
}

const root = document.querySelector<HTMLElement>('[data-reader]');
if (root) open(root);
