"""An output type nobody has heard of is saved, refused, submitted and read back (Hard Rule 5;
spec annotation-submission "收作答不看輸出類型的名稱").

There are two of them, and the second takes its entities from the first, so the linked bypass is
gone through as well. Only the two data files are served with more entries; no code is replaced.
"""

import copy
import json
from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task
from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import (
    CATALOG_FILE,
    OutputTypeCatalog,
    get_output_type_catalog,
)
from app.modules.task.service.annotation_workspace import get_output_settings_catalog
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import Desk, add_desk, output, stored
from tests.support.frozen_settings import default_fragments
from tests.support.review_units import unit_holder
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

LIKE = {"made_up_marks": "entity_recognition", "made_up_links": "relation_identification"}
MARKS, LINKS = LIKE
ANN = {"text": "Ann", "start": 0, "end": 3}
MET = {"text": "met", "start": 4, "end": 7}
BOB = {"text": "Bob", "start": 8, "end": 11}


@pytest.fixture
def invented(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with two more output types, like two that are there."""
    types = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    settings = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    for number, (key, like) in enumerate(LIKE.items()):
        for listed in (types, settings["outputTypes"]):
            [entry] = [copy.deepcopy(each) for each in listed if each["key"] == like]
            entry["key"] = key
            if "previewOrder" in entry:
                entry["previewOrder"] = 900 + number
            if entry.get("entitySource"):
                entry["entitySource"]["outputType"] = MARKS
            listed.append(entry)
    catalog = OutputTypeCatalog.from_entries(types)
    declarations = OutputSettingsCatalog.from_data(settings, catalog)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_type_catalog] = lambda: catalog
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_settings_catalog] = lambda: declarations
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_type_catalog, None)
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_settings_catalog, None)


async def _desk(client: httpx.AsyncClient, db: AsyncSession) -> Desk:
    """Return an annotator of a dry run whose task has only the two made-up output types."""
    desk = await add_desk(client, db, *LIKE.values())
    fragments = default_fragments(*LIKE.values())
    await close_current_cycle(db, desk.mine.task.id)
    await set_config(
        db,
        desk.mine.task.id,
        outputs=list(LIKE),
        output_configs={key: fragments[like] for key, like in LIKE.items()},
    )
    run = await add_trial_round(db, desk.mine.task.id, holders=[desk.mine.member])
    task = await db.get_one(Task, desk.mine.task.id, populate_existing=True)
    task.status = "dry_run_in_progress"
    await db.commit()
    return Desk(desk.mine, run, db)


@pytest.mark.usefixtures("invented")
async def test_a_made_up_output_type_goes_all_the_way(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 虛構的輸出類型走完全程 (and review-assignment 新增輸出類型不影響分派)."""
    desk = await _desk(client, account_db)
    marks = output(MARKS, {"spans": [{"label": "target", **ANN}, {"label": "aspect", **BOB}]})
    links = output(LINKS, {"triples": [{"subject": ANN, "relation": MET, "object": BOB}]})

    await desk.wrote("draft", marks, output(LINKS))
    before = await stored(account_db)
    refused = await desk.send("submission", marks, output(LINKS))
    wrong = await desk.send(
        "draft", output(MARKS, {"spans": [{"label": "gone", **ANN}]}), output(LINKS)
    )

    body = assert_status(refused, 400, "ANNOTATION_INVALID")
    assert [(each["field"], each["code"]) for each in body["errors"]] == [("outputs.1", "required")]
    body = assert_status(wrong, 400, "ANNOTATION_INVALID")
    assert [each["code"] for each in body["errors"]] == ["unknown_option"]
    assert await stored(account_db) == before
    await desk.wrote("submission", marks, links)
    answer = (await desk.mine.question(desk.items[0]))["answer"]
    assert (answer["status"], answer["outputs"]) == ("submitted", [marks, links])
    snapshot = (await desk.events())[-1].result_snapshot
    assert snapshot is not None
    assert [each["kind"] for each in snapshot["outputs"]] == [MARKS, LINKS]
    assert await unit_holder(account_db, desk.round.slots[0]) == desk.mine.task.reviewers[0]


@pytest.mark.usefixtures("invented")
async def test_a_made_up_output_type_follows_the_one_its_entities_come_from(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    desk = await _desk(client, account_db)
    bypassed = output(MARKS, bypassed=True, reason="No names here")

    await desk.wrote("submission", bypassed, output(LINKS))

    answer = (await desk.mine.question(desk.items[0]))["answer"]
    follows = output(LINKS, bypassed=True, reason="No names here")
    assert answer["outputs"] == [bypassed, follows]
