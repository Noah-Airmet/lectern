# Reading a scanned book: Lectern and the GSA side by side

Tyler asked for the two readers to look and behave the same wherever they can ("it seems like I
can't see two pages at a time in Lectern"). This is an audit of the page-image reader only:
Lectern's `site/src/scripts/reader.ts` (main, plus the open Mark and link-only branches) against
the GSA Bookshelf reader, `gsa-dash/static/reader/reader.js` in `homelab`. Nothing here changes
code. Things only one side can have (sign-in, account sync, collections, the Librarian, audiobooks,
Drive links, open-book tabs) are left out.

**How it was checked.** Journal of Discourses vol. 20 is in both, from the same scan (380 pages,
printed numbers equal to scan numbers). Both were opened at page 40, at 1440×900 and at 390×844
(touch, 2×), with Playwright driving the installed Chrome, on 6 December 2026. The screenshots are
in [`reader-parity-shots/`](reader-parity-shots/) next to this file (the site does not serve
`docs/`). Each name says what, which reader and how wide, e.g. `01-default-gsa-w1440.png`. Where
only the GSA has a feature there is just the GSA picture. Contents in Lectern is shown on
`npnf2:04-select-works-and-letters` because JoD 20 has no outline in Lectern.

**Since built** (the `feature/reader-parity` branch): the two-page spread with Single / Two pages
/ Auto in a View panel, pairing from a `spread` value in the document card (`build/spread.py`),
and quick wins 1, 2, 3, 5 and 6 below, with the selection bar given the GSA's look. Pictures:
`20-*` to `24-*` in [`reader-parity-shots/`](reader-parity-shots/). Check it with
`node site/scripts/spread.mjs <base> <outDir>`.

## The short version

The GSA reader is a skin over PDF.js and has grown a full set of reading controls. Lectern's
reader is one column of page pictures in a scrolling page with a small top bar. They look like
two products. The biggest differences are the ones Tyler noticed first: no two-page spread, and
on a desktop a page that never fits on the screen whole. Most of the rest are small and can be
lined up quickly. A few are real design choices (bars that hide while you read, page by page
mode, page tones) that are ideas for now: build rough versions, compare, and pick when there is slack or a reader asks.

## Why Lectern has no two-page spread

**It was never built.** Nothing hides it and nothing blocks it.

- The pages are drawn as one CSS grid column: `.desk { display: grid; justify-items: center }`
  and `.desk .sheet { width: min(100%, 880px) }` (`site/src/styles/site.css`). Every page is a
  `<figure class="sheet">` stacked under the one before it. There is no layout setting or code
  path for two.
- **The page images are fine for it.** Each page is published at 800 and 1600 px wide
  (`p40.800.webp` is about 50 kB and `p40.1600.webp` about 86 kB). A spread at 1440 px needs each
  page about 690 px wide, so the browser picks the 800 image at 1× and the 1600 image at 2×.
  Only the `sizes` attribute (`(max-width: 900px) 100vw, 860px`) needs to say "half the width"
  in a spread.
- **The text layer and highlights will follow.** Word boxes and quote highlights are placed in
  percentages and `cqw` units of their own sheet (`container-type: inline-size`), so they
  scale with a narrower sheet without any change.
- **The one missing fact is pairing.** A book puts even pages on the left. The GSA works this
  out from the PDF's printed page labels (`spreadParity`: if most printed numbers match the scan
  number, page 1 stands alone and then 2–3, 4–5…, otherwise 1–2, 3–4…). Lectern has each page's
  printed label only in that page's own text file, fetched one at a time. The snapshot builder
  should put either the labels or a single `spread` value (odd or even pairing) in the
  document card, so the reader knows the pairing before it draws.

**What it would take** (about a day, plus review):

1. A layout setting: Single, Two pages, Auto, stored on the device, the same three choices and
   icons as the GSA's View panel (`02-view-panel-gsa-*`).
2. Auto behaves like the GSA: two pages when the window is at least 1080 px wide and clearly
   landscape (wider than 1.15× its height), otherwise one. So a phone in portrait gets one page
   (`01-default-*-w390`), and a laptop or desktop gets a spread (`01-default-gsa-w1440`).
3. Two pages: the grid gets two columns with a blank cell before page 1 when page 1 stands
   alone; each sheet's width is the smaller of half the room across and the height that fits
   under the bar, so the spread fits on screen like the GSA's. A narrow gap between the pair
   (the GSA leaves about 10 px).
4. Phones can still choose Two pages by hand, as on the GSA (`03-gsa-two-pages-forced-w390`):
   the pages are small, but some people like it in landscape. Auto never picks it in portrait.
5. The page box reads "40–41 / 380" in a spread, the address stays on the left page, and jumping
   to a right-hand page scrolls to its row (the GSA does all three).
6. The key `2` toggles single and two pages, as on the GSA.

## Every difference, with what to do

"Effort": quick means under an hour or two; small, half a day; medium, a day or two; large, more.

### Layout of the page

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| Two-page spread (`01-default-*`, `03-*`) | Single / Two pages / Auto. Auto is a spread at ≥1080 px wide and landscape, single otherwise | Single only | GSA better | Small to medium | Build it as above. **First.** |
| Fit on a desktop (`01-default-*-w1440`, `03-gsa-single-forced-w1440`) | A spread fits the screen's height; a single page is about 1020 px wide | A page is 880 px wide and 1139 px tall, so on a 900 px screen you never see a whole page | GSA better | Small (comes with the spread) | Size a sheet to fit under the bar in two-page mode; keep fit-to-width for one page, like the GSA |
| Gaps and margins (`01-default-*`) | About 10 px between pages, no rounded corners or shadow; on a phone a gutter of about 20 px each side | 24 px between pages on a desktop, rounded corners and a shadow; on a phone edge to edge with 12 px gaps | Plain inconsistency | Quick | Match the GSA: 10 px gaps on a desktop. Phone side gutter is a taste call: Lectern's edge-to-edge gives bigger text on a phone and is arguably better |
| Where the page lands when opened (`01-default-lectern-*`, `04-goto-lectern-*`) | At the page | 80 px low on a desktop, 72 px on a phone: a strip of the page before shows above it | Lectern bug | Quick | `html` has `scroll-padding-top` and `.sheet` has `scroll-margin-top`, both bar + 16 px, and they add up. Drop one. The same applies to `.block` in web documents. (The GSA has its own small one on phones: the page opens with its running head under the top bar, `01-default-gsa-w390`.) |
| Zoom | − / Width / Page / + with a percentage in View; pinch; PDF.js keys `+`/`−` | Browser zoom and pinch only; width capped at 880 px | GSA better | Small | Add Width / Page fit (comes nearly free with the spread work). Free zoom steps can wait |

### Getting around the book

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| Where you are (`01-default-*`) | Bottom bar: "p. 331 · 361 / 1498" (printed, then scan), "40–41 / 380" in a spread, plus the section name | Top bar: "p. 331 Scan p. [361] / 1498" with an editable box | Plain inconsistency | Quick | Same wording as the GSA: printed page first, scan page second, both pages in a spread |
| Jump to a page (`04-goto-*`) | The page count is a button (or `G`); a box opens empty, matches what you type against printed numbers first, then scan numbers, and lists both with the section | Type a scan page number into the box in the bar, press Enter | GSA better | Small | Port `pageMatches` (it is small and has a test, `tests/page_goto.cjs`) and the popover. Researchers cite printed pages, so this matters |
| Slider | A scrubber across the bottom bar; dragging shows the page and section you will land on | None | GSA better | Small | Add it with a bottom bar if the bottom bar is adopted (see design decisions); otherwise skip |
| Arrows, keys, swipe | Scroll mode: PDF.js keys (Space, PgUp/PgDn, n/p, j/k). Page by page: ←/→, side buttons, tap the outer quarter, swipe | Ordinary page scrolling only | GSA better | Quick for n/p/j/k and ←/→ to the next page; large for swipes and turns | Add next/previous page keys now; the rest goes with page by page mode |
| Contents (`05-contents-*`) | A side panel (`C`) with tabs: Contents, Pages (thumbnails), Bookmarks | A drop-down from the top bar, outline only; hidden when the book has no outline | GSA better | Small for a side panel; medium with thumbnails | Move Contents into a side panel with the same button and `C` key. Thumbnails need a small (about 200 px) page image in the snapshot; worth it, not urgent. Bookmarks is out of scope (sync) |
| Find in this book (`07-find-in-book-gsa-*`) | A search panel (`/`, ⌘F) lists hits by page; a small bar steps through the highlights on the page | None in the reader. "Search inside" on the record page goes to the site search; the browser's ⌘F only finds words on pages near where you are | GSA better | Medium | Add a find panel that calls Lectern's own per-document search (the API behind `/search?doc=`) and highlights with the existing `highlightRects` |

### Controls and bars

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| Top bar, desktop (`01-default-*-w1440`) | Sidebar, ‹ back with the folder's name · title in the middle · Favorite, Search, More (⋯) | ‹ back with the title · page box · Contents · Save · PDF ↗ | Plain inconsistency | Small | Same order: back on the left, title, then at most three tools and a More menu. PDF download moves into More, as on the GSA |
| Top bar, phone (`01-default-*-w390`) | ‹ · title · star · search · View · ⋯ | ‹ · title (cut to "Journal of Di…") · page box · Save · ↗ | Plain inconsistency | Small | Move the page number to the bottom (or keep it compact) so the title has room; add View and ⋯ |
| Bottom bar (`01-default-gsa-*`) | Contents, Read, the slider, section and page | None | Design decision | Small | See design decisions |
| More menu (`11-more-menu-gsa-*`) | Display, Bookmark, Add to collection, Read, Copy link to this page, Download, Open in a new tab, Full screen | None | GSA better | Small | Add a More menu with the items Lectern can have: Display, Copy link to this page, Copy citation, Download PDF (or the source link), Full screen |
| View / Display (`02-view-panel-gsa-*`) | Page tone, Layout, Reading (scroll or page by page), Zoom; on phones also Scrubber | None | GSA better | Small to start | Add the panel with Layout and Zoom first; Tone and Reading as decided below |
| Bars that hide while reading (`10-after-scrolling-*`) | Both bars slide away when you scroll into the book; they come back when you scroll up, move to an edge, tap the middle or press Esc. A page tag flashes the new page | The top bar stays | Design decision | Small | See design decisions |
| Copy a link to the page | More → "Copy link to this page"; the address bar also follows the page | The address bar follows the page; there is no button | GSA better | Quick | Add "Copy link to this page" and "Copy citation" (Lectern's citation format) to More |
| Full screen | More → Full screen, key `F` | None | GSA better | Quick | Add it |
| Save / Favorite (`01-default-*`) | Star = favourite the book; "Bookmark this page" in More | "Save" with a bookmark icon saves this page | Design decision (storage is out of scope) | Quick | Use the same words and icons for the same acts, even though where they are kept differs |

### Selecting words

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| The selection bar (`06-selection-*`) | Mark · Copy link, light buttons, below the selection | Copy quote · Copy link · Check, dark bar, above the selection. The Mark branch adds Mark first and moves it below the selection on touch screens | Plain inconsistency in look; each has something the other lacks | Quick | One bar in both: **Mark · Copy quote · Copy link**, plus **Check** in Lectern (the GSA has no quote checker in the reader). Same look and same place: below the selection on touch screens. "Copy quote", which copies the words with the citation and link, is the best thing here for researchers, and the GSA should gain it (a change in `homelab`) |
| The link that's copied | `/b/<slug>/<page>?find=<first words>` | `/d/.../p40?q=<the words>`, which checks the words when opened | Different addresses by necessity | None | Fine as is |

### Look

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| Dark interface | Dark only | Dark only | Same | None | — |
| Page tone (`08-night-tone-gsa-*`) | Paper / Sepia / Night (key `T`); Night shows the scan light on dark | Paper only | Design decision | Quick | A CSS filter on the page images does it in Lectern; the text layer is invisible so it needs nothing. Worth matching if the owner wants tones at all |
| Scroll or page by page (`09-page-by-page-gsa-*`) | Both; page by page fits one page (or spread) and turns it like paper | Scroll only | Design decision | Large for the paper turn; medium without it | See design decisions |
| Text view of a scanned book | "Read" button: the book as reflowed text in screen pages | None (the text appears only when a page picture fails to load) | Design decision | Medium | See design decisions |

### Loading and errors

| What | GSA | Lectern | Verdict | Effort | Recommendation |
|---|---|---|---|---|---|
| While it opens (`12-loading-*`) | A picture of the page at once, a progress line under the bar, "taking longer… try again" after 20 s | A grey placeholder, then page-shaped sheets that fill as images arrive; a page whose picture fails shows its text | Both good | None | Keep both. If Lectern ever takes long to open, add the GSA's "try again" line |
| A page that doesn't exist (`13-bad-page-*`) | `/b/…/9999` quietly opens at page 1 | "Not in the library. There is no p. 9999. This version has 380 pages." with a link to the book | Lectern better | Quick (GSA side) | The GSA should say so too, or open at the last page with a note. A change in `homelab` |
| A book that can't open | "This book couldn't open. Check your connection and try again", with a button | "This document is not in the library" with a link to search | Both fine | None | — |

### Keys

| Key | GSA | Lectern |
|---|---|---|
| `/` or ⌘F | Search in this book | `/` goes to the site search where there is a field; ⌘F is the browser's |
| `G` | Go to page | — |
| `C` or `[` | Contents | — |
| `2` | Single or two pages | — |
| `T` | Page tone | — |
| `F` | Full screen | — |
| `B` | Bookmark (out of scope) | — |
| `M` | Mark the selected words | Mark (on the Mark branch) |
| Esc | Closes panels, clears a find, or shows/hides the bars | Closes Contents |
| ←/→ | Turn the page (page by page) | Scroll sideways (nothing) |
| Space, PgUp/PgDn, n/p, j/k | Next/previous (PDF.js) | Space and PgUp/PgDn scroll the window |

Recommendation: give Lectern the same keys for everything it has (`G`, `C`, `2`, `F`, `M`, Esc,
n/p/j/k), and `/` for find once find exists. Quick, apart from find.

## Prioritised list

**First: two pages at a time.** A Single / Two pages / Auto setting, Auto showing a spread on wide
landscape screens and one page on phones, pages paired the way the book is bound, and the spread
sized to fit the screen. Needs one value added to the document card by the snapshot builder for
the pairing. About a day.

**Quick wins (an afternoon together):**
1. Fix the landing: the cited page opens 80 px low because two scroll offsets add up.
2. Page gaps of about 10 px on a desktop, like the GSA.
3. Page wording like the GSA: "p. 331 · 361 / 1498", "40–41" in a spread.
4. One selection bar in both: Mark · Copy quote · Copy link (+ Check in Lectern), same look,
   below the selection on touch screens (after the Mark branch lands; Copy quote goes to the GSA).
5. A More menu with Copy link to this page, Copy citation, Download PDF, Full screen.
6. The same keys: `G`, `C`, `2`, `F`, Esc, n/p/j/k.

**Next (a few days):**
1. The GSA's go-to-page box, matching printed page numbers first.
2. A View panel (Layout, Fit width / Fit page) and the same top-bar order on desktop and phone.
3. Contents as a side panel; later a Pages tab with thumbnails (needs small page images).
4. Find in this book, using Lectern's per-document search, with highlights and next/previous.

**Ideas, not blockers (not Noah's to decide; build two or three rough versions and pick with the Chief of Staff, or sooner if a reader asks):**
1. **A bottom bar with a slider**, as on the GSA, or keep everything in the top bar. Matching the
   GSA means a bottom bar.
2. **Bars that hide while you read.** More page on the screen, especially on phones, but one more
   thing to learn. The GSA does it.
3. **Page tones** (Paper, Sepia, Night). Cheap in Lectern.
4. **Page by page mode**, with or without the paper page turn. The turn is a lot of careful work
   in the GSA (`wirePageTurns`); a plain page-by-page view is much less.
5. **A text view** of scanned books, like the GSA's Read. Lectern already has each page's text.
6. **Names for saving**: Save vs Favorite and Bookmark, so the same act has the same word in both.
7. **Phone margins**: the GSA's gutter or Lectern's edge-to-edge pages.
8. **GSA-side changes** that come out of this: add Copy quote to the GSA's selection bar, and say
   so when a link names a page past the end instead of opening page 1.
