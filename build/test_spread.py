"""python3 build/test_spread.py (or pytest): the pairing vote and the card stamp."""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from spread import spread_from_label, spread_from_labels, stamp  # noqa: E402


def test_label() -> None:
    assert spread_from_label(40, "p. 40") == "even"
    assert spread_from_label(362, "p. 332 (PDF p. 362)") == "even"
    assert spread_from_label(361, "p. 330 (PDF p. 361)") == "odd"
    assert spread_from_label(14, "p. xii (PDF p. 14)") is None
    assert spread_from_label(1, None) is None


def test_vote() -> None:
    front = [f"p. {r} (PDF p. {i})" for i, r in enumerate(["i", "ii", "iii"], 1)]
    assert spread_from_labels(front + [f"p. {n - 3} (PDF p. {n})" for n in range(4, 40)]) == "odd"
    assert spread_from_labels(front + [f"p. {n - 2} (PDF p. {n})" for n in range(4, 40)]) == "even"
    assert spread_from_labels([None, None]) == "even"


def test_stamp() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        public = Path(tmp)
        (public / "docs" / "x").mkdir(parents=True)
        (public / "text" / "x" / "b" / "r1").mkdir(parents=True)
        book = {"doc_id": "x:b", "version": "r1", "anchor_kind": "page", "tier": "open", "unit_count": 5}
        web = {"doc_id": "x:w", "version": "v1", "anchor_kind": "block", "tier": "open", "unit_count": 3}
        (public / "docs" / "x" / "b.json").write_text(json.dumps(book))
        (public / "docs" / "x" / "w.json").write_text(json.dumps(web))
        for n in range(1, 6):
            label = f"p. {n - 1} (PDF p. {n})" if n > 1 else "Cover (PDF p. 1)"
            (public / "text" / "x" / "b" / "r1" / f"p{n}.json").write_text(json.dumps({"anchor_label": label}))
        assert stamp(public) == 1
        assert json.loads((public / "docs" / "x" / "b.json").read_text())["spread"] == "odd"
        assert "spread" not in json.loads((public / "docs" / "x" / "w.json").read_text())


if __name__ == "__main__":
    test_label()
    test_vote()
    test_stamp()
    print("ok")
