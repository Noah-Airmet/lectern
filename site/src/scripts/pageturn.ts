// Page by page: turning the page, as in the GSA reader (wirePageTurns there). A sideways drag lifts
// the page's edge and the fold follows the finger; let go and the turn finishes, or the page lies
// back down. A tap on the outer quarter, the arrow keys, the side buttons and a trackpad swipe play
// the same turn. With reduced motion the same gestures turn the page with no picture.
//
// The page itself is never animated. The turn is drawn by an overlay (.r-curl) from copies of the
// page pictures: the page you are leaving, the page beneath it, and the back of the lifted leaf.
// The reader is told to change page once a turn is committed, under the overlay, and the overlay
// leaves when the new page's picture is drawn. Any turn can be cut short (by the next turn, a jump, a
// resize, a hidden tab) by finishing it at once, so no input waits on an animation.
import { easeInOut, easeOut, foldClip, foldMirror, tapZone, turnCommits } from '../lib/turn';

type Box = { x: number; y: number; w: number; h: number };
export interface TurnHost {
  /** Page by page is on. */
  on(): boolean;
  /** The band the pages sit in. */
  band: HTMLElement;
  /** The pages on screen now, and the ones a turn in `dir` would show ([] past either end). */
  pages(): number[];
  next(dir: 1 | -1): number[];
  /** A page's figure; its <img> is the picture. */
  sheet(n: number): HTMLElement | null;
  /** Width over height of page n. */
  ratio(n: number): number;
  /** Show page n at once (the turn is committed). */
  go(n: number): void;
  /** The bars: show or hide them (a tap in the middle). */
  toggleChrome(): void;
}

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

export function wireTurns(host: TurnHost) {
  const band = host.band;
  const pannable = () => { const d = band.scrollWidth - band.clientWidth; return d > 32 ? d : 0; };
  const drawn = (n: number) => { const img = host.sheet(n)?.querySelector('img'); return !img || (img.complete && img.naturalWidth > 0) || host.sheet(n)!.classList.contains('noimg'); };
  const boxOf = (n: number): Box | null => {
    const r = host.sheet(n)?.getBoundingClientRect();
    return r && r.width > 0 && r.height > 0 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  };
  const bounds = (boxes: Box[]): Box => {
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  };
  // The pages the reader will show next, laid out as it will: the same width, side by side, centred where the current ones are.
  const layOut = (pages: number[], around: Box, width: number, gap: number): Box[] => {
    const sizes = pages.map((n) => ({ w: width, h: width / host.ratio(n) }));
    const all = sizes.reduce((s, p) => s + p.w, 0) + gap * (sizes.length - 1);
    const cx = around.x + around.w / 2, cy = around.y + around.h / 2;
    let x = cx - all / 2;
    return sizes.map((p) => { const b = { x, y: cy - p.h / 2, w: p.w, h: p.h }; x += p.w + gap; return b; });
  };

  // A page in the overlay: its picture, or plain paper until it arrives.
  function pageEl(n: number, box: Box, origin: { x: number; y: number }, opts: { mirror?: boolean; wash?: boolean } = {}) {
    const el = document.createElement('div');
    el.className = 'r-cpg';
    el.style.cssText = `left:${box.x - origin.x}px;top:${box.y - origin.y}px;width:${box.w}px;height:${box.h}px${opts.mirror ? ';transform:scaleX(-1)' : ''}`;
    const paper = document.createElement('div');
    paper.className = 'r-cin';
    const src = host.sheet(n)?.querySelector('img');
    if (src && !host.sheet(n)!.classList.contains('noimg')) {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'sync';
      img.src = src.currentSrc || src.src;
      paper.append(img);
    }
    if (opts.wash) { const w = document.createElement('i'); w.className = 'r-cwash'; paper.append(w); }
    el.append(paper);
    return el;
  }

  /* A scene is one turn, drawn at any point p from 0 (the leaf lies flat on the right) to 1 (it has
     turned over onto the left). A turn forward goes 0 → 1, a turn back 1 → 0. Two shapes:
     - leaf: a two-page spread. The right-hand page lifts and turns about the spine; its back is the next spread's left page.
     - sheet: anything else. The whole page turns about its left edge, its back plain paper with the print showing through. */
  function buildScene(dir: 1 | -1) {
    const cur = host.pages();
    const tgt = host.next(dir);
    if (!cur.length || !tgt.length) return null;
    const curBoxes = cur.map(boxOf);
    if (curBoxes.some((b) => !b)) return null;
    const cb = curBoxes as Box[];
    const area = band.getBoundingClientRect();
    const gap = cb.length === 2 ? cb[1].x - cb[0].x - cb[0].w : 18;
    const tgtBoxes = layOut(tgt, bounds(cb), cb[0].w, cb.length === 2 ? gap : 10);
    const all = [...cb, ...tgtBoxes];
    const leaf = cur.length === 2 && tgt.length === 2 && all.every((b) => Math.abs(b.w - all[0].w) < 2 && Math.abs(b.h - all[0].h) < 2);
    // forward: from = what you see now; backward: the same turn, played in reverse
    const [fromP, fromB, toP, toB] = dir > 0 ? [cur, cb, tgt, tgtBoxes] : [tgt, tgtBoxes, cur, cb];

    const root = document.createElement('div');
    root.className = 'r-curl';
    root.setAttribute('aria-hidden', 'true');
    root.style.cssText = `left:${area.left}px;top:${area.top}px;width:${area.width}px;height:${area.height}px`;
    const origin = { x: area.left, y: area.top };
    const base = document.createElement('div');
    base.className = 'r-cbase';
    const front = document.createElement('div'), back = document.createElement('div');
    front.className = 'r-cface'; back.className = 'r-cface back';
    // the leaf's shadow falls on the pages beneath, not on the desk
    const castBox = document.createElement('div');
    castBox.className = 'r-ccast';
    const cast = document.createElement('i'), shadeF = document.createElement('i'), shadeB = document.createElement('i');
    cast.className = 'r-cshade cast'; shadeF.className = 'r-cshade front'; shadeB.className = 'r-cshade back';

    let sheet: Box;   // the box that turns, on screen
    if (leaf) {
      sheet = fromB[1];
      base.append(pageEl(fromP[0], fromB[0], origin), pageEl(toP[1], toB[1], origin));
      front.append(pageEl(fromP[1], sheet, sheet));
      back.append(pageEl(toP[0], sheet, sheet, { mirror: true }));
    } else {
      sheet = bounds(fromB);
      toP.forEach((n, i) => base.append(pageEl(n, toB[i], origin)));
      fromP.forEach((n, i) => {
        front.append(pageEl(n, fromB[i], sheet));
        back.append(pageEl(n, fromB[i], sheet, { wash: true }));
      });
    }
    for (const face of [front, back]) face.style.cssText = `left:${sheet.x - origin.x}px;top:${sheet.y - origin.y}px;width:${sheet.w}px;height:${sheet.h}px`;
    front.append(shadeF); back.append(shadeB);
    const under = bounds(leaf ? [fromB[0], toB[1]] : toB);
    castBox.style.cssText = `left:${under.x - origin.x}px;top:${under.y - origin.y}px;width:${under.w}px;height:${under.h}px`;
    castBox.append(cast);
    root.append(base, castBox, front, back);
    document.body.append(root);

    const W = sheet.w, H = sheet.h;
    const poly = (pts: [number, number][]) => 'polygon(' + pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',') + ')';
    const strip = (el: HTMLElement, x: number, y: number, t: number, width: number, alpha: number, leftward: boolean) => {
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${-Math.atan(t)}rad)${leftward ? ' scaleX(-1)' : ''} translateY(-50%) scaleX(${(Math.max(0, width) / 100).toFixed(3)})`;
      el.style.opacity = Math.max(0, Math.min(1, alpha)).toFixed(3);
    };
    return {
      root, leaf, width: W,
      paint(p: number, tilt: number) {
        const fx = W * (1 - p), lift = Math.sin(Math.PI * p);
        const t = tilt * Math.sqrt(Math.max(0, lift));
        front.style.clipPath = poly(foldClip(W, H, fx, t, true));
        back.style.clipPath = poly(foldClip(W, H, fx, t, false));
        back.style.transform = `matrix(${foldMirror(H, fx, t).map((n) => n.toFixed(4)).join(',')})`;
        // a lone sheet turned past three-quarters is lying off its left edge, over the desk: let it go
        back.style.opacity = leaf ? '1' : Math.min(1, (1 - p) / 0.2).toFixed(3);
        strip(shadeF, fx, H / 2, t, Math.min(W * 0.12, 56), Math.min(1, p * 10) * 0.9, true);
        strip(shadeB, fx, H / 2, t, W - fx, Math.min(1, p * 10) * (leaf ? 1 : Math.min(1, (1 - p) / 0.2)), false);
        strip(cast, sheet.x - under.x + fx, sheet.y - under.y + H / 2, t, 16 + W * 0.3 * lift, Math.sqrt(lift), false);
      },
      remove() { root.remove(); },
    };
  }

  /* -- one turn at a time -- */
  type Scene = NonNullable<ReturnType<typeof buildScene>>;
  type Turn = { scene: Scene | null; dir: 1 | -1; target: number[]; q: number; tilt: number; state: 'drag' | 'settle' | 'land'; raf: number; timer: number; commit?: boolean; committed?: boolean };
  let turn: Turn | null = null;
  let bounce: { timer: number } | null = null;
  const pOf = (tr: Turn) => (tr.dir > 0 ? tr.q : 1 - tr.q);
  const show = (tr: Turn, q: number) => { tr.q = Math.max(0, Math.min(1, q)); tr.scene?.paint(pOf(tr), tr.tilt); };
  function begin(dir: 1 | -1, tilt: number): Turn | null {
    finish();
    if (!host.on()) return null;
    const target = host.next(dir);
    if (!target.length) return null;
    const scene = reduced.matches ? null : buildScene(dir);
    if (!scene && !reduced.matches) return null;
    turn = { scene, dir, target, q: 0, tilt, state: 'drag', raf: 0, timer: 0 };
    show(turn, 0);
    return turn;
  }
  // the reader changes page under the overlay, the moment a turn is committed
  function commitPage(tr: Turn) {
    if (tr.committed) return;
    tr.committed = true;
    host.go(tr.target[0]);
  }
  function settle(tr: Turn, commit: boolean, ms: number, ease: (k: number) => number) {
    tr.state = 'settle';
    tr.commit = commit;
    if (commit) commitPage(tr);
    cancelAnimationFrame(tr.raf); clearTimeout(tr.timer);
    const from = tr.q, to = commit ? 1 : 0, t0 = performance.now();
    if (!tr.scene || ms <= 0 || from === to) return settled(tr);
    const stepFrame = (now: number) => {
      if (turn !== tr) return;
      const k = Math.min(1, (now - t0) / ms);
      show(tr, from + (to - from) * ease(k));
      if (k < 1) tr.raf = requestAnimationFrame(stepFrame); else settled(tr);
    };
    tr.raf = requestAnimationFrame(stepFrame);
    // frames can stop (a hidden tab, a busy phone); the turn still ends
    tr.timer = window.setTimeout(() => settled(tr), ms + 250);
  }
  function settled(tr: Turn) {
    if (turn !== tr || tr.state === 'land') return;
    cancelAnimationFrame(tr.raf); clearTimeout(tr.timer);
    show(tr, tr.commit ? 1 : 0);
    if (!tr.commit || !tr.scene) return end(tr);
    // hold the finished picture until the page beneath it is drawn
    tr.state = 'land';
    const t0 = performance.now();
    const check = () => {
      if (turn !== tr) return;
      if (host.pages().every(drawn) || performance.now() - t0 > 1500) {
        tr.scene!.root.classList.add('out');
        tr.timer = window.setTimeout(() => end(tr), 130);
      } else tr.timer = window.setTimeout(check, 40);
    };
    check();
  }
  function end(tr: Turn) {
    if (turn !== tr) return;
    cancelAnimationFrame(tr.raf); clearTimeout(tr.timer);
    tr.scene?.remove();
    turn = null;
  }
  // bring whatever is on screen to rest now: a turn being dragged lies back down, one let go completes
  function finish() {
    if (bounce) { clearTimeout(bounce.timer); band.classList.remove('r-spring'); band.style.removeProperty('transform'); bounce = null; }
    const tr = turn;
    if (!tr) return;
    if (tr.state === 'drag') tr.commit = false;
    if (tr.commit) commitPage(tr);
    turn = null;
    cancelAnimationFrame(tr.raf); clearTimeout(tr.timer);
    tr.scene?.remove();
  }
  /** A turn played for you: taps, keys, buttons, trackpad swipes. Returns false at either end. */
  function turnPage(dir: 1 | -1): boolean {
    const tr = begin(dir, -0.08 * dir);
    if (!tr) {
      // reduced motion, or a page not yet laid out: turn with no picture
      if (host.on() && host.next(dir).length) { host.go(host.next(dir)[0]); return true; }
      return false;
    }
    settle(tr, true, tr.scene?.leaf ? 620 : 560, easeInOut);
    return true;
  }
  // at the first or last page, the page gives a little and springs back
  function stretch(dx: number) {
    if (!bounce) bounce = { timer: 0 };
    clearTimeout(bounce.timer);
    band.classList.remove('r-spring');
    const d = Math.sign(dx) * Math.min(56, Math.abs(dx) * 0.22);
    band.style.transform = `translateX(${d.toFixed(1)}px)`;
  }
  function unstretch() {
    if (!bounce) return;
    const b = bounce;
    requestAnimationFrame(() => {
      band.classList.add('r-spring');
      band.style.removeProperty('transform');
      b.timer = window.setTimeout(() => { if (bounce === b) { band.classList.remove('r-spring'); bounce = null; } }, 340);
    });
  }

  /* -- a drag, from a finger or a mouse -- */
  type Grip = { id: number | 'mouse'; x: number; y: number; t: number; mode: null | 'turn' | 'stretch' | 'native'; dir: number; track: [number, number][]; pointer?: number };
  let g: Grip | null = null;
  const selecting = () => !!String(getSelection() || '');
  const tiltAt = (dir: number, y: number) => { const r = band.getBoundingClientRect(); return dir * Math.max(-0.12, Math.min(0.12, ((r.top + r.height / 2 - y) / r.height) * 0.3)); };
  function press(id: Grip['id'], x: number, y: number) {
    // a finger down catches a turn in flight: let it finish where it was headed
    if (turn && turn.state === 'settle') settled(turn);
    g = { id, x, y, t: performance.now(), mode: null, dir: 0, track: [[x, performance.now()]] };
  }
  // true when the move is ours (the caller then stops native scrolling)
  function drag(x: number, y: number): boolean {
    if (!g || g.mode === 'native') return false;
    const dx = x - g.x, dy = y - g.y, now = performance.now();
    g.track.push([x, now]);
    while (g.track.length > 2 && now - g.track[0][1] > 100) g.track.shift();
    if (!g.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return false;
      if (!host.on() || Math.abs(dx) < Math.abs(dy) * 1.2 || selecting()) { g.mode = 'native'; return false; }
      // a magnified page pans first; only from its edge does a drag turn
      const pan = pannable();
      if (pan && (dx < 0 ? band.scrollLeft < pan - 1 : band.scrollLeft > 1)) { g.mode = 'native'; return false; }
      g.mode = 'turn';
      getSelection()?.removeAllRanges();
    }
    const dir: 1 | -1 = dx < 0 ? 1 : -1;
    if (g.mode === 'turn' && dir !== g.dir) {
      // first move, or the drag crossed back over where it began
      if (Math.abs(dx) < 4 && g.dir) return true;
      g.dir = dir;
      if (!begin(dir, tiltAt(dir, y))) { finish(); g.mode = 'stretch'; }
    }
    if (g.mode === 'stretch') {
      // the other way may still turn
      const other: 1 | -1 = dx < 0 ? 1 : -1;
      const tr = other !== g.dir ? begin(other, 0) : null;
      if (tr) { g.mode = 'turn'; g.dir = tr.dir; }
      else { stretch(dx); return true; }
    }
    if (turn && turn.state === 'drag') {
      turn.tilt = tiltAt(turn.dir, y);
      show(turn, Math.abs(dx) / ((turn.scene?.width || band.clientWidth) * 0.9));
    }
    return true;
  }
  function lift(x: number, cancelled: boolean) {
    const s = g; g = null;
    if (!s) return;
    if (s.mode === 'stretch') { unstretch(); return; }
    const tr = turn;
    if (s.mode !== 'turn' || !tr || tr.state !== 'drag') return;
    const [x0, t0] = s.track[0], dt = Math.max(1, performance.now() - t0);
    const v = ((x - x0) / dt) * (tr.dir > 0 ? -1 : 1);
    const commit = !cancelled && turnCommits(tr.q, v);
    const left = commit ? 1 - tr.q : tr.q, w = tr.scene?.width || band.clientWidth;
    // keep the flick's speed, never slower than a calm settle
    const ms = Math.max(140, Math.min(140 + left * 380, v > 0.2 ? (3 * left * w * 0.9) / v : Infinity));
    settle(tr, commit, ms, easeOut);
  }
  function abandon() {
    const s = g; g = null;
    if (s?.mode === 'stretch') unstretch();
    if (turn?.state === 'drag') settle(turn, false, 200, easeOut);
  }
  // a tap: the outer quarters turn, the middle brings the bars and back
  function tap(x: number) {
    const r = band.getBoundingClientRect();
    const zone = host.on() ? tapZone(x, r.left, r.width) : 0;
    if (zone) turnPage(zone);
    else host.toggleChrome();
  }
  const ignore = (t: EventTarget | null) => !(t instanceof Element) || !band.contains(t) || !!t.closest('a, button, input, textarea, select, .selpop');

  // fingers
  addEventListener('touchstart', (e) => {
    if (e.touches.length > 1) { abandon(); return; }   // a pinch is the browser's
    g = null;
    if (ignore(e.target) || selecting()) return;
    const t = e.touches[0];
    press(t.identifier, t.clientX, t.clientY);
  }, { capture: true, passive: true });
  addEventListener('touchmove', (e) => {
    if (!g || g.id === 'mouse') return;
    if (e.touches.length > 1) { abandon(); return; }
    const t = [...e.touches].find((t) => t.identifier === g!.id);
    if (!t) { abandon(); return; }
    if (drag(t.clientX, t.clientY) && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  addEventListener('touchend', (e) => {
    if (!g || g.id === 'mouse') return;
    const t = [...e.changedTouches].find((t) => t.identifier === g!.id);
    if (!t) return;
    if (!g.mode && performance.now() - g.t < 350 && !selecting()) {
      const x = g.x; g = null;
      // the tap's own click would land on whatever the turn put there
      if (e.cancelable) e.preventDefault();
      tap(x);
      return;
    }
    lift(t.clientX, false);
  }, { capture: true, passive: false });
  addEventListener('touchcancel', () => { if (g && g.id !== 'mouse') abandon(); }, { capture: true, passive: true });

  // the mouse: drags from the outer quarters, so the middle stays free for selecting words; a click
  // in the middle (no drag, no selection) shows or hides the bars
  let dragged = false;
  band.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !host.on() || ignore(e.target)) return;
    const r = band.getBoundingClientRect();
    if (!tapZone(e.clientX, r.left, r.width)) return;
    e.preventDefault();
    press('mouse', e.clientX, e.clientY);
    g!.pointer = e.pointerId;
    dragged = false;
  });
  band.addEventListener('pointermove', (e) => {
    if (g?.id !== 'mouse' || e.pointerId !== g.pointer) return;
    if (drag(e.clientX, e.clientY) && !dragged) {
      dragged = true;
      try { band.setPointerCapture(e.pointerId); } catch {}
    }
  });
  const mouseUp = (e: PointerEvent) => {
    if (g?.id !== 'mouse' || e.pointerId !== g.pointer) return;
    if (e.type === 'pointercancel') abandon();
    else lift(e.clientX, false);
  };
  addEventListener('pointerup', mouseUp, true);
  addEventListener('pointercancel', mouseUp, true);
  band.addEventListener('click', (e) => { if (dragged) { dragged = false; e.preventDefault(); e.stopPropagation(); } }, true);

  // a trackpad's sideways swipe: one turn per swipe, its momentum included
  let wheelSum = 0, wheelHeld = false, wheelT = 0;
  band.addEventListener('wheel', (e) => {
    if (!host.on() || e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const pan = pannable();
    if (pan && (e.deltaX > 0 ? band.scrollLeft < pan - 1 : band.scrollLeft > 1)) return;
    e.preventDefault();
    clearTimeout(wheelT);
    wheelT = window.setTimeout(() => { wheelHeld = false; wheelSum = 0; }, 200);
    if (wheelHeld) return;
    wheelSum += e.deltaX;
    if (Math.abs(wheelSum) > 40) { wheelHeld = true; turnPage(wheelSum > 0 ? 1 : -1); }
  }, { passive: false });

  // anything that moves the page under a turn ends the turn first
  const stop = () => { g = null; finish(); };
  addEventListener('blur', stop);
  addEventListener('pagehide', stop);
  addEventListener('resize', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  return { turnPage, stop, busy: () => !!turn };
}
