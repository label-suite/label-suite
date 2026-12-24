"""The public values of single items, for the task module to show them (spec 05-03 §誰讀得到什麼).

Whoever calls this names the columns it wants. A protected column that is named has no value
here, because the protected half is never read, and nothing says that it was one.
"""

import json
import uuid
from collections.abc import AsyncIterator, Callable, Collection, Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import PublicItemRepository

__all__ = ["MAX_ITEMS", "NumberText", "iter_public_values", "public_values"]

MAX_ITEMS = 100
"""The most items of one call: the longest page of a list."""


class NumberText(str):
    """A JSON number in the spelling of the file: ``1.10`` stays ``1.10``.

    Decoding it would change it, and Python refuses to decode an integer of 5,000 digits.
    """

    __slots__ = ()


async def iter_public_values(
    db: AsyncSession,
    item_ids: Collection[uuid.UUID],
    columns: Collection[str],
    *,
    needs_spelling: Callable[[Mapping[str, object]], bool] | None = None,
) -> AsyncIterator[tuple[uuid.UUID, Mapping[str, object]]]:
    """Yield the named public columns of some items, decoding one at a time; it only reads.

    A record of 1 MB takes many times that once it is decoded, so whoever needs only a little of
    each item uses this and keeps no item.

    Args:
        db: The caller's session.
        item_ids: The items, at most ``MAX_ITEMS``.
        columns: The columns to keep; everything else stays in here.
        needs_spelling: Says of an item, its numbers as ``float``, whether their spelling
            matters. Keeping it takes ten times as long, so the others are yielded as they are.

    Yields:
        Each item that exists, in no order, with its decoded values: every number, nested ones
        too, as ``NumberText``, or as ``float`` where ``needs_spelling`` said no. A column the
        item does not have is missing.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    if len(item_ids) > MAX_ITEMS:
        raise ValueError(f"at most {MAX_ITEMS} items at a time")
    if not columns:
        raise ValueError("name at least one column")
    if not item_ids:
        return
    async for item_id, payload in PublicItemRepository(db).payloads(item_ids):
        if needs_spelling is not None:
            # ``float`` takes an integer of any length, which Python's ``int`` refuses.
            record = json.loads(payload, parse_int=float)
            values = {name: record[name] for name in columns if name in record}
            if not needs_spelling(values):
                yield item_id, values
                continue
        yield item_id, spelled_values(payload, columns)


def spelled_values(payload: str, columns: Collection[str]) -> dict[str, object]:
    """Return the named columns of one stored record, every number as ``NumberText``."""
    record = json.loads(payload, parse_int=NumberText, parse_float=NumberText)
    return {name: record[name] for name in columns if name in record}


async def public_values(
    db: AsyncSession, item_ids: Collection[uuid.UUID], columns: Collection[str]
) -> Mapping[uuid.UUID, Mapping[str, object]]:
    """Return what ``iter_public_values`` yields, all of it at once, by item.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    return {item_id: values async for item_id, values in iter_public_values(db, item_ids, columns)}
