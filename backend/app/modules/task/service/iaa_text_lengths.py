"""How long the texts are that annotators mark (iaa-computing D5).

It goes the way the check of a submission goes, so that a place that was accepted is inside the
text here too: all columns an annotator sees become text together, because whether JSON is indented
depends on all of them, and only then the texts are taken that places are in: those of the
inputs in the order of the segments, or every turn of a dialogue.
"""

import uuid
from collections.abc import Collection, Mapping

from sqlalchemy.orm import Session

import app.modules.dataset.service as dataset_service
from app.modules.task.answer_check import answered_item
from app.modules.task.item_fields import content_columns, item_fields
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["IaaTextLengths"]


class IaaTextLengths:
    """Measures the input texts of items in Unicode code points.

    Args:
        db: The worker's session. It is rolled back after a read, so it must hold no change.
        config: The settings frozen for the round.
    """

    def __init__(self, db: Session, config: StoredSettings) -> None:
        self._db = db
        self._columns = content_columns(config)
        self._is_pair = bool(config.item_names)

    def of(self, item_ids: Collection[uuid.UUID]) -> Mapping[uuid.UUID, tuple[int, ...]]:
        """Return the lengths of the texts of each item, segment 0 or the first turn first.

        An item in which nothing can be marked has none: a dialogue without words, or one the
        settings do not say how to read.

        Args:
            item_ids: At most 100 items.

        Raises:
            ValueError: Too many items, or settings without a column an annotator sees.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        names = [column.name for column in self._columns]
        found = dict(dataset_service.iter_public_lengths(self._db, item_ids, names, self._measure))
        self._db.rollback()
        return found

    def _measure(self, values: Mapping[str, object]) -> tuple[int, ...]:
        item = answered_item(item_fields(self._columns, values), is_pair=self._is_pair)
        return () if item.places == "none" else tuple(map(len, item.texts))
