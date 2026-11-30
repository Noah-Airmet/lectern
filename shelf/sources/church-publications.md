# The Church's own publications

Scoped 2026-11-29 from a public NotebookLM notebook, "Gospel Library+" (512 sources, about 115
million words), whose source list is the starting point. Question: can Lectern hold these as a
link-only tier (indexed in full from a private copy; the public sees hits, snippets of up to 300
characters, quote checks of up to 40 words, and "Read at source")?

**Short answer (2026-11-29, afternoon).** Harvesting churchofjesuschrist.org is authorised. Noah,
2026-11-29 13:23: "i already got that for Pulpit, which will extend to RC. They gave me full
authorization to download everything on the church site. I'll go grab their email later and put it
in the RC folder so that future agents can reference it". **The authorisation is Noah's word of
2026-11-29; the Church's email is to be filed in `~/development/websites/restoration-commons`
(Noah will add it), and this note should link it when it is there.** Nothing was sent to the Church
or anyone else. The Terms of Use finding in section 1 stays as the record of what the site says, and
the harvest was polite anyway. **Done 2026-11-30:** the Church's publications, the BYU devotionals
(Speeches and Hawaii) and the rest are live as a link-only tier in snapshot 2026.11.8 (see the last
entry of the harvest log for counts).

## Harvest log

Kept current while the harvest runs; the newest entry is last. Where things are: the private copy is
on VM 100 in `/data/lectern/links/church/` (pages as HTML, `manifest.jsonl`, `fetch.log`, `queue.tsv`),
never in git; `harvest/church.py` fetches it, `build/ingest_links.py` reads it.

- **How it fetches.** Through the site's own content API, the one the Gospel Library app uses
  (`/study/api/v3/language-pages/type/content?lang=eng&uri=…`), which returns each page as JSON whose
  body is the page's HTML with the Church's paragraph ids (`p1`, `p2`, …) and printed page breaks.
  The English sitemaps (`sitemaps.churchofjesuschrist.org/.../en/`, 7 files, 110,710 URLs) say what
  exists; each magazine issue's table of contents is walked too, so issues the sitemaps miss (Ensign
  1980–1996) are found. `User-Agent: Lectern/0.1 (+https://lectern.restorationcommons.org/about)`,
  two requests a second at most (one clock for both threads), backs off on 429 and 5xx, stops at three
  403s, resumable, every fetch logged to `fetch.log`.
- **What it takes.** The sitemaps' study pages for: Ensign, Liahona, Friend, New Era, YA Weekly, For the
  Strength of Youth, scriptures and study aids, manuals (which holds the notebook's 91 bundles:
  seminary, institute, Come, Follow Me, Teachings of Presidents, handbooks, hymns and so on), church
  history, children and youth, broadcasts, Church Historian's Press: 97,347 URLs queued, table-of-contents
  pages among them.
- **What it leaves out, and why.** General Conference talks (5,080 URLs): Pulpit already holds 1971 to
  the present from the same site and searches them better; Lectern would only duplicate them, and
  Ensign issues carry their own copies of the conference talks, which are harvested as magazine pages.
  Videos (4,454), test pages, the Church's music audio pages. The 25 non-Church notebook items. The
  notebook's 2027 placeholder files. `/study/manual/handbook-1-stake-presidents-and-bishops` (the one
  path `robots.txt` still asks robots to leave alone, though the authorisation would cover it).

- **2026-11-29 14:35 MST, interim snapshot 2026.11.6 live.** BYU Speeches, all of it (2,551 talks listed,
  2,243 with a page of text, 2,000 long enough to index; the 243 left are "The text for this speech is
  unavailable" placeholders), plus the Church's YA Weekly and For the Strength of Youth (1,560 pages).
  Sealed in 25 minutes on VM 100, run first on a spare port (`127.0.0.1:8097`) and tested, then moved to
  with `deploy/serve.sh 2026.11.6`; 2026.11.5 is still on disk (`SNAPSHOT_DIR` in `deploy/.env` names the
  live one; put 2026.11.5 back there and run serve.sh to roll back). The site reads its cards from
  `/data/lectern/served/2026.11.5`, so that symlink now points at 2026.11.6's public tree (the existing
  cards are byte-identical, checked with `diff -rq`), and the site's reader links for the new documents
  work without a site rebuild. Checked on the live API: `live to have no regrets` returns BYU Speeches
  hits; a sentence from Elder Johnson's YA Weekly talk returns `yaweekly:2022-01-go-forward-with-hope-and-faith/v1/b4`
  (snippet 228 characters, `link_only`, Read at source = the Church page); a 40-word quote check returns
  `exact`, shows 40 words, and "bless" for "help" is `near_miss`; `fetch` returns the excerpt, not the
  text; the snapshot's `public/` tree holds no text of these documents.

- **2026-11-29 15:45 MST, scriptures done.** 11,569 sitemap URLs plus the table-of-contents walk: 13,564
  pages saved (chapters of the five volumes with the Church's footnotes, Topical Guide, Triple Index,
  Bible Dictionary, Guide to the Scriptures, Joseph Smith Translation, maps and photos pages), 2 not
  found, none failed. Ingested: 7,276 documents imported, 1,398 set aside (one-line "See ..." entries
  of the Topical Guide and Guide to the Scriptures, book title pages, magazine covers). A verse is
  a block labelled with its reference (`1 Nephi 3:7`), the verse number is not in its text, so a
  quote check works on the words alone.
- **BYU-Hawaii** (`harvest/byuh.py`): `speeches.byuh.edu`, robots.txt `Crawl-delay: 10` and nothing
  else, 299 monthly sitemaps, 499 devotional pages; legal notices say nothing about automated
  access (they are about students and employees) and each page carries "(c) 2026 All Rights
  Reserved". Harvested at one request every 10.5 seconds, link only.
- **BYU-Idaho** (`byui.edu/speeches`): not harvested. robots.txt is also `Crawl-delay: 10` and
  nothing else, but its copyright page (`byui.edu/copyright/copyright-use-information`) says: "You may
  print material, other than computer code, from this website for personal or non-profit educational
  purposes only ... All other uses, including the use of any computer code, requires the prior written
  permission of BYU-Idaho." A private search index is not printing, so permission is needed first;
  nothing was fetched except the speeches home page, robots.txt, the legal pages and the sitemap index.

- **2026-11-29 20:11 MST, snapshot 2026.11.7 live** (replaces 2026.11.6, which was removed to keep `/data` under
  the 85% alert). 62,257 documents, 2,167,955 units; link-only 60,651 documents. New since .6: the scriptures
  and study aids (7,276 documents), the whole Ensign 1971 to 2020 (26,400 pages; the 1980 to 1994 issues,
  missing from the sitemaps, came through the issue tables of contents), and BYU-Hawaii (420 talks of 499
  pages; 79 had no text). Checked on a spare port, then live: a verse quote check against
  `scripture:bofm-1-ne-3` is `exact` at `1 Nephi 3:7`; an Ensign quote (Elder Haight's "Hold Up Your
  Light", May 1985) is `exact` at `ensign:1985-05-hold-up-your-light/v1/b2`, labelled `p. 73, ¶2` (the
  printed page, from the page breaks in the Church's markup); the `/d/` reader links for Ensign, scripture
  and BYU-Hawaii documents return 200 on the site. Search by a 13-word list is refused by the engine
  (12 terms at most), so quote the phrase.

- **2026-11-30 07:59 MST, snapshot 2026.11.8 live (the full harvest).** Replaces 2026.11.7 (removed
  for disk; 2026.11.5 is kept for rollback). 138,318 documents, 4,297,727 units, about 141 million words
  in the whole corpus (1,606 open documents among them); 136,712 documents are link only. Church
  families, documents / units:
  Ensign 24,709 / 625,873; Liahona 20,361 / 497,711; Friend 19,059 / 299,483; New Era 11,811 / 275,998;
  Young Adult Weekly 1,871 / 60,629; For the Strength of Youth 1,583 / 27,718; manuals 21,748 / 910,574
  (1,209 manuals; the list is `church-manuals-harvested.tsv`, about 24.5 million words); scriptures and
  study aids 10,255 / 266,307; Church History 1,940 / 63,877; children and youth 297 / 9,894;
  broadcasts 475 / 23,494; Church Historian's Press 370 / 48,741. Church total 114,479 documents,
  3,110,299 units. BYU Speeches 2,000 documents / 134,962 units (the rest of the 2,551 had no text on
  the page), BYU-Hawaii 420 / 23,362.
  Disk: the private copy is 1.5 GB (church) + 50 MB (BYU Speeches) + 11 MB (BYU-Hawaii) on VM 100;
  `corpus.sqlite` is 9.3 GB; the snapshot is 73 GB by `du`, almost all hard links to page images shared
  with 2026.11.5; `/data` is at 83% (the alert is at 85%).
  Skipped on purpose: General Conference 1971 onward (Pulpit holds it, and holds it better), the 25
  non-Church notebook items, the notebook's 2027 placeholder files, BYU-Idaho (its copyright page asks
  for written permission for anything but printing). Failed or empty: 110 pages answered 401 (sign-in
  required; not tried further), 1 page's JSON was malformed (Ensign March 1981, "How can a father truly
  give top priority to his family and still magnify his callings in the Church?"), 797 listed URLs were
  not found (index pages, 2027 issues, empty pages), 79 BYU-Hawaii pages had no text.
  Checked live on the public API and the site: search for "Hold Up Your Light" returns Ensign, Liahona,
  New Era and BYU Speeches hits; the Ensign quote check is `exact` with a `p. 73, ¶2` label; a verse
  check is `exact` at `1 Nephi 3:7`; "Read at source" is a `#:~:text=` link into the Church's own page.
  Reader (`/d/`) links for the new documents return 200 (the site's `served/2026.11.5` alias was repointed
  at the new public tree, so no rebuild was needed for them).

## 1. Terms of Use, churchofjesuschrist.org (read 2026-11-29; record of what the site says)

Page: <https://www.churchofjesuschrist.org/legal/terms-of-use?lang=eng>, "Terms of Use (Updated
2021-04-13)". Quotes are verbatim.

- Robots and indexing: "You further agree not to: (i) use any robot, spider, or other automatic
  device, process, or means to access this site for any purpose, including, without limitation, for
  monitoring or copying any of the material on this site; (ii) use any manual process to monitor or
  copy any material on this site, or for any other purpose not expressly authorized in this
  Agreement, without our prior written consent".
- Who may use the material: you may "view, download, and print materials from this site for your
  own personal, noncommercial use ... materials (besides those available in the Gospel Media) may
  not be posted from this site to another website or computer network without our prior written
  permission." And: "Any other use of information or materials found at this site, including any
  use by organizations or legal entities, is not permitted without our prior written permission."
- The remedy named: a breach "immediately terminates your right to use this site and its materials,
  and may include legal action against you", and copies must be returned or destroyed.
- How to ask: "Request Permission" link on that page; Intellectual Property Office,
  cor-intellectualproperty@ChurchofJesusChrist.org, 801-240-3959.

**robots.txt** (read the same day) is permissive: it disallows `/search`, `/scriptures/search`,
`/feedback`, `/study/manual/handbook-1-stake-presidents-and-bishops`, some `/comeuntochrist/` paths
and a few query parameters, and lists a sitemap per language. That does not override the Terms: the
Terms prohibit automated access for any purpose, and a permissive robots.txt is not "prior written
consent".

**Verdict: forbidden.** A crawler run by Lectern (an organisation) for a link-only index is
"automatic device ... for monitoring or copying", and the private copy is itself a copy. Same
finding as for the Joseph Smith Papers in `../links.md`. Harvest stopped before any page of the
site was fetched; the only requests were `robots.txt` and the Terms page. The Gospel Media
(images, video, audio) carve-out in the Terms covers posting for personal use, not a search index.

What would change it: a written permission from the Intellectual Property Office, ideally one
that names the use ("a private index for search and quote-checking; the public sees 300-character
snippets and a link back to churchofjesuschrist.org"). A draft for Noah to send is at the end.

## 2. Mapping: what the 512 sources are

Per-file table: [`church-publications-map.tsv`](church-publications-map.tsv). The notebook's files
are bundles (a year of a magazine, "Part 3 of 5" of a manual series), not single pages.

| Class | Files | Notes |
|---|---:|---|
| Not Church material (not harvested, listed separately) | 25 | Scholarly Works (11: Peck, Faulconer, Miller, Mason, Brown, Hawkins and others, a BYU course manual, an essay volume); cookbooks (4); wilderness-medicine and first-aid manuals (5: AWLS, BFA, Sports Injuries, SAR, WFR); BHS, NA28, NASB (5) |
| BYU Speeches (speeches.byu.edu) | 22 | One file per few years, 1971–2029 (the notebook has 2025–2029 as one file). Maps cleanly to speeches.byu.edu; see 4. |
| BYU-Hawaii and BYU-Idaho devotionals | 25 | Sites found (`speeches.byuh.edu`, `byui.edu/speeches`); robots.txt on both is `Crawl-delay: 10` and nothing else. Page structure, API and terms **not examined**. |
| churchofjesuschrist.org, clean | 349 | Ensign 96, Liahona 63, Friend 57, New Era 50, General Conference 56, YA Weekly 9, For the Strength of Youth 7, scripture volumes and study aids 11. A file is a year or half-year, so its URL prefix is exact. |
| churchofjesuschrist.org, bundled | 91 | Seminary 19, Gospel Instruction 15, Institute 14, Church Administration 9, Church History 9, Life Help 7, Come, Follow Me 6, Children and Youth 4, Music 4, Temple and Family History 1, Magazine guides 1, GC additional resources 1, scripture study aids 1. Each file holds several manuals; which ones needs the file contents (or the notebook's own source tabs), so only the manual family is mapped. |

Total on the Church site 440 of 512. Not verifiable from the list: the notebook has a Liahona
2027, Friend 2027 and For the Strength of Youth 2027 file, which look like placeholders for
publications not yet printed.

**General Conference overlap.** Pulpit already holds General Conference 1971–present
(`talks/*/modern/`, sourced from churchofjesuschrist.org), so the 56 yearly files need no harvest.
Only "General Conference – Additional Resources" is new.

### URL and anchor scheme

Page URLs (from the site's conventions and the `source_url` values in Pulpit's talk files, e.g.
`.../study/general-conference/2022/10/51eyring?lang=eng`; **not fetched in this pass**, since
fetching is what the Terms forbid, so each pattern needs a one-page check once permission is in):

| Material | Canonical URL | Lectern id (`<ns>:<local>`) |
|---|---|---|
| Ensign, Liahona, Friend, New Era | `/study/<ensign\|liahona\|friend\|new-era>/<yyyy>/<mm>/<slug>?lang=eng` | `ensign:1971-01-<slug>`, `liahona:…`, `friend:…`, `newera:…` |
| YA Weekly | `/study/ya-weekly/<yyyy>/<mm>/<slug>` | `yaweekly:…` |
| General Conference | `/study/general-conference/<yyyy>/<mm>/<nn><speaker>` | already `pulpit` |
| Manuals, handbooks, seminary, institute | `/study/manual/<manual-slug>/<lesson-slug>` | `church:<manual-slug>-<lesson-slug>` (cut to 128 characters as `short_id` does) |
| Scriptures and study aids | `/study/scriptures/<volume>/<book>/<chapter>` | `scripture:<volume>-<book>-<chapter>` |
| BYU devotionals | `https://speeches.byu.edu/talks/<speaker>/<slug>/` | `byuspeeches:<slug>-<wp id>` (piloted) |

Anchors. These pages are unpaged HTML, so the engine's citation unit is the block
(`<id>/v1/b<n>`, minted in reading order; ARCHITECTURE section 2). The Church site's own paragraph
ids (`p1`, `p2`, …, `title1`) are kept as `blocks.source_id` aliases, as the engine does for any
HTML id. "Read at source" opens the page at the quoted words (`#:~:text=…`), which the engine
already builds; the site's own `?id=p12#p12` form can be added where the paragraph id is known.
Printed page numbers for magazines are not on the web pages, so a citation would say
"Ensign, March 1974, Smith, ¶12" and not a page.

## 3. How a link-only document is recorded (engine, section 6)

Nothing new is needed in the engine. A harvest script writes `manifest.jsonl` (format in
`../../harvest/README.md`), and `build/ingest_links.py` turns each row into one document with one
version `v1`:

- **Private copy:** the `file` the row names, on the harvesting host (VM 100 `/data/lectern/links/<source>/`).
  Never published; `check_public_tree` refuses a snapshot whose `public/` holds link-only text.
- **Licence fact:** the row's `licence` = `{"id": "all-rights-reserved", "evidence_url", "quote"}`,
  where the quote is the page's own notice ("© Intellectual Reserve, Inc. All rights reserved.").
  `decide_tier` fails closed to `link_only` for it.
- **Source URL:** `source_url` and `landing_url` = the publisher's page. This is what "Read at
  source" opens.

To add the tier: one harvest script per source (as `harvest/byuspeeches.py`), a `SHELF` entry in
`build/ingest_links.py` for each new namespace, and an entry in `site/src/lib/cite.ts` `SHELVES`.

## 4. Pilot: BYU Speeches, 1999 (done 2026-11-29)

Not the Church site (see 1), but its sister: the BYU devotionals are in the notebook and are
copyrighted the same way.

- **Permission read.** `speeches.byu.edu/robots.txt`: `User-agent: *`, `Disallow:` empty, except
  `/*.pdf` and two named pages. The site's FAQ says "Users are welcome to transcribe speeches for
  their personal use and to share with family and friends. Public distribution must be authorized
  by the speaker," and that speakers keep the rights. I found no automated-access terms on the
  site (no terms page; its footer links only to BYU's privacy notice). BYU's own copyright office
  was not asked. **The talks carry a notice, and for half of them it is "© Intellectual Reserve,
  Inc."** (18 of the 40 in 1999; 17 are "© Brigham Young University"; 5 have none), so the owner is
  often the Church even here.
- **Harvest.** `harvest/byuspeeches.py`, through the site's public REST API
  (`/wp-json/wp/v2/speech`, 100 talks a request), one request a second, `User-Agent: Lectern/0.1
  (+https://lectern.restorationcommons.org/about)`. 1999: 40 talks, 37 with text (three have no text on the site), 1.1 MB, in one request. 176,000 words.
- **Ingest and snapshot.** `build/ingest_links.py` then `build/snapshot.py` with the engine at
  `~/development/safetypage` (on the Mini, in a throwaway working directory, not on the
  homelab: 37 talks make a 2.8 MB snapshot, so it was not worth a deploy). 37 of 37 imported;
  `link_only`, licence `all-rights-reserved`. The public tree of the snapshot holds only
  metadata JSON, no talk text (checked by searching it for a sentence from a talk: 0 files).
- **A search hit.** `"live to have no regrets"` → 4 hits in Richard G. Scott, "Have No Regrets"
  (1999-09-12), `byuspeeches:regrets-2386/v1/b60`, tier `link_only`, snippet (214 characters, under the 300 cap):
  "…you have already done so, make this decision now: “I will live to have no regrets.” I cannot
  tell you how immensely important it is for your life here on earth and throughout eternity to be
  able to say, regarding…"
- **A quote check.** "Do not play games with the Lord. When you trust Him fully, He is able to
  bless you richly." → `exact`, passed, at `…/v1/b19` ("Trust the Lord ¶19"). With "He will bless
  you" in place of "He is able to bless you" → `near_miss`, not passed. A 14-word quote with no
  doc named was found `exact` at `…/v1/b61` by searching the whole snapshot.
- **A fetch.** `fetch` of `…/v1/b19` returned a short excerpt ending in "…" (no full text) and a note that
  the document is link-only, with `source_url`.
- **Read at source.** `https://speeches.byu.edu/talks/richard-g-scott/regrets/` and, for the quote,
  `…/regrets/#:~:text=Do%20not%20play%20games%20with%20the%20Lord.%20When,fully%2C%20He%20is%20able%20to%20bless%20you%20richly.`
  The page answered 200 and carries the sentence; **the `#:~:text=` highlight itself was not
  tried in a browser.**

The private copy and the working corpus are at `~/development/lectern-church-pilot/private/` on the
Mini (not a git repo; delete when the pilot is no longer needed).

## 5. Size, time, disk (estimates made before the harvest; measured figures are in the harvest log)

Measured on the pilot: 176,000 words → 1.0 MB of text, 1.1 MB as HTML, a 2.1 MB corpus and a 2.9 MB
snapshot (lexical index 0.7 MB). That is about 16 bytes of snapshot per word.

| | Words | Requests | Time at 1 a second | Private copy | Corpus + snapshot |
|---|---:|---:|---|---:|---:|
| BYU Speeches, all 2,551 talks (measured count) | ~12 M (4,760 a talk, from 1999) | 26 | under a minute | ~70 MB | ~200 MB |
| BYU-Hawaii, BYU-Idaho | not counted | not counted | `Crawl-delay: 10`, so 10 seconds a request | | |
| Church site, 440 files | ~95–105 M (the notebook's 115 M less BYU Speeches and the 25 non-Church files; not measured) | ~65,000 (a guess: ~1,500 words a page; 60,000–120,000) | 17–33 hours, in practice 1–2 days with retries | 1–3 GB of HTML as stored, ~0.7 GB as text | ~1.5 GB working corpus and ~1.8 GB snapshot, ~5 GB in all with the private copy |

The page count and the transfer volume of Church pages (a script-heavy site: possibly 10–40 GB
downloaded) could not be measured, because measuring means fetching. A dense (embedding) arm is not
included.

## 6. What I could not check

- Whether the Church's Intellectual Property Office would say yes in writing: the authorisation is Noah's
  word of 2026-11-29, and the Church's email is still to be filed in `~/development/websites/restoration-commons`.
- The `#:~:text=` "Read at source" link in a real browser against the Church's script-rendered pages: the
  link is built and the page loads, but whether the browser scrolls to and highlights the passage was
  not seen. The Church's own `?id=pN#pN` form is not usable, because the engine's API does not expose a
  block's source id.
- The 91 bundled notebook files: manuals were harvested as the manuals themselves (1,209), and the notebook's
  contents were not available to compare, so the mapping to the notebook's families is a best guess from slugs.
- The 110 sign-in-only pages (401), which were not attempted by any other route.
- The text of the harvested pages against the printed originals beyond samples from each family.
- The Cloudflare Pages site has not been rebuilt: its shelf names (`site/src/lib/cite.ts` has them) and library
  counts for the new families show only after a rebuild; search, quote check and reader links already work.
- BYU's own terms for speeches.byu.edu (none found); BYU-Idaho's page structure (not fetched).

## Draft: note to the Church's Intellectual Property Office (for Noah; not sent)

> To: cor-intellectualproperty@ChurchofJesusChrist.org
>
> I run Lectern (lectern.restorationcommons.org), a free, non-commercial research library that
> lets people and AI assistants search scholarship and check quotations to the page. For Church
> publications on churchofjesuschrist.org (the Ensign, Liahona, Friend, New Era, manuals, and
> the like) I would like your written permission to keep a private index copy, never published, so
> that a search returns only a short snippet (up to 300 characters) and a link back to the Church's own page,
> and so that a quotation can be checked against the text (up to 40 words shown). Nothing would be hosted or
> republished. The Terms of Use ask for prior written consent to automated access; we have not
> fetched any pages. If permission is possible, we would also welcome pointers to any
> licensed feed or bulk export you prefer. — Noah Airmet
