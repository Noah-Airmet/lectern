// The reader. One static shell serves every /d/<ns>/<id>/<version>/<anchor> address (the host
// rewrites those paths to it; see site/README.md), and this script draws the document from the
// snapshot's static files: the card, then page images with a text layer (open PDFs), the text
// re-set in our template (open web documents), or the source card (documents read at source).
import { KINDS, anchorLabel, citePath, outlineHtml, formatDate, hostOf, licenceName, placeLabel, shortLabel, sourceLink } from '../lib/cite';
import { API_BASE, DATA_BASE, mcpUrl } from '../lib/env';
import { creditOf, markOf, MARK_MAX } from '../lib/mark';
import { findQuote, highlightRects } from '../lib/quote';
import { LAYOUTS, cardSpread, pairLabel, pairOf, spreadFromLabel, step, typedPage, wantSpread, type Layout, type Spread } from '../lib/spread';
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
  const unit = (anchor: string) => {
    if (!cache.has(anchor)) cache.set(anchor, getJson<UnitText>(textUrl(anchor)));
    return cache.get(anchor)!;
  };

  document.title = `${short}, ${placeLabel(target)} · Lectern`;
  root.dataset.mode = mode;
  root.innerHTML = `
    <div class="rbar">
      <div class="wrap rbar-in">
        <a class="rback" href="${citePath(doc.version === version ? doc.doc_id : ref)}" aria-label="Record: ${esc(doc.title)}">${icon('back')}<span class="rtitle">${esc(doc.title)}</span></a>
        ${mode === 'pages'
          ? `<form class="goto" data-goto><button class="ib rturn" type="button" data-turn="-1" aria-label="Previous page" title="Previous page (P)">${icon('back')}</button><span class="printed" data-printed></span><input class="field" name="page" inputmode="numeric" autocomplete="off" value="${n}" aria-label="Page (scan number)" title="Go to page (G)" /><span class="of">/ ${count}</span><button class="ib rturn" type="button" data-turn="1" aria-label="Next page" title="Next page (N)">${icon('forward')}</button></form>`
          : `<span class="here" data-here>${esc(paged ? placeLabel(target) : anchorLabel(target))}${!paged && count ? ` / ${count}` : ''}</span>`}
        ${outline.length ? `<details class="contents"><summary class="btn btn-quiet" aria-label="Contents" title="Contents (C)">${icon('contents')}<span>Contents</span></summary><ol class="outline">${outlineHtml(outline)}</ol></details>` : ''}
        ${mode === 'pages' ? `<details class="pop rpop rview" data-view><summary class="btn btn-quiet" aria-label="View" title="View">${icon('layout-auto')}<span>View</span></summary>
          <div class="rpop-body" role="dialog" aria-label="View"><div class="vrow"><span class="vlabel">Layout</span><div class="tiles" role="radiogroup" aria-label="Layout">
            <button class="tile" type="button" role="radio" data-layout="single" aria-checked="false"><i>${icon('layout-single')}</i><span>Single</span></button>
            <button class="tile" type="button" role="radio" data-layout="double" aria-checked="false" aria-keyshortcuts="2"><i>${icon('layout-double')}</i><span>Two pages</span></button>
            <button class="tile" type="button" role="radio" data-layout="auto" aria-checked="false"><i>${icon('layout-auto')}</i><span>Auto</span></button>
          </div></div></div></details>` : ''}
        <button class="btn btn-quiet rsave" type="button" data-save data-sub="${esc(doc.title)}" aria-pressed="false" aria-label="Save this ${paged ? 'page' : 'paragraph'}">${icon('bookmark')}<span>Save</span></button>
        <details class="pop rpop rmore" data-more><summary class="ib" aria-label="More" title="More">${icon('more')}</summary>
          <div class="rpop-body" role="menu" aria-label="More">
            <button type="button" role="menuitem" data-do="link">${icon('link')}<span>Copy link to this ${paged ? 'page' : 'paragraph'}</span></button>
            <button type="button" role="menuitem" data-do="cite">${icon('copy')}<span>Copy citation</span></button>
            ${host === location.host ? `<a role="menuitem" href="${esc(DATA_BASE)}/files/${esc(ref.replace(':', '/'))}/source.pdf" download data-source>${icon('download')}<span>Download PDF</span></a>` : `<a role="menuitem" href="${esc(sourceLink(doc.source_url, target, paged))}" rel="noopener" data-source>${icon('external')}<span>Source: ${esc(host)}</span></a>`}
            <button type="button" role="menuitem" data-do="full" hidden>${icon('fullscreen')}<span>Full screen</span><small>F</small></button>
          </div></details>
      </div>
      <p class="wrap qstatus" data-qstatus hidden></p>
    </div>
    <div data-body></div>
    <div class="selpop" data-selpop hidden role="toolbar" aria-label="Selection">
      <button data-act="mark" aria-keyshortcuts="M" title="Mark: keep these words on the Saved page (M)">Mark</button><button data-act="quote">Copy quote</button><button data-act="link">Copy link</button><button data-act="check">Check</button>
    </div>`;
  try { if (localStorage.getItem('lectern.saved')) import(/* @vite-ignore */ String('/collect.js')).then((m) => m.mark(root.querySelector('[data-save]'))); } catch {}
  const body = root.querySelector<HTMLElement>('[data-body]')!;
  const status = root.querySelector<HTMLElement>('[data-qstatus]')!;
  const say = (state: 'verified' | 'rejected', words: string, extra = '') => {
    status.hidden = false;
    status.innerHTML = `<span class="state" data-state="${state}">${esc(words)}</span><q></q>${extra}`;
    status.querySelector('q')!.textContent = quote!.length > 140 ? quote!.slice(0, 140) + '…' : quote!;
  };
  const checkLink = () => `<a class="link" href="/check?text=${encodeURIComponent(`"${quote}" (${ref}/${target})`)}">Check</a>`;

  // What the reader's keys do beyond the page itself; the page mode fills in its own.
  const keys: { turn?: (dir: 1 | -1) => void; goto?: () => void; two?: () => void } = {};

  // ---- pages: images with a text layer on demand, the highlight, the page indicator
  if (mode === 'pages') {
    // One page at a time, or two the way the book is bound (lib/spread.ts). The layout is kept on the device.
    let layout: Layout = 'auto';
    try { const kept = localStorage.getItem('lectern.layout') as Layout | null; if (kept && LAYOUTS.includes(kept)) layout = kept; } catch {}
    let pairing: Spread = cardSpread(doc.spread) ?? 'even';
    let two = wantSpread(layout, innerWidth, innerHeight, count);
    const SIZES = { one: '(max-width: 900px) 100vw, 860px', two: '50vw' };
    body.className = two ? 'desk two' : 'desk';
    body.innerHTML = `<div class="sheet-pad" aria-hidden="true"${two && pairing === 'even' ? '' : ' hidden'}></div>` + Array.from({ length: count }, (_, i) => {
      const a = `p${i + 1}`;
      const near = Math.abs(i + 1 - n) <= (two ? 2 : 1);
      return `<figure class="sheet" id="${a}" data-unit="${a}"><img src="${image(a, 800)}" srcset="${image(a, 800)} 800w, ${image(a, 1600)} 1600w" sizes="${two ? SIZES.two : SIZES.one}" alt="${esc(doc.title)}, ${placeLabel(a)}" loading="${near ? 'eager' : 'lazy'}" decoding="async"${a === target ? ' fetchpriority="high"' : ''} /><div class="textlayer" data-textlayer></div></figure>`;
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
        const scale = natural ? (((x1 - x0) / page.width!) * 100) / natural : 1;
        const text = esc(word + page.text!.slice(e, next).replace(/-?\n/, (m) => (m === '\n' ? ' ' : m)));
        parts.push(`<span style="left:${((x0 / page.width!) * 100).toFixed(3)}%;top:${((y0 / page.height!) * 100).toFixed(3)}%;font-size:${size.toFixed(3)}cqw;transform:scaleX(${scale.toFixed(4)})">${text}</span>`);
      });
      holder.innerHTML = parts.join('');
    };

    const input = root.querySelector<HTMLInputElement>('[data-goto] input')!;
    const printed = root.querySelector<HTMLElement>('[data-printed]')!;
    const source = root.querySelector<HTMLAnchorElement>('[data-source]')!;
    let settled = false;
    let currentPage = target;
    // The page box, as on the GSA: "p. 331 · 361 / 1498" (printed, then scan), "40–41 / 380" in a spread.
    const printedOf = (page: UnitText | null) => (page?.anchor_label?.includes(' (PDF p. ') ? page.anchor_label.slice(3, page.anchor_label.indexOf(' (PDF p. ')) : '');
    const shown = (at: number) => (two ? pairOf(at, pairing, count) : ([at, 0] as [number, number]));
    const showPage = async (anchor: string) => {
      const pair = shown(Number(anchor.slice(1)));
      if (document.activeElement !== input) input.value = pairLabel(pair);
      const pages = await Promise.all(pair.map((p) => (p ? unit(`p${p}`) : null)));
      if (currentPage !== anchor) return;
      const [a, b] = pages.map((p) => printedOf(p));
      const lab = pair[1] ? (a && b ? `${a}–${b}` : a || b) : a;
      printed.textContent = lab ? `p. ${lab} ·` : '';
      document.title = `${short}, ${placeLabel(anchor, pages[pair.indexOf(Number(anchor.slice(1)))]?.anchor_label)} · Lectern`;
    };
    // Two pages side by side report the left one, or the cited page when it is one of them.
    const reported = (anchor: string) => {
      const pair = shown(Number(anchor.slice(1)));
      return pair.includes(n) ? target : `p${pair[0]}`;
    };
    const here = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)[0];
        if (!top || !settled) return;
        const anchor = reported((top.target as HTMLElement).dataset.unit!);
        if (host !== location.host) source.href = sourceLink(doc.source_url, anchor, true);
        if (currentPage !== anchor) {
          currentPage = anchor;
          void showPage(anchor);
        }
        history.replaceState(null, '', citePath(`${ref}/${anchor}`) + (anchor === target ? location.search : ''));
      },
      { rootMargin: '-25% 0px -70% 0px' },
    );
    const go = (anchor: string, record = false) => {
      document.getElementById(anchor)?.scrollIntoView({ block: 'start' });
      if (record) {
        currentPage = reported(anchor);
        void showPage(currentPage);
        history.replaceState(null, '', citePath(`${ref}/${currentPage}`));
      }
    };
    root.querySelector('[data-goto]')!.addEventListener('submit', (event) => {
      event.preventDefault();
      go(`p${typedPage(input.value, count)}`, true);
      input.blur();
    });
    // Turn by a page, or by a spread: the buttons by the page box, and N/J/→ and P/K/←.
    const turn = (dir: 1 | -1) => go(`p${step(Number(currentPage.slice(1)), dir, two ? pairing : null, count)}`, true);
    root.querySelectorAll<HTMLButtonElement>('[data-turn]').forEach((b) => b.addEventListener('click', () => turn(Number(b.dataset.turn) as 1 | -1)));
    input.addEventListener('focus', () => input.select());
    input.addEventListener('blur', () => { input.value = pairLabel(shown(Number(currentPage.slice(1)))); });

    // The layout: View → Single / Two pages / Auto, the 2 key, and Auto again when the window changes.
    const ratio = (page: UnitText | null) => (page?.width && page.height ? page.width / page.height : 612 / 792);
    const tiles = [...root.querySelectorAll<HTMLButtonElement>('[data-layout]')];
    const paintTiles = () => tiles.forEach((t) => t.setAttribute('aria-checked', String(t.dataset.layout === layout)));
    const applyLayout = (keep = true) => {
      const was = two;
      two = wantSpread(layout, innerWidth, innerHeight, count);
      body.classList.toggle('two', two);
      pad.hidden = !(two && pairing === 'even');
      if (was !== two) sheets.forEach((s) => (s.querySelector('img')!.sizes = two ? SIZES.two : SIZES.one));
      paintTiles();
      if (keep && was !== two) {
        // stay on the page you were reading
        document.getElementById(currentPage)?.scrollIntoView({ block: 'start' });
        void showPage(currentPage);
      }
    };
    const setLayout = (next: Layout) => {
      layout = next;
      try { localStorage.setItem('lectern.layout', next); } catch {}
      applyLayout();
    };
    tiles.forEach((t) => t.addEventListener('click', () => setLayout(t.dataset.layout as Layout)));
    paintTiles();
    let resizing = 0;
    addEventListener('resize', () => {
      clearTimeout(resizing);
      resizing = window.setTimeout(() => layout === 'auto' && applyLayout(), 200);
    });
    keys.turn = turn;
    keys.goto = () => { input.focus(); input.select(); };
    keys.two = () => setLayout(two ? 'single' : 'double');
    root.querySelectorAll<HTMLAnchorElement>('[data-jump]').forEach((a) =>
      a.addEventListener('click', (event) => {
        event.preventDefault();
        go(a.dataset.jump!, true);
        a.closest('details')!.removeAttribute('open');
      }),
    );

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
      void showPage(target);
      const label = placeLabel(target, page?.anchor_label);
      if (page?.width && page.height) body.style.setProperty('--shape', `${page.width}/${page.height}`);
      body.style.setProperty('--ratio', ratio(page).toFixed(4));
      go(target);
      const near = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && layer(e.target as HTMLElement)), { rootMargin: '100% 0px' });
      sheets.forEach((s) => { near.observe(s); here.observe(s); });
      if (quote) {
        const lastPage = endAnchor ? Number(endAnchor.slice(1)) : n;
        let firstMark: HTMLElement | null = null;
        let found = false;
        // A quote may run across a page break: look for it on each page of the range.
        for (let at = n; at <= Math.min(lastPage, count); at++) {
          const p = await unit(`p${at}`);
          if (!p?.text) continue;
          const ranges = findQuote(p.text, quote);
          const pieces = ranges ?? (lastPage > n ? somePieces(p.text, quote) : null);
          if (!pieces) continue;
          found = found || !!ranges || lastPage > n;
          const sheet = document.getElementById(`p${at}`)!;
          shape(sheet, p);
          for (const [s, e] of pieces) {
            for (const r of highlightRects(p, s, e)) {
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
          firstMark?.scrollIntoView({ block: 'center' });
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
  // The same keys as the GSA reader, for what Lectern has: M marks; G go to page; C contents;
  // 2 one or two pages; F full screen; N/J/→ and P/K/← turn; Esc closes what is open.
  const contents = root.querySelector<HTMLDetailsElement>('details.contents');
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') {
      pop.hidden = true;
      root.querySelectorAll('details[open]').forEach((d) => d.removeAttribute('open'));
      return;
    }
    if ((event.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const act: Record<string, (() => unknown) | undefined> = {
      m: !pop.hidden && picked ? () => markIt(pop.querySelector<HTMLElement>('[data-act="mark"]')!) : undefined,
      g: keys.goto,
      c: contents ? () => (contents.open = !contents.open) : undefined,
      '2': keys.two,
      f: document.fullscreenEnabled ? fullscreen : undefined,
      n: keys.turn && (() => keys.turn!(1)), j: keys.turn && (() => keys.turn!(1)), ArrowRight: keys.turn && (() => keys.turn!(1)),
      p: keys.turn && (() => keys.turn!(-1)), k: keys.turn && (() => keys.turn!(-1)), ArrowLeft: keys.turn && (() => keys.turn!(-1)),
    };
    const run = act[key];
    if (!run) return;
    event.preventDefault();
    run();
  });

  // More: a link to the page you are on, its citation, the PDF or the source, full screen.
  const more = root.querySelector<HTMLDetailsElement>('[data-more]')!;
  const fullItem = more.querySelector<HTMLElement>('[data-do="full"]')!;
  fullItem.hidden = !document.fullscreenEnabled;
  const placeNow = () => location.pathname.split('/').filter(Boolean).pop()!;   // the address follows the page you are on
  more.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('[data-do], [data-source]');
    if (!item) return;
    const what = item.dataset.do;
    const cite = `${ref}/${placeNow()}`;
    if (what === 'link' || what === 'cite') {
      navigator.clipboard.writeText(what === 'link' ? location.origin + citePath(cite) : cite);
      const label = item.querySelector('span')!;
      const was = label.textContent;
      label.textContent = 'Copied';
      setTimeout(() => { label.textContent = was; more.open = false; }, 900);
      return;
    }
    if (what === 'full') fullscreen();
    more.open = false;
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
