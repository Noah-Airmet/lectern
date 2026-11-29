#!/usr/bin/env python3
"""The Church's publications (churchofjesuschrist.org): magazines, manuals, scriptures and study
aids, church history, For the Strength of Youth, YA Weekly (link only).

Authorised: Noah Airmet, 2026-11-29: the Church gave Pulpit "full authorization to download
everything on the church site", and it extends to Restoration Commons (see
shelf/sources/church-publications.md). The Terms of Use's ban on robots is lifted for this use,
and the harvest is polite anyway: it says who it is, keeps to about two requests a second, backs
off on errors, stops at a bot challenge, and logs every fetch.

It reads the pages the way the Gospel Library app does, through the site's own content API
(`/study/api/v3/language-pages/type/content?lang=eng&uri=...`), which returns each page as JSON with
the body as HTML. Paragraph ids (`p1`, `p2`, ..., verses, notes) are kept, and so are the printed
page breaks. A page that is only a table of contents (`<nav class="manifest">`) is not stored; its
links are followed, so issues missing from the sitemaps are still found.

    python3 harvest/church.py plan --sitemaps /data/lectern/links/church/sitemaps --out /data/lectern/links/church
    setsid nohup python3 harvest/church.py run --out /data/lectern/links/church > /data/lectern/links/church/run.log 2>&1 &

`plan` writes `queue.tsv` (family, uri), in the order the run takes them. `run` is resumable: a page
already on disk is skipped (a table of contents is re-read from its cached link list), and
`manifest.jsonl` is rewritten from `rows.jsonl` as it goes. `touch <out>/STOP` ends the run cleanly.
Skipped on purpose: General Conference talks (Pulpit already holds 1971 to the present), videos,
broadcast pages that are only media, and anything the sitemaps do not list as a study page.
"""

import argparse
import gzip
import hashlib
import html
import http.client
import json
import os
import re
import sys
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

HOST = "www.churchofjesuschrist.org"
UA = "Lectern/0.1 (+https://lectern.restorationcommons.org/about)"
API = "/study/api/v3/language-pages/type/content?lang=eng&uri="
SITE = f"https://{HOST}"
TERMS = f"{SITE}/legal/terms-of-use?lang=eng"
TERMS_QUOTE = (
    "Any other use of information or materials found at this site, including any use by "
    "organizations or legal entities, is not permitted without our prior written permission."
)

# first path segment under /study -> (namespace, collection name shown, priority)
FAMILIES = {
    "ya-weekly": ("yaweekly", "Young Adult Weekly", 1),
    "ftsoy": ("ftsoy", "For the Strength of Youth", 2),
    "scriptures": ("scripture", "Scriptures and Study Aids", 3),
    "ensign": ("ensign", "Ensign", 4),
    "liahona": ("liahona", "Liahona", 5),
    "friend": ("friend", "Friend", 6),
    "new-era": ("newera", "New Era", 7),
    "manual": ("church", "Church Manuals and Handbooks", 8),
    "history": ("churchhistory", "Church History", 9),
    "youth": ("youth", "Children and Youth", 10),
    "broadcasts": ("broadcast", "Church Broadcasts", 11),
    "church-historians-press": ("chp", "Church Historian's Press", 12),
}
MAGAZINES = ("ensign", "liahona", "friend", "new-era")
# Not harvested: Pulpit holds General Conference 1971 to now; the rest are media or test pages.
SKIP_FAMILIES = {"general-conference", "video", "videos-and-images", "test", "magazines", "music"}
# robots.txt asks robots to stay out of this one; kept out although the Church authorised the rest.
DISALLOWED = ("/manual/handbook-1-stake-presidents-and-bishops",)


def log(msg):
    print(f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ} {msg}", flush=True)


def norm_uri(path):
    """A sitemap URL or link to the content API's uri: '/ensign/1985/05/x', no query."""
    path = re.sub(r"^https?://[^/]+", "", path)
    path = path.split("#", 1)[0].split("?", 1)[0]
    if not path.startswith("/study/"):
        return None
    uri = path[len("/study"):].rstrip("/")
    return uri or None


def safe_part(p):
    p = re.sub(r"[^A-Za-z0-9._-]", "_", p)
    if len(p) > 150:
        p = p[:120] + "-" + hashlib.sha1(p.encode()).hexdigest()[:8]
    return p


def rel_path(uri):
    return "/".join(safe_part(p) for p in uri.strip("/").split("/"))


def plan(args):
    out = Path(args.out)
    seen, by_family = set(), {}
    skipped = {}
    for sm in sorted(Path(args.sitemaps).glob("sitemap_*.xml")):
        for m in re.finditer(r"<loc>([^<]+)</loc>", sm.read_text(encoding="utf-8")):
            uri = norm_uri(html.unescape(m.group(1)))
            if not uri or uri in seen:
                continue
            seen.add(uri)
            fam = uri.split("/")[1]
            if fam in SKIP_FAMILIES or fam not in FAMILIES or uri.startswith(DISALLOWED):
                skipped[fam] = skipped.get(fam, 0) + 1
                continue
            by_family.setdefault(fam, []).append(uri)
    # Issue tables of contents, so issues the sitemaps miss are found.
    for mag in MAGAZINES:
        for year in range(1971, 2028):
            for month in range(1, 13):
                uri = f"/{mag}/{year}/{month:02d}"
                if uri not in seen:
                    seen.add(uri)
                    by_family.setdefault(mag, []).insert(0, uri)
    # A manual's own table of contents, in case the sitemap omits some of its lessons.
    for slug in sorted({u.split("/")[2] for u in by_family.get("manual", []) if u.count("/") >= 3}):
        by_family["manual"].append(f"/manual/{slug}")
    with open(out / "queue.tsv", "w", encoding="utf-8") as f:
        for fam in sorted(by_family, key=lambda k: FAMILIES[k][2]):
            for uri in by_family[fam]:
                f.write(f"{fam}\t{uri}\n")
    for fam in sorted(by_family, key=lambda k: FAMILIES[k][2]):
        log(f"queue {fam}: {len(by_family[fam])}")
    log("skipped by family: " + ", ".join(f"{k} {v}" for k, v in sorted(skipped.items(), key=lambda kv: -kv[1])[:25]))


class Limiter:
    """One clock for every thread: request starts are at least `delay` seconds apart."""

    def __init__(self, delay):
        self.delay = delay
        self.next = 0.0
        self.lock = threading.Lock()
        self.fails403 = 0

    def wait(self):
        with self.lock:
            now = time.monotonic()
            t = max(now, self.next)
            self.next = t + self.delay
        if t > now:
            time.sleep(t - now)


class Client:
    def __init__(self, limiter):
        self.lim = limiter
        self.local = threading.local()

    def get(self, uri):
        """(status, bytes). Waits its turn, backs off on throttling and server errors."""
        path = API + uri
        lim = self.lim
        for attempt in range(7):
            lim.wait()
            try:
                conn = getattr(self.local, "conn", None)
                if conn is None:
                    conn = self.local.conn = http.client.HTTPSConnection(HOST, timeout=60)
                conn.request("GET", path, headers={"User-Agent": UA, "Accept": "application/json", "Accept-Encoding": "gzip"})
                r = conn.getresponse()
                body = r.read()
                if r.getheader("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
                status = r.status
            except (OSError, http.client.HTTPException, EOFError):
                self.local.conn = None
                pause = min(900, 20 * 2**attempt)
                log(f"error {uri}: connection; pause {pause}s")
                time.sleep(pause)
                continue
            if status == 200 or status == 404:
                lim.fails403 = 0
                return status, body
            if status == 403:
                lim.fails403 += 1
                log(f"403 at {uri} ({lim.fails403}): {body[:120]!r}")
                if lim.fails403 >= 3:
                    os._exit(3)  # a bot challenge: not getting past it
                time.sleep(60)
                continue
            if status in (429, 500, 502, 503, 504):
                pause = min(900, 30 * 2**attempt)
                if status == 429:
                    lim.delay = min(lim.delay * 1.5, 5.0)
                    log(f"429 at {uri}; delay now {lim.delay:.2f}s")
                log(f"{status} at {uri}; pause {pause}s")
                time.sleep(pause)
                continue
            return status, body
        return 0, b""


def strip_media(body):
    body = re.sub(r"<video\b.*?</video>", "", body, flags=re.S)
    body = re.sub(r"<audio\b.*?</audio>", "", body, flags=re.S)
    body = re.sub(r"<img\b[^>]*>", "", body)
    return body


def toc_links(body):
    out = []
    for m in re.finditer(r'href="(/study/[^"]+)"', body):
        uri = norm_uri(html.unescape(m.group(1)))
        if uri and uri not in out:
            out.append(uri)
    return out


def clean(s):
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def make_row(uri, fam, data, ids):
    ns, coll, _ = FAMILIES[fam]
    meta = data.get("meta") or {}
    body = (data.get("content") or {}).get("body") or ""
    title = clean(meta.get("title") or "") or clean((re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S) or [None, ""])[1])
    attrs = meta.get("pageAttributes") or {}
    kind_attr = attrs.get("data-content-type")
    authors, published = [], None
    try:
        sd = json.loads(meta.get("structuredData") or "{}")
        a = (sd.get("mainEntity") or {}).get("author")
        if isinstance(a, dict) and a.get("name"):
            authors = [a["name"]]
        elif isinstance(a, list):
            authors = [x["name"] for x in a if isinstance(x, dict) and x.get("name")]
        if sd.get("datePublished"):
            published = sd["datePublished"][:10]
    except (ValueError, TypeError):
        pass
    if not authors:
        m = re.search(r'class="author-name"[^>]*>(.*?)</p>', body, re.S)
        if m:
            name = re.sub(r"^By\s+", "", clean(m.group(1)))
            if name:
                authors = [name]
    parts = uri.strip("/").split("/")
    volume = issue = None
    if fam in MAGAZINES and len(parts) >= 3 and re.fullmatch(r"\d{4}", parts[1]) and re.fullmatch(r"\d{2}", parts[2]):
        volume, issue = parts[1], parts[2]
        if not published or published[:7] != f"{parts[1]}-{parts[2]}":
            published = f"{parts[1]}-{parts[2]}"
    collection = coll
    if fam == "manual":
        m = re.search(r'class="reference"[^>]*>.*?<cite>(.*?)</cite>(?:\s*\((\d{4})\))?', body, re.S)
        if m:
            collection = clean(m.group(1)) or coll
            if m.group(2) and not published:
                published = m.group(2)
    local = re.sub(r"[^a-z0-9]+", "-", "-".join(parts[1:]).lower()).strip("-")
    doc_id = f"{ns}:{local}"
    if doc_id in ids and ids[doc_id] != uri:
        doc_id += "-" + hashlib.sha1(uri.encode()).hexdigest()[:6]
    ids[doc_id] = uri
    page = f"{SITE}/study{uri}?lang=eng"
    h1 = "" if re.search(r"<h1\b", body) else f"<h1>{html.escape(title)}</h1>\n"
    doc = (
        "<!doctype html><html lang=en><head><meta charset=utf-8>"
        f"<title>{html.escape(title)}</title></head><body>"
        f'<article data-uri="{html.escape(uri)}" data-content-type="{html.escape(kind_attr or "")}">'
        f"{h1}{strip_media(body)}\n</article></body></html>\n"
    ).encode("utf-8")
    rel = f"pages/{rel_path(uri)}.html"
    return doc, rel, {
        "id": doc_id,
        "kind": "article",
        "title": title,
        "authors": authors,
        "published": published,
        "collection": collection,
        "volume": volume,
        "issue": issue,
        "pages": None,
        "doi": None,
        "label_offset": None,
        "landing_url": page,
        "source_url": page,
        "file": rel,
        "media_type": "text/html",
        "sha256": hashlib.sha256(doc).hexdigest(),
        "bytes": len(doc),
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "section": kind_attr,
        "no_index": bool(data.get("noIndex")),
        "licence": {"id": "all-rights-reserved", "evidence_url": TERMS, "quote": TERMS_QUOTE},
    }


def write_manifest(out):
    rows = {}
    rp = out / "rows.jsonl"
    if rp.exists():
        for line in rp.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                rows[r["file"]] = r
    tmp = out / "manifest.jsonl.part"
    with open(tmp, "w", encoding="utf-8") as f:
        for r in rows.values():
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    os.replace(tmp, out / "manifest.jsonl")
    return len(rows)


def run(args):
    out = Path(args.out)
    client = Client(Limiter(args.delay))
    pool = ThreadPoolExecutor(args.threads)
    queue = [tuple(l.rstrip("\n").split("\t")) for l in (out / "queue.tsv").read_text().splitlines() if l.strip()]
    ids, seen = {}, set()
    rows_path = out / "rows.jsonl"
    done_files = set()
    if rows_path.exists():
        for line in rows_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                ids[r["id"]] = (r["landing_url"].split("/study", 1)[1].split("?", 1)[0])
                done_files.add(r["file"])
    (out / "toc").mkdir(exist_ok=True)
    missing_path = out / "missing.tsv"
    stats = {"ok": 0, "toc": 0, "missing": 0, "restricted": 0, "failed": 0, "skipped": 0}
    fetchlog = open(out / "fetch.log", "a", encoding="utf-8")
    rowsf = open(rows_path, "a", encoding="utf-8")
    t0 = time.monotonic()
    families = []
    for fam, _ in queue:
        if fam not in families:
            families.append(fam)
    def fetch(uri):
        t1 = time.monotonic()
        status, raw = client.get(uri)
        return status, raw, int((time.monotonic() - t1) * 1000)

    def process(fam, uri, status, raw, ms, pending):
        fetchlog.write(f"{datetime.now(timezone.utc):%Y-%m-%dT%H:%M:%SZ}\t{status}\t{uri}\t{len(raw)}\t{ms}\n")
        fetchlog.flush()
        if status == 404:
            stats["missing"] += 1
            with open(missing_path, "a") as f:
                f.write(f"{uri}\n")
            return
        if status != 200:
            stats["failed"] += 1
            with open(out / "failed.tsv", "a") as f:
                f.write(f"{status}\t{uri}\n")
            return
        try:
            data = json.loads(raw)
        except ValueError:
            stats["failed"] += 1
            with open(out / "failed.tsv", "a") as f:
                f.write(f"badjson\t{uri}\n")
            return
        body = (data.get("content") or {}).get("body") or ""
        if data.get("restricted"):
            stats["restricted"] += 1
            with open(out / "restricted.tsv", "a") as f:
                f.write(f"{uri}\n")
            return
        if '<nav class="manifest"' in body and 'class="body-block"' not in body:
            kids = toc_links(body)
            tocf_of(uri).write_text("\n".join(kids))
            pending.extend(k for k in kids if k not in seen and k.split("/")[1] == fam and not k.startswith(DISALLOWED))
            stats["toc"] += 1
            return
        if not body.strip():
            stats["missing"] += 1
            with open(missing_path, "a") as f:
                f.write(f"{uri}\tempty\n")
            return
        doc, rel, row = make_row(uri, fam, data, ids)
        path = out / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(str(path) + ".part", "wb") as f:
            f.write(doc)
        os.replace(str(path) + ".part", path)
        rowsf.write(json.dumps(row, ensure_ascii=False) + "\n")
        rowsf.flush()
        done_files.add(rel)
        stats["ok"] += 1

    def tocf_of(uri):
        return out / "toc" / (hashlib.sha1(uri.encode()).hexdigest() + ".txt")

    for fam in families:
        pending = [u for f, u in queue if f == fam]
        i = 0
        window = deque()  # (uri, future): a few requests in flight, handled in order
        while i < len(pending) or window:
            while i < len(pending) and len(window) < args.threads * 2:
                uri = pending[i]
                i += 1
                if uri in seen:
                    continue
                seen.add(uri)
                rel = f"pages/{rel_path(uri)}.html"
                if rel in done_files:
                    stats["skipped"] += 1
                    continue
                tocf = tocf_of(uri)
                if tocf.exists():
                    kids = [k for k in tocf.read_text().split("\n") if k]
                    pending.extend(k for k in kids if k not in seen and k.split("/")[1] == fam)
                    stats["skipped"] += 1
                    continue
                window.append((uri, pool.submit(fetch, uri)))
            if not window:
                continue
            uri, fut = window.popleft()
            status, raw, ms = fut.result()
            process(fam, uri, status, raw, ms, pending)
            if os.path.exists(out / "STOP"):
                log("STOP file; ending")
                for _, f in window:
                    f.cancel()
                write_manifest(out)
                return
            n = sum(stats.values())
            if n % 500 == 0:
                rate = n / max(1, time.monotonic() - t0)
                log(f"{fam} {i}/{len(pending)}: {stats} {rate:.2f}/s")
                write_manifest(out)
        log(f"family {fam} done: {stats}")
        write_manifest(out)
    log(f"all done: {stats}")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("--sitemaps", required=True)
    p.add_argument("--out", required=True)
    r = sub.add_parser("run")
    r.add_argument("--out", required=True)
    r.add_argument("--delay", type=float, default=0.5, help="seconds between request starts, all threads together")
    r.add_argument("--threads", type=int, default=2)
    args = ap.parse_args()
    {"plan": plan, "run": run}[args.cmd](args)


if __name__ == "__main__":
    main()
