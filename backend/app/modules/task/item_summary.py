"""How an item is named in a list of a stage (spec 04-01 §標記員視圖的清單 第 1、31 條, Q45).

Pure functions; ``service/item_texts.py`` reads what they need. They look at the shape of a
value and never at a task or an output type (Hard Rule 5).
"""

import re
import uuid
from collections.abc import Mapping
from dataclasses import dataclass

__all__ = ["ID_COLUMN", "SAMPLE_LABEL_MAX_LENGTH", "RunItem", "sample_label"]

ID_COLUMN = "id"
"""The public column whose value names an item when every record of the dataset has one."""

SAMPLE_LABEL_MAX_LENGTH = 200
"""The most code points of a label before it is cut."""

_HALF_CHARACTER = re.compile("[\ud800-\udfff]")


@dataclass(frozen=True, slots=True)
class RunItem:
    """An item of a run.

    Attributes:
        item_id: The dataset item.
        position: Its place in the run's list, from 1.
    """

    item_id: uuid.UUID
    position: int


def sample_label(item: RunItem, values: Mapping[str, object] | None) -> str:
    """Return the text an item is shown by.

    Args:
        item: The item.
        values: Its public values with the ``id``, when the dataset's records are named by it;
            ``None`` when every item of the list is named by its position.

    Returns:
        The position, or the ``id`` as the file has it: at most ``SAMPLE_LABEL_MAX_LENGTH`` code
        points, then "…". Half a surrogate pair, which no response can carry, is replaced.

    Raises:
        LookupError: The item has no usable ``id`` although all of them should. The position is
            never used instead: one list has one kind of label.
    """
    if values is None:
        return str(item.position)
    value = values.get(ID_COLUMN)
    if isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, str) and value:
        text = value
    else:
        raise LookupError("an item has no usable label although every one should")
    cut = text[:SAMPLE_LABEL_MAX_LENGTH] + "…" if len(text) > SAMPLE_LABEL_MAX_LENGTH else text
    return _HALF_CHARACTER.sub("\ufffd", cut)
