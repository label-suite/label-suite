"""Settling an output type nobody has written code for (spec review-submission; Hard Rule 5).

``probe_output`` is in no catalog of the platform; only its two data files are served with one more
entry. A reviewer corrects it, which is a dispute, thinks again, and accepts it in the end. The
card of the settled unit tells of it like of any other.
"""

from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import output
from tests.support.frozen_settings import default_fragments
from tests.support.invented_outputs import probe_outputs
from tests.support.review_floor import Floor, add_floor
from tests.support.review_sending import Sender, kept, sender
from tests.support.review_units import give_unit
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

PROBE, LIKE = "probe_output", "entity_recognition"
ANN = {"label": "target", "text": "Ann", "start": 0, "end": 3}
BOB = {"label": "aspect", "text": "Bob", "start": 8, "end": 11}


@pytest.fixture(autouse=True)
def _probe(app: FastAPI) -> Iterator[None]:
    """Serve the shipped catalogs with the made-up output type."""
    with probe_outputs(app, {PROBE: LIKE}):
        yield


async def _submitted(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Floor, Sender]:
    """Submit one answer of two slots, and hand it to the reviewer."""
    file = source_file([{"text": "Ann met Bob"}] * 2, public=["text"])
    floor = await add_floor(client, db, reviewers=1, slots=0, kind="dry_run", files=[file])
    settings = {PROBE: default_fragments(LIKE)[LIKE]}
    await set_config(db, floor.ready.id, outputs=[PROBE], output_configs=settings)
    who = floor.annotators[0]
    run = await add_trial_round(db, floor.ready.id, holders=[who.member] * 2)
    floor.slots = run.slots
    floor.holders |= dict.fromkeys(run.slots, who)
    sent = await floor.write(run.slots[0], output(PROBE, {"spans": [ANN]}))
    assert sent.status_code == 200, sent.text
    jia = await sender(client, floor, floor.reviewers[0])
    await give_unit(db, run.slots[0], jia.who.member)
    return floor, jia


async def test_a_made_up_output_type_is_settled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 虛構的輸出類型走得到定稿."""
    floor, jia = await _submitted(client, account_db)
    unit = floor.slots[0]
    corrected = {"decision": "modify", "reason": "One more", "value": {"spans": [ANN, BOB]}}
    wrong = {"decision": "modify", "value": {"spans": [ANN | {"label": "gone"}]}}

    unchanged = await jia.send(unit, {PROBE: {"decision": "modify"}})
    unknown = await jia.send(unit, {PROBE: wrong})
    disputed = await jia.sent(unit, {PROBE: corrected})
    again = await jia.sent(unit, {PROBE: corrected | {"reason": "Another reason"}})
    settled = await jia.sent(unit)

    for refused, where in ((unchanged, "outputs.0"), (unknown, "outputs.0.value.spans.0")):
        body = assert_status(refused, 400, "REVIEW_INVALID")
        assert [each["field"] for each in body["errors"]] == [where]
    assert [each["state"] for each in (disputed, again, settled)] == ["disputed"] * 2 + [
        "finalized"
    ]
    now = await kept(account_db)
    assert [each.dispute_count for each in now.revisions] == [1, 1, 0]
    card = (await jia.who.unit(unit))["finalCard"]
    [conflict] = card["conflicts"]
    assert conflict["outputType"] == PROBE
    assert [step["role"] for step in conflict["steps"]] == ["annotator", *["reviewer"] * 3]
    assert [step["decision"] for step in conflict["steps"][1:]] == ["modify", "modify", "accept"]
