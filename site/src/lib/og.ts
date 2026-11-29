// Link preview cards, drawn at build time with Satori and resvg. 1200 x 630: a page on the dark desk.
// The footer is the wordmark and nothing else.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) => fs.readFileSync(require.resolve(`@fontsource/${pkg}/files/${file}`));
const fonts = [
  { name: 'Sans', data: font('geist', 'geist-latin-400-normal.woff'), weight: 400 as const, style: 'normal' as const },
  { name: 'Sans', data: font('geist', 'geist-latin-500-normal.woff'), weight: 500 as const, style: 'normal' as const },
  { name: 'Serif', data: font('newsreader', 'newsreader-latin-400-normal.woff'), weight: 400 as const, style: 'normal' as const },
];

const MARK_SVG = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 56 56"><path fill="#e3bb4d" d="M21 9L31 13v8L21 16zM43 9L33 13v8L43 16z"/><path fill="#17150f" d="M13 26h38l-5 7H18z"/><path fill="#17150f" fill-rule="evenodd" d="M21 36h22v20H21zM27 41v10h10V41z"/></svg>')}`;
const INK = '#17150f', INK2 = '#4f4a40', DESK = '#0d0d0c', PAPER = '#fbfaf6', MARK = '#f2d88a', PENCIL = '#9c2b1e';

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false | undefined)[]): Node => ({
  type, props: { style: { display: 'flex', ...style }, children: children.filter((c) => c !== null && c !== false && c !== undefined) },
});
const clip = (text: string, max: number) => (text.length > max ? text.slice(0, text.lastIndexOf(' ', max)) + '…' : text);

export interface Card {
  rubric: string;
  title: string;
  /** A mark before the line under the title: verified, rejected, or none. */
  state?: 'verified' | 'rejected' | 'cited';
  line?: string;
  detail?: string;
  quote?: boolean;
}

// A sheet of paper on the desk. The line under the title carries the mark: highlighted when the
// words are on the page, red and struck when they are not.
export async function renderCard(card: Card): Promise<Uint8Array<ArrayBuffer>> {
  const size = card.title.length > 150 ? 38 : card.title.length > 90 ? 46 : card.title.length > 50 ? 56 : 68;
  const line = card.line
    ? h('div', { alignSelf: 'flex-start', fontFamily: 'Sans', fontWeight: 500, fontSize: 30, padding: '4px 12px', borderRadius: 4, marginLeft: -12,
        color: card.state === 'rejected' ? PENCIL : INK, background: card.state === 'verified' ? MARK : card.state === 'rejected' ? 'rgba(163,32,12,0.1)' : 'rgba(14,22,33,0.09)' }, card.line)
    : null;
  const tree = h('div', { width: 1200, height: 630, background: DESK, color: INK, padding: '44px 56px 0' },
    h('div', { width: 1088, height: 586, background: PAPER, borderRadius: 6, padding: '52px 64px 0', flexDirection: 'column', boxShadow: '0 12px 34px rgba(0,0,0,0.65)' },
      h('div', { fontFamily: 'Sans', fontSize: 26, color: INK2 }, clip(card.rubric, 70)),
      h('div', { fontFamily: 'Serif', fontWeight: 400, fontSize: size * 1.08, lineHeight: 1.12, marginTop: 22, letterSpacing: -size * 0.015, flexGrow: 1, width: 960 }, card.quote ? `“${clip(card.title, 210)}”` : clip(card.title, 210)),
      line,
      card.detail ? h('div', { fontFamily: 'Sans', fontSize: 26, color: INK2, marginTop: 12 }, clip(card.detail, 70)) : null,
      h('div', { alignItems: 'center', gap: 12, fontFamily: 'Sans', fontWeight: 500, fontSize: 28, margin: '20px 0 76px' },
        ({ type: 'img', props: { src: MARK_SVG, width: 34, height: 34 } } as Node),
        'Lectern'),
    ),
  );
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts });
  return new Uint8Array(new Resvg(svg).render().asPng());
}

export const png = (bytes: Uint8Array<ArrayBuffer>) => new Response(bytes, { headers: { 'Content-Type': 'image/png' } });
