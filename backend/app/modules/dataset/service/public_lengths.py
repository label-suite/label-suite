"""How long public values are, for a worker that must not have them (iaa-computing design §元件).

The agreement on marked texts is weighted by characters, so the worker needs the length of each
text and nothing else of it. How a value becomes a text is the task module's to say: it hands in
the function that measures, and only numbers leave this module.
"""

import uuid
from collections.abc import Callable, Collection, Iterator, Mapping

from sqlalchemy.orm import Session

from app.modules.dataset.repository import SyncPublicItemRepository
from app.modules.dataset.service.public_values import MAX_ITEMS, spelled_values

__all__ = ["iter_public_lengths"]


def iter_public_lengths(
    db: Session,
    item_ids: Collection[uuid.UUID],
    columns: Collection[str],
    measure: Callable[[Mapping[str, object]], tuple[int, ...]],
) -> Iterator[tuple[uuid.UUID, tuple[int, ...]]]:
    """Yield what ``measure`` returns for each item, decoding one record at a time; it only reads.

    Args:
        db: The worker's session.
        item_ids: The items, at most ``MAX_ITEMS``.
        columns: The public columns ``measure`` gets. A protected one has no value: its half of
            the record is never read, and nothing says that it was protected.
        measure: Takes the values as ``public_values`` returns them and keeps none of them.

    Yields:
        Each item that exists, in no order.

    Raises:
        ValueError: Too many items or no column; a programming error.
    """
    if len(item_ids) > MAX_ITEMS:
        raise ValueError(f"at most {MAX_ITEMS} items at a time")
    if not columns:
        raise ValueError("name at least one column")
    if not item_ids:
        return
    for item_id, payload in SyncPublicItemRepository(db).stored_payloads(item_ids):
        yield item_id, measure(spelled_values(payload, columns))
