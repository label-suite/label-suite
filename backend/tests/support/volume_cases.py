"""The amounts of data ``annotation_volume.py`` can load for measuring the reads."""

from dataclasses import dataclass

from tests.support.large_rulings import Rulings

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
        reviewers: How many reviewers share the reviews of everything, which 40 annotators have
            submitted; the measured account is one of them (``review_run_volume.add_large_review``).
        settled: How many of those are finalized.
        disputed: How many are in dispute; with any, the measured reviewer arbitrates.
        left: How many more annotators have left the task without submitting anything.
        trial: Whether the run they review is a dry run even with one annotator to an item.
        leads: Whether the measured reviewer leads the task as well.
        large_answers: How many items, from the first, have answers of 5 MiB each.
        open_items: How many items, from the last, nobody has submitted.
        excluded: How many items, from the first, have none but excluded slots.
        elsewhere: How many slots of another task are excluded, three to an item.
        rulings: What was ruled on; the measured reviewer arbitrates then.
        ruled_elsewhere: How many units of another task a ruling settled.
        resolved_elsewhere: How many units of another task the project leader settled.
        people: How many annotators share the items evenly, one to each; see ``shared_run``.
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
    reviewers: int = 0
    settled: int = 0
    disputed: int = 0
    left: int = 0
    trial: bool = False
    leads: bool = False
    large_answers: int = 0
    open_items: int = 0
    excluded: int = 0
    elsewhere: int = 0
    rulings: Rulings | None = None
    ruled_elsewhere: int = 0
    resolved_elsewhere: int = 0
    people: int = 0


_DISPUTES = Rulings(left=2_000, many=2, idle=True)
"""Of 20,000 units in dispute two have 500 items, and one item of 2,000 is left to the leader."""

_LEFT = Rulings(left=20_000, many=2, idle=True, resolved=10_000)
"""Of 20,000 units an arbiter took neither side of half are resolved, and two have 500 items."""

_OPEN = Rulings(many=6, idle=True, nobody=True)
"""Nobody arbitrates, so everything in dispute waits for the project leader; six have 500 items."""

_PARTIES = Rulings(many=6, idle=True, parties=True)
"""The same with two arbiters, who both had a part in every unit in dispute."""

_POOL = Rulings(left=20_000, many=2, idle=True)
"""An arbiter took neither side of 20,000 units, and nothing of them is resolved."""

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
    "next-item": Case(tasks=1, items=200_000, per_item=1, people=50),
    "next-item-more": Case(tasks=1, items=200_000, per_item=1, people=20),
    "recount": Case(tasks=1, items=200_000, per_item=1, submitted=True),
    "dialogue": Case(tasks=1, items=10, per_item=1, talks=True),
    "review": Case(tasks=1, items=200_000, per_item=1, reviewers=10),
    "review-arbiter": Case(
        tasks=1, items=200_000, per_item=1, reviewers=10, settled=100_000, disputed=1_000
    ),
    "review-trial": Case(tasks=1, items=200_000, per_item=3, reviewers=10),
    "review-left": Case(tasks=1, items=200_000, per_item=1, reviewers=10, left=5_000),
    "review-large": Case(tasks=1, items=10, per_item=20, reviewers=10, large_answers=3),
    "send-review": Case(tasks=1, items=200_000, per_item=1, reviewers=10, leads=True),
    "send-review-trial": Case(
        tasks=1, items=200_000, per_item=1, reviewers=10, leads=True, trial=True
    ),
    "summary-new": Case(tasks=1, items=200_000, per_item=1, reviewers=10, open_items=200_000),
    "summary-late": Case(tasks=1, items=200_000, per_item=1, reviewers=10, open_items=20),
    "summary-done": Case(tasks=1, items=200_000, per_item=1, reviewers=10, settled=200_000),
    "summary-trial-new": Case(tasks=1, items=200_000, per_item=3, reviewers=10, open_items=200_000),
    "summary-trial-late": Case(tasks=1, items=200_000, per_item=3, reviewers=10, open_items=20),
    "summary-trial-done": Case(tasks=1, items=200_000, per_item=3, reviewers=10, settled=600_000),
    "summary-excluded": Case(
        tasks=1, items=200_000, per_item=1, reviewers=10, open_items=20, excluded=100_000
    ),
    "summary-elsewhere": Case(
        tasks=1, items=200_000, per_item=1, reviewers=10, open_items=20, elsewhere=600_000
    ),
    "summary-trial-few": Case(
        tasks=1, items=200_000, per_item=3, reviewers=10, open_items=20, elsewhere=300
    ),
    "arbitrate": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_DISPUTES,
    ),
    "arbitrate-trial": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_DISPUTES,
        trial=True,
    ),
    "arbitrate-elsewhere": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_DISPUTES,
        ruled_elsewhere=200_000,
    ),
    "arbitrate-new": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        open_items=200_000,
        rulings=Rulings(),
    ),
    "arbitrate-done": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        settled=200_000,
        rulings=Rulings(settled=20_000),
    ),
    "resolve": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_LEFT,
    ),
    "resolve-trial": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_LEFT,
        trial=True,
    ),
    "resolve-elsewhere": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_LEFT,
        resolved_elsewhere=200_000,
    ),
    "resolve-wide": Case(
        tasks=1,
        items=2_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=1_000,
        rulings=Rulings(left=1_000, many=100, idle=True, one_left=True),
    ),
    "leader": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_OPEN,
    ),
    "leader-trial": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_OPEN,
        trial=True,
    ),
    "leader-two": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_PARTIES,
    ),
    "leader-pool": Case(
        tasks=1,
        items=200_000,
        per_item=1,
        reviewers=10,
        leads=True,
        disputed=20_000,
        rulings=_POOL,
    ),
}
"""The names are the ones ``scripts/measure-annotation-reads.mjs`` asks for."""
