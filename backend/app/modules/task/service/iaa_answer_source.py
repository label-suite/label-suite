"""Whose answer to an item counts for the agreement (iaa-computing D4; design §共同規則).

An annotator is an account, whichever memberships it had. When it has two answers to an item, the
one submitted first is chosen, and only then it is judged: "unable to determine" is a missing
value, never an empty answer, and the later answer does not take its place. Answers are read page
by page, and no transaction is open while a page is computed.
"""

import hashlib
import json
import uuid
from collections import defaultdict
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from app.modules.task.iaa_measures import Annotator
from app.modules.task.repository import IaaAnswerRepository, IaaAnswerRow

__all__ = ["AnswerPage", "RoundAnswers"]


@dataclass(frozen=True, slots=True)
class AnswerPage:
    """Some items in a row, in list order.

    Attributes:
        item_ids: The items somebody submitted an answer to, valid or not.
        answers: Per item with a valid answer the value of each annotator, by a number that is
            his for the whole round. It can be gone through once. The answers to an item are
            decoded when it is its turn, so that no more than one item's stand in memory.
    """

    item_ids: tuple[uuid.UUID, ...]
    answers: Iterator[tuple[uuid.UUID, Mapping[Annotator, Any]]] = field(repr=False)


class RoundAnswers:
    """The valid answers of a round to one output type.

    The counts and the digest are complete once every page and its answers have been gone through.

    Args:
        db: The worker's session. It is rolled back after every page, so it must hold no change.
        run_id: The dry run of the round.
        output_key: The output type.
        config_version_id: The settings frozen for the round; only for the digest.
        algorithm_version: What computes the answers; only for the digest.

    Attributes:
        item_count: How many items have a valid answer.
        shared_items: How many have the valid answers of two annotators or more.
    """

    def __init__(
        self,
        db: Session,
        run_id: uuid.UUID,
        *,
        output_key: str,
        config_version_id: uuid.UUID,
        algorithm_version: str,
    ) -> None:
        self._db = db
        self._answers = IaaAnswerRepository(db)
        self._run_id = run_id
        self._output_key = output_key
        self._numbers: dict[uuid.UUID, Annotator] = {}
        self._digest = hashlib.sha256(
            f"{algorithm_version}|{output_key}|{config_version_id}".encode()
        )
        self.item_count = 0
        self.shared_items = 0

    @property
    def annotator_count(self) -> int:
        """How many annotators have a valid answer."""
        return len(self._numbers)

    def digest(self) -> str:
        """Return the SHA-256 of what was read: the records and their versions, no content."""
        return self._digest.hexdigest()

    def pages(self) -> Iterator[AnswerPage]:
        """Yield the round a page at a time, in list order; only once.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        after: int | None = 0
        while after is not None:
            page = self._answers.answer_page(self._run_id, after)
            self._db.rollback()
            after = page.last
            if after is not None:
                yield self._page(page.rows)

    def _page(self, rows: Sequence[IaaAnswerRow]) -> AnswerPage:
        chosen: dict[tuple[int, uuid.UUID], IaaAnswerRow] = {}
        for row in sorted(rows, key=lambda row: (row.position, row.submitted_at, row.record_id)):
            chosen.setdefault((row.position, row.user_id), row)
        items: defaultdict[uuid.UUID, list[IaaAnswerRow]] = defaultdict(list)
        for row in chosen.values():
            self._digest.update(f"|{row.record_id}:{row.version}".encode())
            items[row.item_id].append(row)
        return AnswerPage(tuple(items), self._valid(items))

    def _valid(
        self, items: Mapping[uuid.UUID, Sequence[IaaAnswerRow]]
    ) -> Iterator[tuple[uuid.UUID, Mapping[Annotator, Any]]]:
        for item, rows in items.items():
            answers: dict[Annotator, Any] = {}
            for row in rows:
                value = self._value(json.loads(row.answer))
                if value is not None:
                    answers[self._numbers.setdefault(row.user_id, len(self._numbers))] = value
            if answers:
                self.item_count += 1
                self.shared_items += len(answers) > 1
                yield item, answers

    def _value(self, answer: Mapping[str, Any]) -> Any:
        """Return the value of the output type, ``None`` when it was skipped or is not there."""
        for output in answer["outputs"]:
            if output["kind"] == self._output_key:
                return None if output["bypassed"] else output["value"]
        return None
