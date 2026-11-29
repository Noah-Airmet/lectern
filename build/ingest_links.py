"""Read the harvested journals and archives into Lectern's working corpus.

    python build/ingest_links.py --links /work/links --work /work

Reads every ``<links>/<source>/manifest.jsonl`` written by ``harvest/`` (the format is in
``harvest/README.md``). Each row with a file becomes one document with one version, ``v1``: a
PDF as pages (printed page numbers from ``label_offset``), an HTML page as blocks. The licence
fact comes from the row; the engine decides the tier from it, so CC BY items are served in full
and everything else is link only (search, snippets, and "Read at source" at the publisher).

Re-runnable: a document already in the corpus is skipped. A row that cannot be read (no text
layer, a page with no real text) is listed in ``<work>/set-aside-links.jsonl`` with the reason.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from lxml import html as lxml_html

from ingest import SITE, is_scan, now, separate_markers
from safetypage.blobs import BlobStore
from safetypage.bundle import Bundle, BundleLicence, BundleVersion, import_bundle
from safetypage.corpus import Corpus
from safetypage.ingest.html import ExtractError, outline_of, page_blocks
from safetypage.ingest.pdf import NeedsOcrError, PdfError, pdf_outline, pdf_pages
from safetypage.licence import is_open_licence
from safetypage.model import Document, NewBlock, Rendition
from safetypage.text import clean_text

PRODUCER = "lectern/harvest-v1"

# Each journal or archive is a shelf. Most are named by their namespace; a few namespaces share one.
SHELF = {
    "byus": "byu-studies",
    "jbms": "journal-of-book-of-mormon-studies",
    "farmsreview": "mormon-studies-review",
    "msr": "mormon-studies-review",
    "sba": "studies-in-the-bible-and-antiquity",
    "studiaantiqua": "studia-antiqua",
    "rae": "religion-in-the-age-of-enlightenment",
    "releducator": "religious-educator",
    "rsc": "religious-studies-center",
    "knowhy": "scripture-central",
    "evidence": "scripture-central",
    "mhs": "mormon-historical-studies",
    "jhs": "journal-of-hebrew-scriptures",
    "jjmjs": "jesus-movement-jewish-setting",
    "ote": "old-testament-essays",
    "tynbul": "tyndale-bulletin",
    # The Church's publications and the BYU devotionals (link only; harvest/church.py, byuspeeches.py)
    "ensign": "ensign",
    "liahona": "liahona",
    "friend": "friend",
    "newera": "new-era",
    "yaweekly": "ya-weekly",
    "ftsoy": "for-the-strength-of-youth",
    "church": "church-manuals",
    "scripture": "church-scriptures",
    "churchhistory": "church-history",
    "youth": "church-children-and-youth",
    "broadcast": "church-broadcasts",
    "chp": "church-historians-press",
    "byuspeeches": "byu-speeches",
    "byuh": "byu-hawaii-devotionals",
    "byui": "byu-idaho-devotionals",
}

# Pages from churchofjesuschrist.org are read by their own markup, not the general extractor, so
# the Church's paragraph ids are kept (blocks.source_id) and the verses and printed pages are labelled.
CHURCH_NS = {"ensign", "liahona", "friend", "newera", "yaweekly", "ftsoy", "church", "scripture",
             "churchhistory", "youth", "broadcast", "chp"}
_CHURCH_SKIP_CLASSES = {"author-name", "author-role", "series-title", "reference", "short-reference",
                        "more-info", "image-cropper", "page-break"}
_CHURCH_MIN_CHARS = 40


def short_id(doc_id: str) -> str:
    """A publisher's slug made a usable id: not ``index``, and cut to the engine's 128-character limit on a local id: whole words,
    then six characters of the full slug's hash, so two long titles alike at the start stay apart."""
    ns, local = doc_id.split(":", 1)
    if local == "index":  # the site's static build reads it as a folder
        return f"{ns}:index-{hashlib.sha1(doc_id.encode()).hexdigest()[:6]}"
    if len(local) <= 128:
        return doc_id
    cut = local[:120].rsplit("-", 1)[0].rstrip("-._")
    return f"{ns}:{cut}-{hashlib.sha1(local.encode()).hexdigest()[:6]}"


def licence(row: dict) -> BundleLicence | None:
    lic = row.get("licence") or {}
    if lic.get("id") in (None, "unknown") or not lic.get("evidence_url"):
        return None
    scope = lic.get("scope")
    return BundleLicence(
        licence=lic["id"],
        evidence_kind="publisher_rule" if scope == "journal" else "page_statement",
        evidence_url=lic["evidence_url"],
        evidence_quote=lic.get("quote") or "",
        observed_at=row.get("fetched_at") or now(),
        producer=PRODUCER,
    )


def church_blocks(data: bytes, title: str, scripture: bool) -> list[NewBlock]:
    """One block per heading, paragraph, verse, list item, quote and note on a Gospel Library page, in
    reading order. ``source_id`` is the Church's own id (``p12``, ``note3_p1``); a magazine block is
    labelled with the printed page it falls on (``p. 99, ¶3``), a scripture verse with its reference."""
    root = lxml_html.fromstring(data.decode("utf-8", errors="replace"))
    article = root.find(".//article")
    if article is None:
        raise ExtractError("no article element")
    blocks: list[NewBlock] = []
    sections: list[tuple[int, str]] = []
    state = {"page": None, "notes": False}

    def text_of(el, drop_verse_number: bool = False) -> str:
        parts: list[str] = []

        def rec(node) -> None:
            classes = (node.get("class") or "").split()
            if node.tag == "span" and "page-break" in classes:
                state["page"] = node.get("data-page") or state["page"]
            if node.tag == "br":
                parts.append(" ")
            if node.text:
                parts.append(node.text)
            for c in node:
                if isinstance(c.tag, str):
                    cc = (c.get("class") or "").split()
                    gone = (
                        c.tag in {"script", "style", "nav", "button", "svg"}
                        or (c.tag == "sup" and "marker" in cc)  # footnote and study-note markers
                        or (drop_verse_number and "verse-number" in cc)
                    )
                    if not gone:
                        rec(c)
                if c.tail:
                    parts.append(c.tail)

        rec(el)
        return " ".join("".join(parts).split())

    def add(kind: str, el, level: int | None = None, verse: bool = False) -> None:
        # text_of reads page breaks as it goes, so take the page the block starts on first
        page_before = state["page"]
        text = clean_text(text_of(el, drop_verse_number=verse).strip())
        if not text or not any(ch.isalnum() for ch in text):
            return
        if kind == "heading" and level is not None:
            while sections and sections[-1][0] >= level:
                sections.pop()
            section = [t for _, t in sections]
            sections.append((level, text))
        else:
            section = [t for _, t in sections]
        n = len(blocks) + 1
        label = None
        if verse:
            vn = (el.find(".//span[@class='verse-number']").text or "").strip() if el.find(".//span[@class='verse-number']") is not None else ""
            if vn:
                label = f"{title}:{vn}"
        elif page_before:
            label = f"p. {page_before}, ¶{n}"
        blocks.append(NewBlock(kind=kind, text=text, level=level, section=section, label=label,
                               source_id=el.get("id") or None))

    def walk(el, notes: bool) -> None:
        for child in el:
            tag = child.tag if isinstance(child.tag, str) else ""
            if tag == "nav" and "index" in (child.get("class") or "").split():
                walk(child, notes)  # a Topical Guide or Bible Dictionary entry's references are its text
                continue
            if not tag or tag in {"script", "style", "nav", "button", "svg", "iframe", "form", "img"}:
                continue
            classes = set((child.get("class") or "").split())
            if classes & _CHURCH_SKIP_CLASSES and tag != "span":
                continue
            in_notes = notes or "notes" in classes or tag == "footer"
            if tag == "span" and "page-break" in classes:
                state["page"] = child.get("data-page") or state["page"]
            elif tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
                add("heading", child, level=int(tag[1]))
            elif tag == "p":
                if "title" in classes and in_notes:
                    continue  # the word "Notes"
                add("footnote" if in_notes else "paragraph", child, verse=scripture and "verse" in classes)
            elif tag == "li":
                if any(isinstance(c.tag, str) and c.tag in {"p", "ul", "ol"} for c in child):
                    walk(child, in_notes)
                else:
                    add("footnote" if in_notes else "list_item", child)
            elif tag in {"pre"}:
                add("code", child)
            elif tag == "figcaption":
                add("caption", child)
            elif tag == "div" and classes & {"stanza", "chorus"}:
                # a stanza of a hymn or poem: its lines are one block, so a quote can run across them
                lines = [text_of(p, drop_verse_number=True) for p in child.iter("p")]
                first = next((p for p in child.iter("p")), None)
                txt = clean_text(" ".join(t for t in lines if t))
                if any(ch.isalnum() for ch in txt):
                    blocks.append(NewBlock(kind="paragraph", text=txt, section=[t for _, t in sections],
                                           source_id=(first.get("id") if first is not None else None)))
            elif tag == "table":
                rows = []
                for tr in child.iter("tr"):
                    cells = [" ".join(c.text_content().split()) for c in tr if isinstance(c.tag, str) and c.tag in {"td", "th"}]
                    if any(cells):
                        rows.append(" | ".join(cells))
                if rows:
                    blocks.append(NewBlock(kind="table", text=clean_text("\n".join(rows)),
                                           section=[t for _, t in sections], source_id=child.get("id") or None))
            elif tag == "blockquote" and not any(isinstance(c.tag, str) and c.tag in {"p", "ul", "ol"} for c in child):
                add("quote", child)
            else:
                walk(child, in_notes)
                if child.text and child.text.strip() and tag in {"div", "section", "article"}:
                    txt = clean_text(" ".join(child.text.split()))
                    if any(ch.isalnum() for ch in txt):
                        blocks.append(NewBlock(kind="paragraph", text=txt, section=[t for _, t in sections]))

    walk(article, False)
    if sum(len(b.text) for b in blocks) < _CHURCH_MIN_CHARS:
        raise ExtractError("no real text on the page")
    return blocks


def bundle_for(row: dict, data: bytes) -> Bundle:
    lic = licence(row)
    open_tier = lic is not None and is_open_licence(lic.licence)
    sha = row["sha256"]
    pages, blocks = [], []
    if row["media_type"] == "application/pdf":
        pages = separate_markers(pdf_pages(data))
        outline = pdf_outline(data, pages)
        offset = row.get("label_offset")
        if offset is not None:
            pages = [
                p.model_copy(update={"label": str(i + offset)}) if i + offset >= 1 else p
                for i, p in enumerate(pages, 1)
            ]
        kind, fidelity = "pdf", "ocr" if is_scan(data) else "text_layer"
    else:
        ns = row["id"].split(":")[0]
        if ns in CHURCH_NS:
            blocks = church_blocks(data, row["title"], ns == "scripture")
        else:
            blocks = page_blocks(data, row["source_url"])
        outline = outline_of(blocks)
        kind, fidelity = "html", "html"
    # An open item is served from Lectern; a link-only one names the publisher's copy.
    file_url = f"{SITE}/files/{sha}.{kind}" if open_tier else row["source_url"]
    observed = row.get("fetched_at") or now()
    return Bundle(
        document=Document(
            doc_id=row["id"],
            # An RSC book is read chapter by chapter: each chapter is an article on the shelf.
            kind="article" if row.get("kind") == "book" else (row.get("kind") or "article"),
            title=row["title"],
            authors=row.get("authors") or [],
            # The shelf; the journal's (or, for an RSC chapter, the book's) own name is the org.
            collection=SHELF.get(row["id"].split(":")[0], row["id"].split(":")[0]),
            org=row.get("collection"),
            published=row.get("published"),
            source_url=row.get("landing_url") or row["source_url"],
            added_at=now(),
        ),
        version=BundleVersion(
            label="v1",
            anchor_kind="page" if pages else "block",
            fidelity=fidelity,
            source_url=row["source_url"],
            content_sha256=sha,
            observed_at=observed,
            published=row.get("published"),
        ),
        licence=lic,
        renditions=[
            Rendition(
                kind=kind,
                sha256=sha,
                bytes=len(data),
                media_type=row["media_type"],
                source_url=file_url,
                fetched_at=observed,
            )
        ],
        pages=pages,
        blocks=blocks,
        outline=outline,
    )


def prepare(job: tuple[dict, str]) -> tuple[dict, Bundle | None, bytes | None, str | None]:
    row, path = job
    try:
        data = Path(path).read_bytes()
        return row, bundle_for(row, data), data, None
    except (OSError, PdfError, NeedsOcrError, ExtractError, ValueError) as exc:
        return row, None, None, f"{type(exc).__name__}: {exc}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--links", type=Path, required=True)
    ap.add_argument("--work", type=Path, required=True)
    ap.add_argument("--only", nargs="*", help="source folders to read (default: all)")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()

    jobs: list[tuple[dict, str]] = []
    seen: set[str] = set()
    for manifest in sorted(args.links.glob("*/manifest.jsonl")):
        if args.only and manifest.parent.name not in args.only:
            continue
        for line in manifest.read_text(encoding="utf-8").split("\n"):
            row = json.loads(line) if line.strip() else None
            if row:
                row["id"] = short_id(row["id"])
            if not row or not row.get("file") or row["id"] in seen:
                continue
            seen.add(row["id"])
            jobs.append((row, str(manifest.parent / row["file"])))
    if args.limit:
        jobs = jobs[: args.limit]

    blobs = BlobStore(args.work / "blobs")
    set_aside = (args.work / "set-aside-links.jsonl").open("a", encoding="utf-8")
    done = 0
    with Corpus.open(args.work / "corpus.sqlite") as corpus:
        todo = [j for j in jobs if corpus.document(j[0]["id"]) is None]
        with ProcessPoolExecutor(args.workers) as pool:
            for i, (row, bundle, data, reason) in enumerate(pool.map(prepare, todo, chunksize=8), 1):
                if bundle is None or data is None:
                    set_aside.write(json.dumps({"id": row["id"], "reason": reason}) + "\n")
                    set_aside.flush()
                    print(f"[{i}/{len(todo)}] {row['id']}: set aside ({reason})", file=sys.stderr)
                    continue
                try:
                    import_bundle(corpus, bundle)
                except Exception as exc:  # noqa: BLE001 - one bad row is set aside, the run goes on
                    corpus.conn.rollback()
                    set_aside.write(json.dumps({"id": row["id"], "reason": repr(exc)}) + "\n")
                    print(f"[{i}/{len(todo)}] {row['id']}: set aside ({exc!r})", file=sys.stderr)
                    continue
                # Only an open item's file is served (and drawn as page images); a link-only
                # item's private copy stays where the harvest put it.
                if bundle.renditions[0].source_url.startswith(SITE):
                    blobs.put(data)
                corpus.conn.commit()
                done += 1
                if i % 100 == 0:
                    print(f"[{i}/{len(todo)}] {row['id']}", file=sys.stderr)
    print(f"imported {done} of {len(todo)}", file=sys.stderr)


if __name__ == "__main__":
    main()
