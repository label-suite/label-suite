"""The public values of single items, for the task module to show them (spec 05-03 §誰讀得到什麼).

Whoever calls this names the columns it wants. A protected column that is named has no value
here, because the protected half is never read, and nothing says that it was one.
"""

import json
import re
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
    spelled: Callable[[Mapping[str, object]], Collection[str]] | None = None,
) -> AsyncIterator[tuple[uuid.UUID, Mapping[str, object]]]:
    """Yield the named public columns of some items, decoding one at a time; it only reads.

    A record of 1 MB takes many times that once it is decoded, so whoever needs only a little of
    each item uses this and keeps no item.

    Args:
        db: The caller's session.
        item_ids: The items, at most ``MAX_ITEMS``.
        columns: The columns to keep; everything else stays in here.
        spelled: Says of an item, its numbers as ``float``, in which columns their spelling
            matters. Keeping it takes ten times as long, so the others are yielded as they are.

    Yields:
        Each item that exists, in no order, with its decoded values: every number, nested ones
        too, as ``NumberText``, or as ``float`` in a column ``spelled`` did not name. A column the
        item does not have is missing.

    Raises:
        ValueError: Too many items or no column; a programming error.
        TypeError: A stored record is no object.
    """
    if len(item_ids) > MAX_ITEMS:
        raise ValueError(f"at most {MAX_ITEMS} items at a time")
    if not columns:
        raise ValueError("name at least one column")
    if not item_ids:
        return
    async for item_id, payload in PublicItemRepository(db).payloads(item_ids):
        if spelled is None:
            record = json.loads(payload, parse_int=NumberText, parse_float=NumberText)
            yield item_id, {name: record[name] for name in columns if name in record}
            continue
        members = _members(payload)
        values = {name: members[name][0] for name in columns if name in members}
        for name in values.keys() & set(spelled(values)):
            values[name] = json.loads(
                members[name][1], parse_int=NumberText, parse_float=NumberText
            )
        yield item_id, values


# ``float`` takes an integer of any length, which Python's ``int`` refuses.
_DECODER = json.JSONDecoder(parse_int=float)
_BLANK = re.compile(r"[ \t\n\r]*")


def _members(payload: str) -> dict[str, tuple[object, str]]:
    """Return each member of a stored record, its numbers as ``float``, and how it is written.

    The decoder of the standard library reads every name and value and says where it ends; only
    what stands between them is stepped over here, which the database has checked already.

    Raises:
        TypeError: The record is no object; the message holds nothing of it.
    """

    def after(place: int) -> int:
        blank = _BLANK.match(payload, place)
        return place if blank is None else blank.end()

    place = after(0)
    if payload[place : place + 1] != "{":
        raise TypeError("a stored record is no object")
    place = after(place + 1)
    members: dict[str, tuple[object, str]] = {}
    while payload[place] != "}":
        name, place = _DECODER.raw_decode(payload, place)
        start = after(after(place) + 1)
        value, end = _DECODER.raw_decode(payload, start)
        members[name] = (value, payload[start:end])
        place = after(end)
        if payload[place] == ",":
            place = after(place + 1)
    return members


async def public_values(
    db: AsyncSession, item_ids: Collection[uuid.UUID], columns: Collection[str]
) -> Mapping[uuid.UUID, Mapping[str, object]]:
    """Return what ``iter_public_values`` yields, all of it at once, by item.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    return {item_id: values async for item_id, values in iter_public_values(db, item_ids, columns)}
