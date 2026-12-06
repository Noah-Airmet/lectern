// A mark: words selected in the reader, kept with their citation and a link back to the spot.
// Built here (bundled with the reader); stored by public/collect.js with the rest of Saved.
import { citePath, shortLabel } from './cite';
import type { DocumentCard } from './types';

export const MARK_MAX = 1000;

export interface Mark {
  text: string;     // the words, at most MARK_MAX characters
  cut: boolean;     // true when the selection was longer and only its start is kept
  href: string;     // the reader at the spot: one unit with ?q= (the words highlighted), or a range
  title: string;
  by: string;       // the first two authors, as the record names them; '' when it names none
  place: string;    // scan p. 10, ¶3, ¶3 to ¶5
  credit: string;   // the same citation Copy quote writes: Plato, “Euthyphro”, 1914, scan p. 6
  cite: string;     // arxiv:2305.15324/v2/p6 or …/b3-b5
}

/** The citation Copy quote writes: Plato, “Euthyphro”, 1914, scan p. 6. A book with no author
 * (Journal of Discourses, Volume 1) is named once, by its title. */
export function creditOf(doc: Pick<DocumentCard, 'authors' | 'org' | 'published' | 'title'>, place: string): string {
  const who = shortLabel(doc).replace(/ \d{4}$/, '');
  return [who === doc.title ? '' : who, `“${doc.title}”`, doc.published?.slice(0, 4), place].filter(Boolean).join(', ');
}

/** Cut to `max` characters at a word break. */
export const clip = (text: string, max: number) => (text.length <= max ? text : text.slice(0, Math.max(text.lastIndexOf(' ', max), max / 2)).trimEnd());

/**
 * `ref` is doc_id/version; `start` and `end` the units the selection begins and ends in, with
 * their labels. A selection within one paragraph or page links to it with the words, so the
 * reader opens with them highlighted; one across units links to the range (`b3-b5`, `p6-p7`),
 * which opens at its first unit with nothing highlighted.
 */
export function markOf(
  words: string,
  doc: Pick<DocumentCard, 'authors' | 'org' | 'published' | 'title'>,
  ref: string,
  start: { anchor: string; label: string },
  end: { anchor: string; label: string } = start,
): Mark {
  const text = words.replace(/\s+/g, ' ').trim();
  const kept = clip(text, MARK_MAX);
  const one = start.anchor === end.anchor;
  const cite = `${ref}/${one ? start.anchor : `${start.anchor}-${end.anchor}`}`;
  const place = one ? start.label : `${start.label} to ${end.label}`;
  return { text: kept, cut: kept.length < text.length, href: citePath(cite, one ? clip(kept, 300) : null), title: doc.title, by: doc.authors.slice(0, 2).join(', '), place, credit: creditOf(doc, place), cite };
}
