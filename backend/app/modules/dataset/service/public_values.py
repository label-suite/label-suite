"""The public values of single items, for the task module to show them (spec 05-03 §誰讀得到什麼).

Whoever calls this names the columns it wants. A protected column that is named has no value
here, because the protected half is never read, and nothing says that it was one.
"""

import json
import re
import uuid
from collections.abc import AsyncIterator, Callable, Collection, Mapping

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.repository import PublicItemRepository

__all__ = ["MAX_ITEMS", "NumberText", "from_public_values", "iter_public_values", "public_values"]

type Spelled = Callable[[Mapping[str, object]], Collection[str]]
"""Says of an item, its numbers as ``float``, in which columns their spelling matters."""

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
    spelled: Spelled | None = None,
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
    _check(item_ids, columns)
    if not item_ids:
        return
    async for item_id, payload in PublicItemRepository(db).payloads(item_ids):
        yield item_id, _decoded(payload, columns, spelled)


async def from_public_values[Made](
    db: AsyncSession,
    item_ids: Collection[uuid.UUID],
    columns: Collection[str],
    make: Callable[[uuid.UUID, Mapping[str, object]], Made],
    *,
    spelled: Spelled | None = None,
) -> list[Made]:
    """Return what ``make`` makes of each item, decoded and made in another thread.

    For whoever goes through a whole dataset: the event loop goes on answering others. The
    records are read as text first and decoded one at a time, and only what is made is kept.

    Args:
        db: The caller's session; not used in the thread.
        item_ids: The items, at most ``MAX_ITEMS``; all their records stand in memory as text.
        columns: As in ``iter_public_values``.
        make: Takes an item and its values. It runs in the thread and must not touch the session.
        spelled: As in ``iter_public_values``.

    Raises:
        ValueError, TypeError: As ``iter_public_values`` raises them.
        Exception: Whatever ``make`` raises, unchanged.
    """
    _check(item_ids, columns)
    records = [record async for record in PublicItemRepository(db).payloads(item_ids)]

    def work() -> list[Made]:
        return [make(item_id, _decoded(text, columns, spelled)) for item_id, text in records]

    return await to_thread.run_sync(work)


def _check(item_ids: Collection[uuid.UUID], columns: Collection[str]) -> None:
    if len(item_ids) > MAX_ITEMS:
        raise ValueError(f"at most {MAX_ITEMS} items at a time")
    if not columns:
        raise ValueError("name at least one column")


def spelled_values(payload: str, columns: Collection[str]) -> dict[str, object]:
    """Return the named columns of one stored record, every number as ``NumberText``."""
    record = json.loads(payload, parse_int=NumberText, parse_float=NumberText)
    return {name: record[name] for name in columns if name in record}


def _decoded(
    payload: str, columns: Collection[str], spelled: Spelled | None
) -> Mapping[str, object]:
    """Return the named columns of one record; the rest of it is dropped."""
    if spelled is None:
        return spelled_values(payload, columns)
    members = _members(payload)
    values = {name: members[name][0] for name in columns if name in members}
    for name in values.keys() & set(spelled(values)):
        written = members[name][1]
        # Of a number itself the spelling is all there is. A record may have a hundred of them.
        values[name] = (
            NumberText(written)
            if isinstance(values[name], float)
            else json.loads(written, parse_int=NumberText, parse_float=NumberText)
        )
    return values


# ``float`` takes an integer of any length, which Python's ``int`` refuses.
_DECODER = json.JSONDecoder(parse_int=float)
_BLANKS = " \t\n\r"
_BLANK = re.compile(f"[{_BLANKS}]*")
_USUAL_COLON, _USUAL_COMMA = ": ", ", "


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

    decode = _DECODER.raw_decode
    place = after(0)
    if payload[place : place + 1] != "{":
        raise TypeError("a stored record is no object")
    place = after(place + 1)
    members: dict[str, tuple[object, str]] = {}
    while payload[place] != "}":
        name, place = decode(payload, place)
        # What is stored is mostly written the usual way, and a record has many members.
        start = place + 2 if payload.startswith(_USUAL_COLON, place) else after(after(place) + 1)
        if payload[start] in _BLANKS:
            start = after(start)
        value, end = decode(payload, start)
        members[name] = (value, payload[start:end])
        place = end + 2 if payload.startswith(_USUAL_COMMA, end) else after(end)
        if payload[place] == ",":
            place = after(place + 1)
        elif payload[place] in _BLANKS:
            place = after(place)
    return members


async def public_values(
    db: AsyncSession, item_ids: Collection[uuid.UUID], columns: Collection[str]
) -> Mapping[uuid.UUID, Mapping[str, object]]:
    """Return what ``iter_public_values`` yields, all of it at once, by item.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    return {item_id: values async for item_id, values in iter_public_values(db, item_ids, columns)}
