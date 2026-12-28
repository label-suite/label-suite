"""Reviewing output types nobody has written code for (design D10; Hard Rule 5).

Covers "虛構的輸出類型照樣比" of the spec answer-diff, through the real routes and the comparison.

The two of ``invented_outputs`` go all the way: into the frame, into a unit with their marks, into
a draft and back, and through the comparison. The one that connects entities still gets some to
choose from in a task without the other.
"""

from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_diff import compare
from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.output_types import get_output_type_catalog
from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import output
from tests.support.frozen_settings import default_fragments
from tests.support.invented_outputs import LIKE, LINKS, MARKS, invented_outputs
from tests.support.review_floor import add_floor
from tests.support.review_workspace import Reviewer, as_reviewer, decision
from tests.support.trial_rounds import add_trial_round

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("invented")]

ANN = {"text": "Ann", "start": 0, "end": 3}
MET = {"text": "met", "start": 4, "end": 7}
BOB = {"text": "Bob", "start": 8, "end": 11}
LINK = {"subject": ANN, "relation": MET, "object": BOB}


@pytest.fixture
def invented(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with the two made-up output types."""
    with invented_outputs(app):
        yield


async def _submitted(
    client: httpx.AsyncClient, db: AsyncSession, *answers: dict[str, Any], **config: Any
) -> tuple[Reviewer, str]:
    """Submit these answers in a task with their output types; return its reviewer and the unit."""
    record = {"text": "Ann met Bob in Rome", "names": ["Rome"]}
    file = source_file([record] * 2, public=list(record))
    floor = await add_floor(client, db, reviewers=1, slots=0, kind="dry_run", files=[file])
    chosen = [each["outputType"] for each in answers]
    fragments = default_fragments(*(LIKE[key] for key in chosen))
    await set_config(
        db,
        floor.ready.id,
        outputs=chosen,
        output_configs={key: fragments[LIKE[key]] for key in chosen},
        **config,
    )
    who = floor.annotators[0]
    [slot] = (await add_trial_round(db, floor.ready.id, holders=[who.member])).slots
    floor.holders[slot] = who
    sent = await floor.write(slot, *answers)
    assert sent.status_code == 200, sent.text
    return await as_reviewer(client, floor, floor.reviewers[0]), str(slot)


async def test_they_are_reviewed_like_any_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    marks = output(MARKS, {"spans": [{"label": "target", **ANN}, {"label": "aspect", **BOB}]})
    links = output(LINKS, {"triples": [LINK]})
    jia, unit = await _submitted(client, account_db, marks, links)

    frame, told = await jia.frame(), await jia.unit(unit)

    assert [each["key"] for each in frame["outputTypes"]] == [MARKS, LINKS]
    assert frame["current"]["unitId"] == unit
    outputs = told["answer"]["outputs"]
    seen = {each["outputType"]: each.pop("answerMark") for each in outputs}
    assert outputs == [marks, links]
    assert all(seen.values())
    assert told["entities"] == []
    decided = [
        decision(MARKS, "modify", reason="Too short", edited=True, mark=seen[MARKS]),
        decision(LINKS, "bypass", reason="Not clear", mark=seen[LINKS]),
    ]
    saved = await jia.save(unit, *decided, revision=told["draft"]["revision"])
    assert saved.status_code == 200, saved.text
    draft = (await jia.unit(unit))["draft"]
    assert [each["outputType"] for each in draft["decisions"]] == [MARKS, LINKS]
    assert draft["outdatedCount"] == 0


async def test_the_one_that_connects_finds_its_entities_without_the_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The settings declare a column for the output type its entities come from, by that name."""
    links = output(LINKS, {"triples": [LINK]})

    jia, unit = await _submitted(
        client,
        account_db,
        links,
        field_role_map={"text": "input", "names": "evidence"},
        prefill_fields={MARKS: "names"},
    )

    assert (await jia.unit(unit))["entities"] == [
        ANN,
        BOB,
        {"text": "Rome", "start": 15, "end": 19},
    ]


def test_they_are_compared_by_the_shape_they_are_registered_with(app: FastAPI) -> None:
    catalog = app.dependency_overrides[get_output_type_catalog]()
    form: AnswerFormat = catalog.answer_format(LINKS)
    one = {"value": {"triples": [LINK]}, "bypassed": False, "bypass_reason": ""}
    other = one | {"value": {"triples": [LINK | {"type": "knows"}]}}

    assert compare(one, one, form).same
    assert len(compare(one, other, form).items) == 2
