"""The statistics of what everybody answered for one item and one output type.

Specs 04-01 §審核員的處理狀況與逐列統計 第 70–72 條 and 03-03 §標記結果; the design is that of
task-progress-results §標記分布統計 and reviewer-list-rows D4. Both pages use this one computation,
so their numbers agree; how a number, a name or a sentence is written is up to each page, and so is
who may see it. The answers have passed ``check_answer_payload``.

An ``OutputTally`` takes one answer after the other and keeps none of them. The kinds of relations
are the only thing without a limit in the settings. They are counted by a digest of 16 bytes, and
when there are too many the tally goes on with a share of them: what it still counts it has counted
from the first answer on. The caller then reads the answers once more for each other share
(``shares``). So what it takes to count does not grow with the answers.
"""

import heapq
import math
from collections import Counter
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from hashlib import blake2b
from typing import Any, Literal

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_names import LabelNames

__all__ = [
    "MOST_RELATIONS",
    "DimensionStatistics",
    "LabelCount",
    "OutputStatistics",
    "OutputTally",
    "RelationCount",
    "RelationShare",
    "RelationsBy",
    "most_frequent",
    "relation_name",
]

type RelationsBy = Literal["relation", "name"]
"""Whether two relations are the same one when all three parts are, or already by their name."""

MOST_RELATIONS = 500_000
"""How many kinds of relations are counted at the same time."""

_ENTRY = 40
"""Bits that hold a place within an answer; the number of the answer and the count are above."""
_ANSWER = 24
_ONE = 1 << (_ENTRY + _ANSWER)


@dataclass(frozen=True, slots=True)
class RelationShare:
    """One of ``of`` equal shares of all kinds of relations; ``of`` is a power of two."""

    number: int = 0
    of: int = 1

    def has(self, digest: bytes) -> bool:
        """Whether a kind of relation belongs to this share."""
        return int.from_bytes(digest[:4]) % self.of == self.number


@dataclass(frozen=True, slots=True)
class LabelCount:
    """How often a label or a type was given; ``path`` has the name of every level."""

    path: tuple[str, ...]
    count: int


@dataclass(frozen=True, slots=True)
class DimensionStatistics:
    """The scores of one dimension, none of them rounded.

    Attributes:
        name: The dimension.
        mean: The mean.
        std: The population standard deviation.
        lower: 1.5 standard deviations below the mean.
        upper: 1.5 standard deviations above it.
    """

    name: str
    mean: float
    std: float
    lower: float
    upper: float


@dataclass(frozen=True, slots=True)
class RelationCount:
    """How often one kind of relation was given.

    Attributes:
        digest: What tells it apart from the others.
        answer: The answer it was first in, from 0, in the order they were added.
        entry: Its place in that answer, from 0; with both its words are read again.
        count: How often it was given.
    """

    digest: bytes
    answer: int
    entry: int
    count: int


@dataclass(frozen=True, slots=True)
class OutputStatistics:
    """The statistics of one output type.

    Attributes:
        bypassed: How many could not tell; they are in none of the others.
        labels: The labels or types, the most frequent first, then as the settings list them.
        dimensions: The dimensions somebody scored, in the settings' order.
        relations: The kinds of relations of the tally's share, the most frequent first, then as
            they first came; at most as many as were asked for.
        relation_kinds: How many kinds that share has.
    """

    bypassed: int
    labels: tuple[LabelCount, ...]
    dimensions: tuple[DimensionStatistics, ...]
    relations: tuple[RelationCount, ...]
    relation_kinds: int


def relation_name(relation: Mapping[str, Any]) -> str:
    """Return what a relation is called: its type, or the words that show it when it has none."""
    name: str = relation["type"] if "type" in relation else relation["relation"]["text"]
    return name


def _whole(relation: Mapping[str, Any]) -> tuple[str, ...]:
    return relation["subject"]["text"], relation_name(relation), relation["object"]["text"]


_KEYS: Mapping[RelationsBy, Callable[[Mapping[str, Any]], tuple[str, ...]]] = {
    "relation": _whole,
    "name": lambda relation: (relation_name(relation),),
}


def _digest(parts: Sequence[str]) -> bytes:
    """Return 16 bytes that tell the parts apart, also where one ends and the next begins."""
    summed = blake2b(digest_size=16)
    for part in parts:
        written = part.encode()
        summed.update(len(written).to_bytes(8))
        summed.update(written)
    return summed.digest()


def most_frequent(relations: Iterable[RelationCount], most: int | None) -> list[RelationCount]:
    """Return the kinds given most often, then those that came first; ``None`` returns them all.

    It also puts the results of several shares together: a kind is in one of them only.
    """

    def order(each: RelationCount) -> tuple[int, int, int]:
        return -each.count, each.answer, each.entry

    return sorted(relations, key=order) if most is None else heapq.nsmallest(most, relations, order)


class OutputTally:
    """Counts the answers to one output type.

    Args:
        presentation: The registered form of its answers.
        names: The labels of its settings.
        dimensions: The names of its dimensions, in the settings' order.
        relations_by: What makes two relations the same one.
        share: Which kinds of relations to count.
        most_relations: How many kinds to count at the same time; tests pass a small one.
    """

    def __init__(
        self,
        presentation: Presentation,
        *,
        names: LabelNames | None = None,
        dimensions: Sequence[str] = (),
        relations_by: RelationsBy = "relation",
        share: RelationShare | None = None,
        most_relations: int = MOST_RELATIONS,
    ) -> None:
        self._names = names or LabelNames()
        self._dimensions = tuple(dimensions)
        self._key = _KEYS[relations_by]
        self._share = self._first_share = share or RelationShare()
        self._most = most_relations
        self._answers = self._bypassed = 0
        self._labels: Counter[tuple[str, ...]] = Counter()
        self._scores: dict[str, list[float]] = {}
        # A count with the first place below it: one number for each kind of relation.
        self._relations: dict[bytes, int] = {}
        self._add: Callable[[Mapping[str, Any]], None] = {
            "labels": self._add_labels,
            "scores": self._add_scores,
            "spans": self._add_spans,
            "relations": self._add_relations,
            "text": lambda _value: None,
        }[presentation]

    def add(self, value: Mapping[str, Any] | None, *, bypassed: bool) -> None:
        """Add the next answer; the order they come in decides which relation came first.

        Args:
            value: The stored value; ``None`` when the output type was not answered.
            bypassed: Whether the annotator could not tell. That is counted and nothing else.

        Raises:
            LookupError: It has a label the settings do not have.
        """
        if bypassed:
            self._bypassed += 1
        elif value is not None:
            self._add(value)
        self._answers += 1

    def _add_labels(self, value: Mapping[str, Any]) -> None:
        self._count_labels(tuple(path) for path in value["paths"])

    def _add_spans(self, value: Mapping[str, Any]) -> None:
        self._count_labels((span["label"],) for span in value["spans"])

    def _count_labels(self, paths: Iterable[tuple[str, ...]]) -> None:
        for path in paths:
            # Fails here, while it is known whose answer it is.
            self._names.place(path)
            self._labels[path] += 1

    def _add_scores(self, value: Mapping[str, Any]) -> None:
        for score in value["scores"]:
            self._scores.setdefault(score["dimension"], []).append(score["value"])

    def _add_relations(self, value: Mapping[str, Any]) -> None:
        counted = self._relations
        for entry, relation in enumerate(value["triples"]):
            digest = _digest(self._key(relation))
            known = counted.get(digest)
            if known is not None:
                counted[digest] = known + _ONE
            elif self._share.has(digest):
                counted[digest] = _ONE | self._answers << _ENTRY | entry
                if len(counted) > self._most:
                    self._go_on_with_half()

    def _go_on_with_half(self) -> None:
        """Leave every second kind to another reading; of the others nothing was missed."""
        self._share = RelationShare(self._share.number, 2 * self._share.of)
        for digest in [each for each in self._relations if not self._share.has(each)]:
            del self._relations[digest]

    def shares(self) -> tuple[RelationShare, ...]:
        """Return the shares this tally has left out of its own; mostly none.

        Each needs a tally of its own and all answers once more, and may leave out others again.
        """
        first, left = self._first_share, self._share
        return tuple(
            RelationShare(number, left.of)
            for number in range(first.number + first.of, left.of, first.of)
        )

    def result(self, *, most_relations: int | None = None) -> OutputStatistics:
        """Return the statistics of what was added.

        Args:
            most_relations: Only this many kinds of relations, the first ones; all of the share
                without it.
        """
        labels = sorted(
            self._labels.items(), key=lambda each: (-each[1], self._names.place(each[0]))
        )
        return OutputStatistics(
            bypassed=self._bypassed,
            labels=tuple(LabelCount(self._names.path(path), count) for path, count in labels),
            dimensions=tuple(
                _of_dimension(name, self._scores[name])
                for name in self._dimensions
                if name in self._scores
            ),
            relations=tuple(most_frequent(map(_relation, self._relations.items()), most_relations)),
            relation_kinds=len(self._relations),
        )


def _relation(counted: tuple[bytes, int]) -> RelationCount:
    digest, known = counted
    return RelationCount(
        digest=digest,
        answer=known >> _ENTRY & (1 << _ANSWER) - 1,
        entry=known & (1 << _ENTRY) - 1,
        count=known // _ONE,
    )


def _of_dimension(name: str, scores: Sequence[float]) -> DimensionStatistics:
    mean = math.fsum(scores) / len(scores)
    std = math.sqrt(math.fsum((score - mean) ** 2 for score in scores) / len(scores))
    return DimensionStatistics(name, mean, std, mean - 1.5 * std, mean + 1.5 * std)
