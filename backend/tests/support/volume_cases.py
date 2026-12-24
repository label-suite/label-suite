"""The amounts of data ``annotation_volume.py`` can load for measuring the reads."""

from dataclasses import dataclass

__all__ = ["CASES", "Case"]


@dataclass(frozen=True)
class Case:
    """One amount of data to measure (system-design §資料量).

    Attributes:
        tasks: How many tasks there are.
        items: How many items each has.
        per_item: How many annotators share each item; the measured one is always among them.
        official: Whether the stage is the official run.
        mine: How many of the items the measured annotator holds; ``None`` for all of them.
        large: Whether the items have the largest contents, see ``large_contents``.
        prefilled: Whether the first item has the largest prefill, see ``triples_content``.
        shown: Whether the column that prefills is a reference in the question as well.
        submitted: Whether everything but the last item is submitted right away.
        talks: Whether the items are dialogues, see ``dialogue_contents``.
    """

    tasks: int
    items: int
    per_item: int
    official: bool = False
    mine: int | None = None
    large: bool = False
    prefilled: bool = False
    shown: bool = False
    submitted: bool = False
    talks: bool = False


CASES = {
    "official": Case(tasks=1, items=200_000, per_item=1, official=True),
    "trial": Case(tasks=1, items=200_000, per_item=3),
    "tasks": Case(tasks=100, items=2_000, per_item=3),
    "own-official": Case(tasks=1, items=200_000, per_item=1, official=True, mine=2_000),
    "own-trial": Case(tasks=1, items=200_000, per_item=3, mine=2_000),
    "content": Case(tasks=1, items=103, per_item=1, large=True),
    "prefill-small": Case(tasks=1, items=10, per_item=1, prefilled=True),
    "prefill": Case(tasks=1, items=200_000, per_item=1, prefilled=True),
    "prefill-shown": Case(tasks=1, items=10, per_item=1, prefilled=True, shown=True),
    "submit": Case(tasks=1, items=200_000, per_item=1, submitted=True),
    "dialogue": Case(tasks=1, items=10, per_item=1, talks=True),
}
"""The names are the ones ``scripts/measure-annotation-reads.mjs`` asks for."""
