"""Units that were really brought into dispute, and arbiters who rule on them (#1350).

``court`` writes a run with one reviewer, whose units are submitted, and two signed-in arbiters who
are no party to any of them. ``marked_court`` does the same for output types that mark a text. The
dispute comes from a review sent through the real route, and so does every ruling. The content is
made up and holds no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.work_states import RunType
from tests.factories.datasets import source_file
from tests.support.annotation_list import ok_data, set_config, set_task
from tests.support.arbitration import arbitration_body, ruled
from tests.support.frozen_settings import default_fragments
from tests.support.invented_outputs import LIKE
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import ONE, Sender, desk, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import ARBITRATION, Reviewer, as_reviewer
from tests.support.trial_rounds import add_official_run, add_trial_round

__all__ = [
    "ENTITIES",
    "RELATIONS",
    "Court",
    "court",
    "marked_court",
    "really_rule",
    "span",
    "span_key",
]

ENTITIES, RELATIONS = "entity_recognition", "relation_identification"
TEXT = "Ann met Bob in Rome today"
"""What ``marked_court`` has in every item."""


def span(text: str, label: str = "target", *, placed: bool = True) -> dict[str, Any]:
    """Return an entity of ``TEXT`` at its place there, or without one."""
    found = {"label": label, "text": text}
    if not placed:
        return found
    start = TEXT.index(text)
    return found | {"start": start, "end": start + len(text)}


def span_key(entity: Mapping[str, Any]) -> str:
    """Return the ``itemKey`` of an entity in dispute, written out by hand."""
    place = [entity["start"], entity["end"]] if "start" in entity else [entity["text"]]
    return json.dumps(
        [[None, None, *place], entity["label"]], ensure_ascii=False, separators=(",", ":")
    )


async def really_rule(who: Reviewer, unit: uuid.UUID, choice: str = "reviewer") -> None:
    """Rule on every item of a unit alike, as the page would: from what it was read with."""
    told = await who.unit(unit)
    items = [
        ruled(each["outputType"], each["itemKey"], choice) for each in told["arbitration"]["items"]
    ]
    body = arbitration_body(items, told["reviewRevision"])
    ok_data(await who.ask(ARBITRATION, unit=unit, content=body))


@dataclass(frozen=True)
class Court:
    """A run with units in dispute.

    Attributes:
        floor: The run; ``floor.slots`` are its units.
        jia: Whose units they are.
        arbiter: An arbiter who is no party to any of them.
        other: Another one.
    """

    floor: Floor
    jia: Sender
    arbiter: Reviewer
    other: Reviewer

    async def rule(
        self,
        unit: uuid.UUID,
        *items: dict[str, Any],
        by: Reviewer | None = None,
        revision: str = "1",
        **more: Any,
    ) -> httpx.Response:
        """Send the rulings on a unit; without any the reviewer's label is taken."""
        body = arbitration_body(items or (ruled(),), revision, **more)
        return await (by or self.arbiter).ask(ARBITRATION, unit=unit, content=body)

    async def settle(self, unit: uuid.UUID, *items: dict[str, Any], **how: Any) -> dict[str, Any]:
        """Send rulings that have to be taken; return the ``data``."""
        return ok_data(await self.rule(unit, *items, **how))


async def court(
    client: httpx.AsyncClient, db: AsyncSession, *, outputs: Sequence[str] = (ONE,), **how: Any
) -> Court:
    """Return a run whose submitted units are all one reviewer's; nothing is in dispute yet.

    ``how`` is that of ``desk``.
    """
    floor, jia = await desk(client, db, outputs=outputs, **{"reviewers": 1, "arbiters": 2} | how)
    arbiters = [await as_reviewer(client, floor, member) for member in floor.reviewers[-2:]]
    return Court(floor, jia, *arbiters)


async def marked_court(
    client: httpx.AsyncClient,
    db: AsyncSession,
    answers: Sequence[Sequence[dict[str, Any]]],
    *,
    settings: Mapping[str, Mapping[str, Any]] | None = None,
    kind: RunType = "dry_run",
    records: Sequence[Mapping[str, Any]] | None = None,
    roles: Mapping[str, str] | None = None,
) -> Court:
    """Return a run with one submitted unit for each of ``answers``.

    Args:
        client: The test client of the app.
        db: The test session; committed.
        answers: The whole answer to each item, every output type; also one of ``LIKE``.
        settings: What differs from the declared settings, by output type.
        kind: The stage; the official run follows an ended round.
        records: What each item has, one more than there are answers; ``TEXT`` without any.
        roles: The role of each column of ``records``.
    """
    kinds = [each["outputType"] for each in answers[0]]
    # One record alone is no dataset.
    items = records or [{"text": TEXT}] * (len(answers) + 1)
    file = source_file([dict(each) for each in items], public=list(items[0]))
    floor = await add_floor(
        client, db, reviewers=1, arbiters=2, slots=0, kind="dry_run", files=[file]
    )
    declared = default_fragments(*(LIKE.get(key, key) for key in kinds))
    fragments = {
        key: declared[LIKE.get(key, key)] | dict((settings or {}).get(key, {})) for key in kinds
    }
    more = {} if roles is None else {"field_role_map": dict(roles), "field_order": list(roles)}
    await set_config(db, floor.ready.id, outputs=kinds, output_configs=fragments, **more)
    who, task_id = floor.annotators[0], floor.ready.id
    holders = [who.member] * len(answers)
    if kind == "dry_run":
        run = await add_trial_round(db, task_id, holders=holders)
    else:
        trial = await add_trial_round(db, task_id, ended=True, iaa_status="done")
        run = await add_official_run(db, task_id, holders=holders, round_id=trial.round_id)
        await set_task(db, task_id, status="official_run_in_progress")
        floor.kind = kind
    floor.slots, floor.holders = run.slots, dict.fromkeys(run.slots, who)
    floor.work = type(floor.work)(floor.ready.id, run.cycle_id, run.run_id)
    jia = await sender(client, floor, floor.reviewers[0])
    for slot, answer in zip(run.slots, answers, strict=True):
        sent = await floor.write(slot, *answer)
        assert sent.status_code == 200, sent.text
        await give_unit(db, slot, jia.who.member)
    arbiters = [await as_reviewer(client, floor, member) for member in floor.reviewers[-2:]]
    return Court(floor, jia, *arbiters)
