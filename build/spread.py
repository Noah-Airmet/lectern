"""Which scan pages stand on the left when a book is read two pages at a time.

A book puts even printed pages on the left. From the printed page labels, vote on the pairing
that does that, as the GSA reader does (``spreadParity``): ``even`` means scan page 1 stands
alone and then 2-3, 4-5...; ``odd`` means 1-2, 3-4... With no plain printed numbers the cover
stands alone (``even``). The reader's copy of this is ``site/src/lib/spread.ts``.

``stamp(public_dir)`` writes the value into each paged document card of a snapshot's public
tree as ``spread``, reading the labels from the pages' text files beside it.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from pathlib import Path

LABEL = re.compile(r"^p\. (\d+)(?: \((?:PDF|scan) p\. (\d+)\))?$")


def spread_from_label(scan: int, label: str | None) -> str | None:
    m = LABEL.match((label or "").strip())
    if not m:
        return None
    at = int(m.group(2)) if m.group(2) else scan
    return "even" if (at - int(m.group(1))) % 2 == 0 else "odd"


def spread_from_labels(labels: Iterable[str | None]) -> str:
    votes = {"even": 0, "odd": 0}
    for i, label in enumerate(labels, 1):
        s = spread_from_label(i, label)
        if s:
            votes[s] += 1
    return "odd" if votes["odd"] > votes["even"] else "even"


def stamp(public: Path) -> int:
    """Add ``spread`` to every paged card under ``public/docs``. Returns how many were stamped."""
    done = 0
    for card_path in sorted((public / "docs").glob("*/*.json")):
        card = json.loads(card_path.read_text(encoding="utf-8"))
        if card.get("anchor_kind") != "page" or card.get("tier") != "open":
            continue
        ns, local = card["doc_id"].split(":", 1)
        pages = public / "text" / ns / local / card["version"]
        labels = []
        for n in range(1, int(card.get("unit_count") or 0) + 1):
            try:
                unit = json.loads((pages / f"p{n}.json").read_text(encoding="utf-8"))
            except (OSError, ValueError):
                labels.append(None)
                continue
            labels.append(unit.get("anchor_label"))
        card["spread"] = spread_from_labels(labels)
        card_path.write_text(
            json.dumps(card, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        done += 1
    return done


if __name__ == "__main__":
    import sys

    print(f"stamped {stamp(Path(sys.argv[1]))} cards")
