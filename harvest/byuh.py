#!/usr/bin/env python3
"""BYU-Hawaii devotionals (speeches.byuh.edu), link only.

The site is Brightspot. Its robots.txt is `User-agent: *` / `Crawl-delay: 10` and nothing else, so this
waits ten seconds between requests. It has no terms of use on automated access (its legal notices are
about students and employees; each page carries "© <year> All Rights Reserved"), so every talk is all
rights reserved and link only. The talks come from the monthly sitemaps (`/sitemap.xml`); a talk is a
`/devotionals/<slug>` page with an `ArticlePage-headline`.

    python3 harvest/byuh.py --out /data/lectern/links/byuh

Re-runnable: sitemaps and talks already on disk are not fetched again. `touch <out>/STOP` ends it.
BYU-Idaho (byui.edu/speeches) is not harvested: its copyright page lets a visitor print material "for
personal or non-profit educational purposes only" and requires BYU-Idaho's prior written permission for
"all other uses".
"""

import argparse
import hashlib
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

UA = "Lectern/0.1 (+https://lectern.restorationcommons.org/about)"
HOST = "https://speeches.byuh.edu"
NOTICE = "© 2026 All Rights Reserved"


class Fetcher:
    def __init__(self, delay, out):
        self.delay = delay
        self.last = 0.0
        self.out = out
        self.fails = 0

    def get(self, url):
        for attempt in range(5):
            if os.path.exists(self.out / "STOP"):
                sys.exit("STOP file")
            wait = self.last + self.delay - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            req = urllib.request.Request(urllib.parse.quote(url, safe=":/?&=%#"), headers={"User-Agent": UA, "Accept-Encoding": "identity"})
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    self.fails = 0
                    return r.status, r.read()
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return 404, b""
                if e.code in (403, 418, 429):
                    self.fails += 1
                    if self.fails >= 3:
                        sys.exit(f"STOP: {e.code} at {url}")
                    time.sleep(120 * (attempt + 1))
                    continue
                time.sleep(30 * (attempt + 1))
            except (urllib.error.URLError, TimeoutError, ConnectionError):
                time.sleep(30 * (attempt + 1))
        return 0, b""


def clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def parse(raw, url):
    h = raw.decode("utf-8", errors="replace")
    t = re.search(r'<h1 class="ArticlePage-headline">(.*?)</h1>', h, re.S)
    marker = '<div class="RichTextArticleBody-body RichTextBody">'
    start = h.find(marker)
    if not t or start < 0:
        return None
    start += len(marker)
    end = h.find('<div class="clear-fix">', start)
    if end < 0:
        end = h.find("</article>", start)
    body = h[start:end] if end > start else None
    if body is None:
        return None
    body = re.sub(r"(\s*</div>)+\s*$", "", body)
    title = clean(t.group(1))
    author = re.search(r'ArticlePage-authorName">.*?<a [^>]*>(.*?)</a>', h, re.S)
    date = re.search(r'<meta content="(\d{4}-\d{2}-\d{2})T', h) or re.search(r'ArticlePage-datePublished">\s*(.*?)\s*</div>', h, re.S)
    published = None
    if date:
        g = date.group(1)
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", g):
            published = g
        else:
            try:
                published = datetime.strptime(clean(g), "%B %d, %Y").strftime("%Y-%m-%d")
            except ValueError:
                published = None
    text = body
    text = re.sub(r"<iframe\b.*?</iframe>", "", text, flags=re.S)
    text = re.sub(r"<(script|style)\b.*?</\1>", "", text, flags=re.S)
    text = re.sub(r"<img\b[^>]*>", "", text)
    if len(clean(text)) < 300:
        return None
    return title, clean(author.group(1)) if author else None, published, text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--delay", type=float, default=10.5)
    args = ap.parse_args()
    out = Path(args.out)
    (out / "sm").mkdir(parents=True, exist_ok=True)
    (out / "talks").mkdir(exist_ok=True)
    f = Fetcher(args.delay, out)

    idx = out / "sm" / "index.xml"
    if not idx.exists():
        status, raw = f.get(f"{HOST}/sitemap.xml")
        if status != 200:
            sys.exit(f"no sitemap index: {status}")
        idx.write_bytes(raw)
    maps = re.findall(r"<loc>([^<]+)</loc>", idx.read_text(encoding="utf-8"))
    print(f"{len(maps)} monthly sitemaps", flush=True)
    urls = []
    for i, m in enumerate(maps, 1):
        p = out / "sm" / m.rsplit("/", 1)[1]
        if not p.exists():
            status, raw = f.get(m)
            if status != 200:
                print(f"sitemap {m}: {status}", flush=True)
                continue
            p.write_bytes(raw)
        for u in re.findall(r"<loc>([^<]+)</loc>", p.read_text(encoding="utf-8")):
            if re.fullmatch(re.escape(HOST) + r"/devotionals/[^/?#]+", u):
                urls.append(u)
        if i % 25 == 0:
            print(f"sitemaps {i}/{len(maps)}: {len(urls)} devotional pages so far", flush=True)
    urls = sorted(set(urls))
    print(f"{len(urls)} devotional pages", flush=True)

    rows_path = out / "rows.jsonl"
    done = set()
    if rows_path.exists():
        done = {json.loads(l)["landing_url"] for l in rows_path.read_text().split("\n") if l.strip()}
    skipped = out / "skipped.tsv"
    seen_skipped = set(skipped.read_text().split("\n")) if skipped.exists() else set()
    rowsf = open(rows_path, "a", encoding="utf-8")
    n = 0
    for u in urls:
        if u in done or u in seen_skipped:
            continue
        status, raw = f.get(u)
        if status != 200:
            with open(skipped, "a") as s:
                s.write(f"{u}\n")
            continue
        got = parse(raw, u)
        if not got:
            with open(skipped, "a") as s:
                s.write(f"{u}\n")  # no text on the page (a listing, an upcoming talk, audio only)
            continue
        title, author, published, text = got
        slug = u.rsplit("/", 1)[1]
        doc = (
            "<!doctype html><html lang=en><head><meta charset=utf-8>"
            f"<title>{html.escape(title)}</title></head><body><article>"
            f"<h1>{html.escape(title)}</h1>\n{text}\n</article></body></html>\n"
        ).encode("utf-8")
        rel = f"talks/{slug}.html"
        (out / rel).write_bytes(doc)
        row = {
            "id": f"byuh:{re.sub(r'[^a-z0-9]+', '-', slug.lower()).strip('-')}",
            "kind": "article",
            "title": title,
            "authors": [author] if author else [],
            "published": published,
            "collection": "BYU–Hawaii Devotionals",
            "volume": None, "issue": None, "pages": None, "doi": None, "label_offset": None,
            "landing_url": u,
            "source_url": u,
            "file": rel,
            "media_type": "text/html",
            "sha256": hashlib.sha256(doc).hexdigest(),
            "bytes": len(doc),
            "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "licence": {"id": "all-rights-reserved", "evidence_url": u, "quote": NOTICE},
        }
        rowsf.write(json.dumps(row, ensure_ascii=False) + "\n")
        rowsf.flush()
        n += 1
        if n % 25 == 0:
            print(f"{n} talks", flush=True)
    seen = {}
    for l in rows_path.read_text().split("\n"):
        if l.strip():
            r = json.loads(l)
            seen[r["id"]] = r
    with open(out / "manifest.jsonl", "w", encoding="utf-8") as m:
        for r in seen.values():
            m.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"done: manifest {len(seen)} rows", flush=True)


if __name__ == "__main__":
    main()
