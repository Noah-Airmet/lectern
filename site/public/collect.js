// Saved: Favorites and named collections of links, kept in this browser (localStorage) and
// nowhere else. Loaded only when someone presses Save or opens /collections; the layout's
// click handler imports it. A collection holds a link and a label, never a copy of the text.
const KEY = 'lectern.saved';
const FAV = 'fav';

const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.lists)) return s;
  } catch {}
  return { lists: [{ id: FAV, name: 'Favorites', items: [] }] };
};
const store = (s) => {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
};
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const icon = (name, small = true) => `<svg class="i${small ? ' i-sm' : ''}" aria-hidden="true"><use href="/icons.svg#${name}"></use></svg>`;
const uid = () => Math.random().toString(36).slice(2, 9);
// /d/npnf2/04-x/r1/p362 -> npnf2:04-x/r1/p362
const citeOf = (href) => href.replace(/^\/d\/([^/]+)\//, '$1:');

css();

// What a Save button stands for: its data-* if it has them, else the page it is on (the reader).
function itemOf(button) {
  const d = button.dataset;
  const href = d.href || location.pathname;
  return { href, title: d.title || document.title.replace(/ · Lectern$/, ''), sub: d.sub || '', cite: citeOf(href) };
}
const has = (s, href) => s.lists.some((l) => l.items.some((i) => i.href === href));
export const mark = (button) => button.setAttribute('aria-pressed', String(has(load(), itemOf(button).href)));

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
  const draw = () => {
    const s = load();
    const count = s.lists.reduce((n, l) => n + l.items.length, 0);
    root.innerHTML = `
      <header class="head"><h1 class="title">Saved</h1><p class="muted">${count ? `${count} ${count === 1 ? 'link' : 'links'} · ` : ''}On this device only</p></header>
      ${s.lists.map((l) => `
        <section class="cl-sec" data-id="${esc(l.id)}" aria-label="${esc(l.name)}">
          <div class="cl-head">
            <h2 class="h2">${esc(l.name)}</h2><span class="muted cl-n">${l.items.length || ''}</span>
            ${l.id === FAV ? '' : `<span class="cl-tools"><button class="btn btn-quiet" data-do="rename">Rename</button><button class="btn btn-quiet" data-do="delete">Delete</button></span>`}
          </div>
          ${l.items.length ? `<ul class="cl-items">${l.items.map((i) => `
            <li><a href="${esc(i.href)}"><span class="name">${esc(i.title)}</span><span class="sub">${esc(i.sub)}</span><code class="cite">${esc(i.cite)}</code></a><button class="ib" data-do="remove" data-href="${esc(i.href)}" aria-label="Remove ${esc(i.title)}">${icon('close', false)}</button></li>`).join('')}</ul>`
            : `<p class="muted cl-empty">${l.id === FAV && !count ? 'Nothing saved yet. Save a book, an article or a page from its record or the reader.' : 'Empty'}</p>`}
        </section>`).join('')}
      <form class="cl-new cl-new-page"><input class="field" name="label" placeholder="New collection" aria-label="New collection" autocomplete="off" maxlength="80" /><button class="btn">Add</button></form>`;
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-do]');
    if (!b) return;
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
  // Another tab saved something: show it.
  addEventListener('storage', (e) => { if (e.key === KEY) draw(); });
  draw();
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
.cl-items .cite { color: var(--ink-3); font-size: var(--t-12); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl-items .ib { margin-right: var(--s-3); }
.cl-empty { padding-block: var(--s-2); }
.cl-new-page { margin-top: var(--s-7); max-width: 28rem; }
.cl-new-page .field, .cl-new-page .btn { height: var(--control); }
@media (max-width: 699px) { .cl-items a { padding-inline: 8px; } .cl-items { margin-inline: -8px; } .cl-items .ib { margin-right: 0; } .cl-head { flex-wrap: wrap; gap: 0 var(--s-3); } .cl-tools { flex-basis: 100%; margin-left: calc(-1 * var(--s-3)); } }`;
  document.head.append(style);
}
