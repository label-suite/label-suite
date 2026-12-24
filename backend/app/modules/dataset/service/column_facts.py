"""What decides whether a column can prefill answers, and one value in the shape to do it with.

The task module asks both (spec 04-02 §預填, change annotation-answering). The facts cover
public columns only and are the same for whoever asks. Why a column cannot be used is for the
platform alone: nothing here logs, and no error names a column or holds a value (Hard Rule 6).
"""

import uuid
from collections.abc import Callable, Mapping

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.column_facts import ColumnFacts, merge_facts, read_facts
from app.modules.dataset.prefill_values import ClassifiedValue, classify_value
from app.modules.dataset.repository.column_facts import ColumnFactsRepository
from app.modules.dataset.service.public_values import NumberText

__all__ = ["read_prefill", "version_column_facts"]


async def version_column_facts(
    db: AsyncSession, version_id: uuid.UUID
) -> Mapping[str, ColumnFacts]:
    """Return the facts of every public column over all files of a sealed version.

    A file without records says nothing. Any other file that was never counted, because it was
    imported before the facts were, may lack values nobody knows of, so then there are no facts
    at all and nothing is prefilled; that is no error.

    Args:
        db: The caller's session; one statement, only read.
        version_id: A version some cycle has frozen, which is always a sealed one.

    Raises:
        LookupError: There is no such sealed version; a programming error.
        RuntimeError: The stored facts cannot be read.
    """
    files = await ColumnFactsRepository(db).sealed_files(version_id)
    if not files:
        raise LookupError("there is no such sealed dataset version")
    filled = [file.facts for file in files if file.item_count]
    if any(facts is None for facts in filled):
        return {}
    return merge_facts([read_facts(facts) for facts in filled])


def _plain(value: object, *, in_list: bool = False) -> object:
    """Return the value with every number as the import saw it, a ``float`` and no spelling.

    Only the number of a turn keeps its spelling, because it is compared as a text. A piece of
    text is always in a list; a member of that name anywhere else is a number like any other.
    """
    if isinstance(value, NumberText):
        return float(value)
    if isinstance(value, list):
        return [_plain(item, in_list=True) for item in value]
    if isinstance(value, dict):
        return {
            name: str(member)
            if in_list and name == "utterance" and isinstance(member, NumberText)
            else _plain(member, in_list=in_list)
            for name, member in value.items()
        }
    return value


def read_prefill(
    value: object, text: Callable[[str], str] = str, *, unplaced: bool = False
) -> ClassifiedValue | None:
    """Return one value of ``public_values`` in its shape, with nothing else in it.

    Args:
        value: The value; ``None`` when the item has none.
        text: What makes a text fit for a response.
        unplaced: Whether the facts of its column say that entities may lack a place.

    Returns:
        ``None`` when there is no value or no output type could take it.
    """
    return classify_value(_plain(value), text, unplaced=unplaced)
