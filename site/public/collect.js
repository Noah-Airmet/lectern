// Saved: Favorites and named collections of links, and marks, kept in this browser
// (localStorage) and nowhere else. Loaded only when someone presses Save or Mark or opens
// /collections. A collection holds a link and a label, never a copy of the text; a mark holds the
// words someone selected in the reader (open text only), their citation and a link to the spot.
const KEY = 'lectern.saved';
const FAV = 'fav';

const MARK_MAX = 1000;
const load = () => {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!s || !Array.isArray(s.lists)) s = { lists: [{ id: FAV, name: 'Favorites', items: [] }] };
  if (!s.lists.some((l) => l.id === FAV)) s.lists.unshift({ id: FAV, name: 'Favorites', items: [] });
  if (!Array.isArray(s.marks)) s.marks = [];
  if (!Array.isArray(s.bookmarks)) s.bookmarks = [];
  return s;
};
const store = (s) => {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
};
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (name, small = true) => `<svg class="i${small ? ' i-sm' : ''}" aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`;
const uid = () => Math.random().toString(36).slice(2, 9);
// /d/npnf2/04-x/r1/p362 -> npnf2:04-x/r1/p362
const citeOf = (href) => href.replace(/^\/d\/([^/]+)\//, '$1:');

if (typeof document !== 'undefined') css();

// What a Save button stands for: its data-* if it has them, else the page it is on (the reader).
function itemOf(button) {
  const d = button.dataset;
  const href = d.href || location.pathname;
  return { href, title: d.title || document.title.replace(/ · Lectern$/, ''), sub: d.sub || '', cite: citeOf(href) };
}
const has = (s, href) => s.lists.some((l) => l.items.some((i) => i.href === href));
export const mark = (button) => button.setAttribute('aria-pressed', String(has(load(), itemOf(button).href)));

// Marks by book: the book with the latest mark first, each book's marks in reading order
// (paragraphs, then pages, by number; the same place by when it was marked).
export function byBook(marks) {
  const books = new Map();
  for (const m of marks) {
    const key = m.cite.split('/')[0];
    if (!books.has(key)) books.set(key, { title: m.title, by: m.by || '', latest: 0, marks: [] });
    const b = books.get(key);
    b.marks.push(m);
    b.latest = Math.max(b.latest, m.at);
  }
  const place = (m) => { const a = m.cite.split('/')[2] || ''; return [a[0] || '', parseInt(a.slice(1), 10) || 0]; };
  for (const b of books.values()) b.marks.sort((x, y) => { const [k1, n1] = place(x), [k2, n2] = place(y); return k1.localeCompare(k2) || n1 - n2 || x.at - y.at; });
  return [...books.values()].sort((x, y) => y.latest - x.latest);
}

// ---- marks: words from the reader, newest first. The same words at the same place are kept once.
export function addMark(m) {
  const s = load();
  const clean = markOk(m);
  if (!clean) return false;
  s.marks = s.marks.filter((x) => !(x.href === clean.href && x.text === clean.text));
  s.marks.unshift({ ...clean, id: uid(), at: Date.now() });
  store(s);
  return true;
}

// ---- the star: a book in Favorites, one press (the reader's bar, as the GSA's star)
export const isFavorite = (href) => load().lists.find((l) => l.id === FAV).items.some((i) => i.href === href);
export function toggleFavorite(item) {
  const s = load();
  const fav = s.lists.find((l) => l.id === FAV);
  const at = fav.items.findIndex((i) => i.href === item.href);
  if (at >= 0) fav.items.splice(at, 1);
  else {
    if (!pathOk(item.href)) return false;
    fav.items.unshift({ href: item.href, title: text(item.title, 300) || citeOf(item.href), sub: text(item.sub, 300), cite: citeOf(item.href), at: Date.now() });
  }
  store(s);
  return at < 0;
}

// ---- bookmarks: a page (or a paragraph) in a book, as the GSA's "Bookmark this page". A bookmark
// is the place's reader address, the book's title and byline, and the place as the reader names it.
export const bookmarks = () => load().bookmarks;
/** The bookmark on any of these places (two pages side by side are bookmarked when either is). */
export const bookmarkAt = (hrefs) => load().bookmarks.find((b) => hrefs.includes(b.href)) ?? null;
export function addBookmark(b) {
  const clean = bookmarkOk(b);
  if (!clean) return null;
  const s = load();
  s.bookmarks = s.bookmarks.filter((x) => x.href !== clean.href);
  const made = { ...clean, id: uid(), at: Date.now() };
  s.bookmarks.unshift(made);
  store(s);
  return made;
}
export function removeBookmark(id) {
  const s = load();
  const before = s.bookmarks.length;
  s.bookmarks = s.bookmarks.filter((b) => b.id !== id);
  store(s);
  return s.bookmarks.length < before;
}

// ---- the picker: which collections this link is in
let open = null;
export function pick(button) {
  if (open) { const was = open.button; open.close(); if (was === button) return; }
  const item = itemOf(button);
  const panel = document.createElement('div');
  panel.className = 'cl-pop';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Save to');
  document.body.append(panel);

  const draw = (focusId) => {
    const s = load();
    panel.innerHTML = `
      <p class="cl-what">${esc(item.title)}</p>
      <ul class="cl-lists">${s.lists.map((l) => {
        const on = l.items.some((i) => i.href === item.href);
        return `<li><button type="button" role="checkbox" aria-checked="${on}" data-list="${esc(l.id)}"><span class="cl-box">${on ? icon('check') : ''}</span><span class="cl-name">${esc(l.name)}</span><span class="cl-n">${l.items.length || ''}</span></button></li>`;
      }).join('')}</ul>
      <form class="cl-new"><input class="field" name="label" placeholder="New collection" aria-label="New collection" autocomplete="off" maxlength="80" /><button class="btn" aria-label="Add">Add</button></form>
      <a class="cl-all" href="/collections">All saved${icon('forward')}</a>`;
    button.setAttribute('aria-pressed', String(has(s, item.href)));
    (panel.querySelector(`[data-list="${focusId}"]`) || panel.querySelector('[data-list]')).focus();
  };
  const place = () => {
    if (innerWidth < 700) return panel.removeAttribute('style');
    const r = button.getBoundingClientRect();
    const w = panel.offsetWidth;
    panel.style.top = `${Math.round(r.bottom + 8)}px`;
    panel.style.left = `${Math.round(Math.max(16, Math.min(r.left, innerWidth - w - 16)))}px`;
  };
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-list]');
    if (!b) return;
    const s = load();
    const l = s.lists.find((x) => x.id === b.dataset.list);
    const at = l.items.findIndex((i) => i.href === item.href);
    if (at >= 0) l.items.splice(at, 1);
    else l.items.unshift({ ...item, at: Date.now() });
    store(s);
    draw(l.id);
  });
  panel.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = e.target.elements.label.value.trim();
    if (!name) return;
    const s = load();
    const l = { id: uid(), name, items: [{ ...item, at: Date.now() }] };
    s.lists.push(l);
    store(s);
    draw(l.id);
  });
  const away = (e) => { if (!panel.contains(e.target) && !button.contains(e.target)) close(); };
  const key = (e) => { if (e.key === 'Escape') { close(); button.focus(); } };
  const close = () => {
    panel.remove();
    document.removeEventListener('pointerdown', away);
    document.removeEventListener('keydown', key);
    removeEventListener('resize', place);
    removeEventListener('scroll', place, true);
    button.setAttribute('aria-expanded', 'false');
    open = null;
  };
  document.addEventListener('pointerdown', away);
  document.addEventListener('keydown', key);
  addEventListener('resize', place);
  addEventListener('scroll', place, true);
  button.setAttribute('aria-expanded', 'true');
  open = { button, close };
  draw();
  place();
}

// ---- /collections: every collection, its links, and the ways to change them
export function page(root) {
  let said = '';
  const draw = () => {
    const s = load();
    const count = s.lists.reduce((n, l) => n + l.items.length, 0);
    const marks = s.marks.length;
    const pages = s.bookmarks.length;
    root.innerHTML = `
      <header class="head"><h1 class="title">Saved</h1><p class="muted">${[count && `${count} ${count === 1 ? 'link' : 'links'}`, pages && `${pages} ${pages === 1 ? 'bookmark' : 'bookmarks'}`, marks && `${marks} ${marks === 1 ? 'mark' : 'marks'}`, 'On this device only'].filter(Boolean).join(' · ')}</p></header>
      ${pages ? `
        <section class="cl-sec" aria-label="Bookmarks" data-bookmarks>
          <div class="cl-head"><h2 class="h2">Bookmarks</h2><span class="muted cl-n">${pages}</span></div>
          ${byBook(s.bookmarks).map((g) => `
          <h3 class="cl-book">${esc(g.title)}${g.by ? `<span class="muted">${esc(g.by)}</span>` : ''}</h3>
          <ul class="cl-items cl-bm">${g.marks.map((b) => `
            <li><a href="${esc(b.href)}">${icon('bookmark')}<span class="name">${esc(b.place || b.cite)}</span><code class="cite">${esc(b.cite)}</code></a><button class="ib" data-do="unbookmark" data-bookmark="${esc(b.id)}" aria-label="Remove the bookmark">${icon('close', false)}</button></li>`).join('')}</ul>`).join('')}
        </section>` : ''}
      ${marks ? `
        <section class="cl-sec" aria-label="Marks">
          <div class="cl-head"><h2 class="h2">Marks</h2><span class="muted cl-n">${marks}</span></div>
          ${byBook(s.marks).map((g) => `
          <h3 class="cl-book">${esc(g.title)}${g.by ? `<span class="muted">${esc(g.by)}</span>` : ''}</h3>
          <ul class="cl-items cl-marks">${g.marks.map((m) => `
            <li><a href="${esc(m.href)}"><q class="mk">${esc(m.text)}${m.cut ? '…' : ''}</q><span class="sub">${esc(m.place || m.credit)}${m.cut ? ` · first ${MARK_MAX.toLocaleString('en')} characters` : ''}</span></a><button class="ib" data-do="unmark" data-mark="${esc(m.id)}" aria-label="Remove mark">${icon('close', false)}</button></li>`).join('')}</ul>`).join('')}
        </section>` : ''}
      ${s.lists.map((l) => `
        <section class="cl-sec" data-id="${esc(l.id)}" aria-label="${esc(l.name)}">
          <div class="cl-head">
            <h2 class="h2">${esc(l.name)}</h2><span class="muted cl-n">${l.items.length || ''}</span>
            ${l.id === FAV ? '' : `<span class="cl-tools"><button class="btn btn-quiet" data-do="rename">Rename</button><button class="btn btn-quiet" data-do="delete">Delete</button></span>`}
          </div>
          ${l.items.length ? `<ul class="cl-items">${l.items.map((i) => `
            <li><a href="${esc(i.href)}"><span class="name">${esc(i.title)}</span><span class="sub">${esc(i.sub)}</span><code class="cite">${esc(i.cite)}</code></a><button class="ib" data-do="remove" data-href="${esc(i.href)}" aria-label="Remove ${esc(i.title)}">${icon('close', false)}</button></li>`).join('')}</ul>`
            : `<p class="muted cl-empty">${l.id === FAV && !count ? (marks || pages ? 'Nothing here yet. Star a book in the reader, or Save it from its record.' : 'Nothing saved yet. Star a book in the reader or Save it from its record, bookmark a page, or select words in the reader and Mark them.') : 'Empty'}</p>`}
        </section>`).join('')}
      <form class="cl-new cl-new-page"><input class="field" name="label" placeholder="New collection" aria-label="New collection" autocomplete="off" maxlength="80" /><button class="btn">Add</button></form>
      <p class="cl-io"><button class="btn btn-quiet" data-do="export">Export</button><button class="btn btn-quiet" data-do="import">Import</button><input type="file" accept=".json,application/json" hidden data-file /><span class="muted" data-io aria-live="polite">${esc(said)}</span></p>`;
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
    if (b.dataset.do === 'export') return exportFile();
    if (b.dataset.do === 'import') return root.querySelector('[data-file]').click();
    if (b.dataset.do === 'unmark') {
      const s = load();
      s.marks = s.marks.filter((m) => m.id !== b.dataset.mark);
      store(s); draw();
      return root.querySelector('[data-do="unmark"], [data-do="export"]')?.focus();
    }
    if (b.dataset.do === 'unbookmark') {
      removeBookmark(b.dataset.bookmark);
      draw();
      return root.querySelector('[data-do="unbookmark"], [data-do="export"]')?.focus();
    }
    const sec = b.closest('[data-id]');
    const s = load();
    const l = s.lists.find((x) => x.id === sec.dataset.id);
    if (b.dataset.do === 'remove') {
      l.items = l.items.filter((i) => i.href !== b.dataset.href);
      store(s); draw();
    } else if (b.dataset.do === 'delete') {
      // Two presses, no dialog: the button asks first.
      if (b.dataset.sure) { s.lists = s.lists.filter((x) => x !== l); store(s); draw(); }
      else { b.dataset.sure = '1'; b.textContent = l.items.length ? `Delete ${l.items.length} ${l.items.length === 1 ? 'link' : 'links'}?` : 'Delete?'; b.classList.add('cl-sure'); }
    } else if (b.dataset.do === 'rename') {
      const h = sec.querySelector('.h2');
      h.outerHTML = `<form class="cl-rename"><input class="field" name="label" value="${esc(l.name)}" aria-label="Name" maxlength="80" autocomplete="off" /><button class="btn">Done</button></form>`;
      const f = sec.querySelector('.cl-rename');
      sec.querySelector('.cl-tools').hidden = true;
      f.elements.label.focus(); f.elements.label.select();
    }
  });
  root.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const name = f.elements.label.value.trim();
    const s = load();
    if (f.classList.contains('cl-rename')) {
      const l = s.lists.find((x) => x.id === f.closest('[data-id]').dataset.id);
      if (name) l.name = name;
    } else if (name) s.lists.push({ id: uid(), name, items: [] });
    store(s); draw();
  });
  root.addEventListener('change', async (e) => {
    const f = e.target.closest('[data-file]')?.files?.[0];
    if (!f) return;
    said = await importFile(f);
    draw();
  });
  // Another tab saved something: show it.
  addEventListener('storage', (e) => { if (e.key === KEY) draw(); });
  draw();
}

// ---- export and import: a JSON file of links and labels, so a reader can move or keep them
// Marks and bookmarks ride in the same file under "marks" and "bookmarks"; an older file simply has none.
export const exportData = () => {
  const s = load();
  return { lectern_saved: 1, exported: new Date().toISOString(), lists: s.lists, bookmarks: s.bookmarks, marks: s.marks };
};
function exportFile() {
  const blob = new Blob([JSON.stringify(exportData(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lectern-saved-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Only what a saved link can be: a path on this site under /d/, and short plain strings.
// Everything is escaped when drawn; the file's own markup and fields are never used as given.
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const pathOk = (h) => typeof h === 'string' && h.length < 600 && /^\/d\/[A-Za-z0-9._~%-]+\/[A-Za-z0-9._~%\/-]+$/.test(h) && !h.includes('//') && !h.includes('/../');
// A mark's link is a reader address, with at most the words to highlight (?q=…).
const markHrefOk = (h) => {
  if (typeof h !== 'string' || h.length > 4000) return false;
  const [path, query, ...rest] = h.split('?');
  return !rest.length && pathOk(path) && (query === undefined || /^q=[A-Za-z0-9._~%!*'()-]*$/.test(query));
};
// The fields a mark keeps, cleaned: the same check for one made in the reader and one imported.
const markOk = (m) => {
  if (!m || typeof m !== 'object' || !markHrefOk(m.href)) return null;
  const words = text(m.text, MARK_MAX + 1);
  if (!words) return null;
  const cite = citeOf(m.href.split('?')[0]);
  return { text: words.slice(0, MARK_MAX), cut: !!m.cut || words.length > MARK_MAX, href: m.href, title: text(m.title, 300) || cite, by: text(m.by, 300), place: text(m.place, 100), credit: text(m.credit, 500) || cite, cite };
};

// A bookmark is a reader address with a page or paragraph at its end, and nothing after it.
const bookmarkOk = (b) => {
  if (!b || typeof b !== 'object' || !pathOk(b.href) || !/\/[vr]\d+\/[pb]\d+$/.test(b.href)) return null;
  const cite = citeOf(b.href);
  return { href: b.href, cite, title: text(b.title, 300) || cite.split('/')[0], by: text(b.by, 300), place: text(b.place, 100) || cite.split('/').pop() };
};

export async function importFile(file) {
  if (file.size > 2_000_000) return 'That file is too large to be a Saved export.';
  let data;
  try { data = JSON.parse(await file.text()); } catch { return 'That file is not JSON.'; }
  if (!data || typeof data !== 'object' || !(Array.isArray(data.lists) || Array.isArray(data.marks) || Array.isArray(data.bookmarks))) return 'That file is not a Saved export.';
  const s = load();
  let links = 0, lists = 0, skipped = 0, marks = 0, pages = 0;
  for (const raw of (Array.isArray(data.bookmarks) ? data.bookmarks : []).slice(0, 5000)) {
    const b = bookmarkOk(raw);
    if (!b) { skipped++; continue; }
    if (s.bookmarks.some((x) => x.href === b.href)) continue;
    s.bookmarks.push({ ...b, id: uid(), at: Number.isFinite(raw.at) ? raw.at : Date.now() });
    pages++;
  }
  s.bookmarks.sort((a, b) => b.at - a.at);
  for (const raw of (Array.isArray(data.lists) ? data.lists : []).slice(0, 500)) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) { skipped++; continue; }
    const name = raw.id === FAV ? 'Favorites' : text(raw.name, 80);
    if (!name) { skipped++; continue; }
    let l = raw.id === FAV ? s.lists.find((x) => x.id === FAV) : s.lists.find((x) => x.id !== FAV && x.name.toLowerCase() === name.toLowerCase());
    if (!l) { l = { id: uid(), name, items: [] }; s.lists.push(l); lists++; }
    for (const it of raw.items.slice(0, 5000)) {
      if (!it || !pathOk(it.href)) { skipped++; continue; }
      if (l.items.some((i) => i.href === it.href)) continue;
      l.items.push({ href: it.href, title: text(it.title, 300) || citeOf(it.href), sub: text(it.sub, 300), cite: citeOf(it.href), at: Number.isFinite(it.at) ? it.at : Date.now() });
      links++;
    }
  }
  for (const raw of (Array.isArray(data.marks) ? data.marks : []).slice(0, 5000)) {
    const m = markOk(raw);
    if (!m) { skipped++; continue; }
    if (s.marks.some((x) => x.href === m.href && x.text === m.text)) continue;
    s.marks.push({ ...m, id: uid(), at: Number.isFinite(raw.at) ? raw.at : Date.now() });
    marks++;
  }
  s.marks.sort((a, b) => b.at - a.at);
  store(s);
  const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
  return `Imported ${n(links, 'link')}${pages ? `, ${n(pages, 'bookmark')}` : ''}${marks ? `, ${n(marks, 'mark')}` : ''}${lists ? `, ${n(lists, 'new collection')}` : ''}${skipped ? `; ${skipped} skipped` : ''}.`;
}

function css() {
  const style = document.createElement('style');
  style.textContent = `
.cl-pop { position: fixed; z-index: 30; width: 18rem; padding: 6px; display: grid; gap: 6px; background: var(--pop); border-radius: var(--r-panel); box-shadow: var(--shadow-pop); }
.cl-what { padding: var(--s-2) var(--s-3) 0; color: var(--ink-2); font-size: var(--t-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-lists { display: grid; max-height: 50vh; overflow: auto; }
.cl-lists button { display: flex; align-items: center; gap: var(--s-3); width: 100%; min-height: var(--plate); padding: var(--s-2) var(--s-3); border-radius: 6px; text-align: left; }
.cl-lists button:hover { background: var(--fill-2); }
.cl-box { display: inline-grid; place-items: center; flex: none; width: 18px; height: 18px; border-radius: 5px; box-shadow: inset 0 0 0 1.5px var(--ink-3); }
[aria-checked='true'] .cl-box { background: var(--ink); color: var(--desk); box-shadow: none; }
.cl-box .i { stroke-width: 2.2; }
.cl-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-n { color: var(--ink-3); font-size: var(--t-12); }
.cl-new { display: flex; gap: 6px; }
.cl-new .field { flex: 1; min-width: 0; height: var(--plate); }
.cl-new .btn { height: var(--plate); }
.cl-all { display: flex; align-items: center; justify-content: space-between; min-height: var(--plate); padding: 0 var(--s-2) 0 var(--s-3); border-radius: 6px; color: var(--ink-2); }
.cl-all:hover { background: var(--fill-2); color: var(--ink); }
@media (max-width: 699px) {
  .cl-pop { left: 8px; right: 8px; bottom: 8px; width: auto; padding: 8px; padding-bottom: max(8px, env(safe-area-inset-bottom)); }
}
.cl-sec { margin-top: var(--s-7); }
.head + .cl-sec { margin-top: var(--s-3); }
.cl-pop :focus-visible { outline-offset: -2px; }
.cl-head { display: flex; align-items: center; gap: var(--s-3); min-height: var(--control); margin-bottom: var(--s-3); }
.cl-head .cl-n { font-size: var(--t-14); }
.cl-tools { display: flex; margin-left: auto; }
.cl-tools .cl-sure, .cl-tools .cl-sure:hover { color: var(--no); }
.cl-rename { display: flex; gap: var(--s-2); flex: 1; max-width: 28rem; }
.cl-items { display: grid; margin-inline: calc(-1 * var(--s-3)); }
.cl-items li { display: flex; align-items: center; gap: var(--s-2); border-radius: var(--r-ctl); transition: background var(--d-fast) var(--ease); }
.cl-items li:hover { background: var(--fill); }
.cl-items a { flex: 1; min-width: 0; display: grid; gap: 2px; padding: var(--s-3); }
.cl-items .name { font-weight: 500; }
.cl-items .sub:empty { display: none; }
.cl-items .sub { color: var(--ink-2); }
.cl-marks .mk { quotes: '“' '”'; font: 400 var(--t-16)/var(--read-lh) var(--read); overflow-wrap: anywhere; }
.cl-marks .sub { font-size: var(--t-14); }
.cl-book { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s-2); margin: var(--s-4) 0 var(--s-1); font: 500 var(--t-16)/1.3 var(--sans); }
.cl-book .muted { font-weight: 400; font-size: var(--t-14); }
.cl-head + .cl-book { margin-top: 0; }
.cl-bm a { grid-template-columns: auto minmax(0, 1fr); column-gap: var(--s-3); align-items: center; }
.cl-bm a .i { color: var(--accent); --icon-fill: currentColor; }
.cl-bm .cite { grid-column: 2; }
.cl-items .cite { color: var(--ink-3); font-size: var(--t-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-items .ib { margin-right: var(--s-3); }
.cl-empty { padding-block: var(--s-2); }
.cl-new-page { margin-top: var(--s-7); max-width: 28rem; }
.cl-new-page .field, .cl-new-page .btn { height: var(--control); }
.cl-io { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-1) var(--s-2); margin: var(--s-5) 0 0 calc(-1 * var(--s-3)); }
.cl-io [data-io] { padding-left: var(--s-2); }
@media (max-width: 699px) { .cl-items a { padding-inline: 8px; } .cl-items { margin-inline: -8px; } .cl-items .ib { margin-right: 0; } .cl-head { flex-wrap: wrap; gap: 0 var(--s-3); } .cl-tools { flex-basis: 100%; margin-left: calc(-1 * var(--s-3)); } }`;
  document.head.append(style);
}
