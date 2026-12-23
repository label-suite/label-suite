"""The public values of single items, for the task module to show them (spec 05-03 §誰讀得到什麼).

Whoever calls this names the columns it wants. A protected column that is named has no value
here, because the protected half is never read, and nothing says that it was one.
"""

import json
import uuid
from collections.abc import Collection, Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import PublicItemRepository

__all__ = ["MAX_ITEMS", "NumberText", "public_values"]

MAX_ITEMS = 100
"""The most items of one call: the longest page of a list."""


class NumberText(str):
    """A JSON number in the spelling of the file: ``1.10`` stays ``1.10``.

    Decoding it would change it, and Python refuses to decode an integer of 5,000 digits.
    """

    __slots__ = ()


async def public_values(
    db: AsyncSession, item_ids: Collection[uuid.UUID], columns: Collection[str]
) -> Mapping[uuid.UUID, Mapping[str, object]]:
    """Return the named public columns of some items; it only reads.

    Args:
        db: The caller's session.
        item_ids: The items, at most ``MAX_ITEMS``.
        columns: The columns to keep; everything else stays in here.

    Returns:
        The decoded values by item, every number, nested ones too, as ``NumberText``. A column
        an item does not have is missing, and so is an item that does not exist.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    if len(item_ids) > MAX_ITEMS:
        raise ValueError(f"at most {MAX_ITEMS} items at a time")
    if not columns:
        raise ValueError("name at least one column")
    if not item_ids:
        return {}
    found: dict[uuid.UUID, Mapping[str, object]] = {}
    async for item_id, payload in PublicItemRepository(db).payloads(item_ids):
        record = json.loads(payload, parse_int=NumberText, parse_float=NumberText)
        found[item_id] = {name: record[name] for name in columns if name in record}
    return found
