#!/usr/bin/env python3
"""BYU Speeches (speeches.byu.edu): devotionals, forums and commencement addresses (link only).

Reads the site's public WordPress REST API (`/wp-json/wp/v2/speech`, which robots.txt allows;
the site's own search page and PDFs it disallows are not touched), a hundred talks a request,
and saves each talk's text as one HTML file. "Read at source" opens the talk page.

    python3 harvest/byuspeeches.py --out /data/lectern/links/byuspeeches --year 1999
    python3 harvest/byuspeeches.py --out /data/lectern/links/byuspeeches          # everything

The licence is the notice at the foot of the talk ("© Intellectual Reserve, Inc." or
"© Brigham Young University"); a talk with none falls back to the site's FAQ, which says
speakers keep the rights. Both are all rights reserved, so every talk is link only.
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

UA = "Lectern/0.1 (+https://lectern.restorationcommons.org/about)"
API = "https://speeches.byu.edu/wp-json/wp/v2/speech"
FAQ = "https://speeches.byu.edu/faq/"
FAQ_QUOTE = (
    "Speakers who grant permission for BYU Speeches to publish their remarks (in audio, video, "
    "and/or text) retain the rights to their speeches."
)


def get(url, delay, state, tries=3):
    for attempt in range(tries):
        wait = state.get("last", 0) + delay - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        state["last"] = time.monotonic()
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (403, 418, 429):
                sys.exit(f"STOP: {e.code} at {url}")  # a challenge or a rate limit: never get past it
            if e.code in (500, 502, 503, 504) and attempt + 1 < tries:
                time.sleep(10 * (attempt + 1))
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt + 1 < tries:
                time.sleep(10 * (attempt + 1))
                continue
            raise


def talk_row(out, item):
    link = item["link"]
    rel_slug = link.split("/talks/", 1)[1].strip("/").replace("/", "--")
    rel = f"talks/{rel_slug}.html"
    title = html.unescape(item["title"]["rendered"]).strip()
    yoast = (item.get("yoast_head_json") or {}).get("title", "")
    parts = [p.strip() for p in html.unescape(yoast).split("|")]
    speaker = parts[1] if len(parts) >= 3 else None
    body = item["content"]["rendered"]
    if not body.strip():
        return None  # a talk with no text on the site (audio or video only)
    doc = (
        "<!doctype html><html lang=en><head><meta charset=utf-8>"
        f"<title>{html.escape(title)}</title></head><body><article>"
        f"<h1>{html.escape(title)}</h1>\n{body}\n</article></body></html>\n"
    ).encode("utf-8")
    path = os.path.join(out, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".part", "wb") as f:
        f.write(doc)
    os.replace(path + ".part", path)
    m = re.search(r"©[^<]{0,120}", body)
    notice = html.unescape(m.group(0)).strip() if m else None
    event = next((c.removeprefix("event_type-") for c in item.get("class_list", []) if c.startswith("event_type-")), None)
    return {
        "id": f"byuspeeches:{item['slug']}-{item['id']}",
        "kind": "article",
        "title": title,
        "authors": [speaker] if speaker else [],
        "published": item["date"][:10],
        "collection": "BYU Speeches" + (f" ({event})" if event else ""),
        "volume": None,
        "issue": None,
        "pages": None,
        "doi": None,
        "label_offset": None,
        "landing_url": link,
        "source_url": link,
        "file": rel,
        "media_type": "text/html",
        "sha256": hashlib.sha256(doc).hexdigest(),
        "bytes": len(doc),
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "licence": {
            "id": "all-rights-reserved",
            "evidence_url": link if notice else FAQ,
            "quote": notice or FAQ_QUOTE,
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--year", type=int, help="only talks dated in this year")
    ap.add_argument("--delay", type=float, default=1.0)
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    state, rows, page = {}, [], 1
    while True:
        q = {"per_page": 100, "page": page, "orderby": "date", "order": "asc"}
        if args.year:
            q["after"] = f"{args.year}-01-01T00:00:00"
            q["before"] = f"{args.year + 1}-01-01T00:00:00"
        try:
            data = json.loads(get(f"{API}?{urllib.parse.urlencode(q)}", args.delay, state))
        except urllib.error.HTTPError as e:
            if e.code == 400:  # past the last page
                break
            raise
        if not data:
            break
        for item in data:
            row = talk_row(args.out, item)
            if row:
                rows.append(row)
        print(f"page {page}: {len(data)} talks, {len(rows)} with text", flush=True)
        if len(data) < 100:
            break
        page += 1
    with open(os.path.join(args.out, "manifest.jsonl"), "w") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(f"done: manifest {len(rows)} rows", flush=True)


if __name__ == "__main__":
    main()
