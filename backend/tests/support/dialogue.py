"""Annotators of tasks whose input is a dialogue (#1318).

``talk_desk`` imports a dataset, publishes a dry run in which every record is the caller's, and
returns what they read and write with. ``turns_of`` and ``dialogue_field`` say what is read. The
content is made up.
"""

from collections.abc import Mapping, Sequence
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.annotation_workspace import add_workspace
from tests.support.annotation_writes import Desk
from tests.support.trial_rounds import add_trial_round

__all__ = ["THREAD", "dialogue_field", "mark", "talk_desk", "turn"]

THREAD: Mapping[str, str | None] = {
    "column": "talk",
    "text": "text",
    "speaker": "who",
    "turn_id": "no",
    "reply_to": "to",
}
"""The thread in the column ``talk``, with every member there can be."""


async def talk_desk(
    client: httpx.AsyncClient,
    db: AsyncSession,
    records: Sequence[Mapping[str, Any]] | bytes,
    *outputs: str,
    thread: Mapping[str, str | None] | None = THREAD,
    roles: Mapping[str, str] | None = None,
    public: Sequence[str] | None = None,
    answer: Sequence[str] = (),
    email: str = "caller@example.com",
    **config: Any,
) -> Desk:
    """Return the annotator of every record, in the order of the file.

    Args:
        client: The test client.
        db: The test session; committed.
        records: The dataset, or its bytes.
        outputs: The output types, with their declared default settings.
        thread: The thread columns of the settings, or ``None`` to set none.
        roles: The roles of the columns; ``talk`` is the input when it is left out.
        public: The public columns; by default those of the first record without ``answer``.
        answer: The protected columns.
        email: The caller.
        config: Other keys of the settings.
    """
    if public is None:
        assert not isinstance(records, bytes)
        public = [name for name in records[0] if name not in answer]
    file = source_file(
        records if isinstance(records, bytes) else [dict(each) for each in records],
        public=public,
        answer=answer,
    )
    mine = await add_workspace(client, db, [file], email=email, outputs=outputs or ("free_text",))
    settings = {"field_role_map": dict(roles or {"talk": "input"}), "thread_field_map": thread}
    await set_config(db, mine.task.id, **settings, **config)
    run = await add_trial_round(db, mine.task.id, holders=[mine.member] * len(mine.task.items))
    return Desk(mine, run, db)


async def dialogue_field(desk: Desk, number: int = 0) -> dict[str, Any]:
    """Return the first field of an item, the dialogue unless the test says otherwise."""
    field: dict[str, Any] = (await desk.mine.question(desk.items[number]))["fields"][0]
    return field


def turn(
    text: str, speaker: str | None = None, number: str = "1", reply_to: str | None = None
) -> dict[str, Any]:
    """Return a turn as it is given."""
    return {"text": text, "speaker": speaker, "number": number, "replyTo": reply_to}


def mark(text: str, start: int, utterance: int | None = 1, **more: Any) -> dict[str, Any]:
    """Return a marked piece of a turn that begins at ``start``; ``None`` leaves the turn out."""
    place = {} if utterance is None else {"utterance": utterance}
    return {"text": text, "start": start, "end": start + len(text), **place, **more}
