"""The largest items an import still takes, for measuring how long it takes to read one.

``annotation_volume.py`` writes them. The content is made up.
"""

from collections.abc import Iterator, Sequence
from typing import Any

from app.modules.dataset.column_facts import ColumnFacts, stored_facts
from app.modules.dataset.reading_rules import MAX_NESTING, MAX_RECORD_BYTES
from app.modules.task.item_fields import INDENTED_JSON_MAX_BYTES

__all__ = ["LINKS", "RELATIONS", "facts_of", "large_contents", "triples_content"]

LINKS = "links"
"""The column of triples that prefills the task of a case with ``prefilled``."""
RELATIONS = "relation_identification"
_FACTS = {
    "id": ColumnFacts("label", complete=True, sound=True, objects=False),
    "text": ColumnFacts("label", complete=True, sound=True, objects=False),
    LINKS: ColumnFacts("triples", complete=True, sound=True, objects=True),
}


def facts_of(columns: Sequence[str]) -> dict[str, Any]:
    """Return what an import would have counted of these columns of the measured dataset."""
    return stored_facts({name: _FACTS[name] for name in columns})


def large_contents() -> Iterator[str]:
    """Yield the public halves of the case ``content``, each one a record the import still takes.

    A text and a list of 100 levels of 1 MiB; a list whose indented text is exactly as long as
    an item's may be; fifty texts and fifty lists of numbers of 1 MiB.
    """

    def text() -> str:
        room = MAX_RECORD_BYTES - len('{"text":""}')
        return '{"text":"' + "字" * (room // 3) + '"}'

    def numbers(levels: int) -> str:
        room = MAX_RECORD_BYTES - len('{"text":}') - 2 * levels
        inside = ",".join(["1"] * ((room + 1) // 2))
        return '{"text":' + "[" * levels + inside + "]" * levels + "}"

    yield text()
    yield numbers(MAX_NESTING - 1)
    # Every element takes five bytes: a line break, two spaces, the digit and a comma.
    yield '{"text":[' + ",".join(["1"] * ((INDENTED_JSON_MAX_BYTES - 2) // 5)) + "]}"
    for _ in range(50):
        yield text()
    for _ in range(50):
        yield numbers(1)


def triples_content() -> str:
    """Return the public half that grows most when it prefills: almost 1 MiB of empty triples."""
    start, triple, end = '{"id":"ITEM-1","text":"t","links":[', '{"e1":"","rel":"","e2":""}', "]}"
    count = (MAX_RECORD_BYTES - len(start) - len(end) + 1) // (len(triple) + 1)
    return start + ",".join([triple] * count) + end
