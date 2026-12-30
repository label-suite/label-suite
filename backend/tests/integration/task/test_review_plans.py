"""No statement of a reviewer's workspace has to go through a whole table (design D9).

How long they take in a run of 200,000 items is measured by ``test_review_volume.py``. Here every
statement of the five operations is explained in a small database, which already shows whether an
index can serve it: SQLite chooses by the shape of the statement, and PostgreSQL is told to avoid
reading a table from end to end, so that it only does where it has no other way.
"""

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_writes import label
from tests.support.query_plans import asked_of, whole_tables
from tests.support.review_floor import add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import FILE, Reviewer, as_reviewer, decision

pytestmark = [pytest.mark.integration, pytest.mark.usefixtures("counted_by_hand")]


async def _use_everything(who: Reviewer, unit: object, item: object, annotator: object) -> None:
    await who.frame()
    await who.frame(item, annotator)
    await who.column()
    await who.unit(unit)
    version = (await who.frame())["guidelineId"]
    for group in ("annotator", "reviewer"):
        # There is no such file, which is only told after everything was read.
        told = await who.ask(FILE, group=group, guidelineId=version)
        assert told.status_code == 404


@pytest.mark.parametrize("arbiters", [0, 1], ids=["a reviewer", "an arbiter"])
async def test_every_statement_can_use_an_index(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, arbiters: int
) -> None:
    db, engine = account_db, app.state.engine
    assert isinstance(engine, AsyncEngine)
    floor = await add_floor(
        client, db, reviewers=2, arbiters=arbiters, slots=1, pending=[0, 1], kind="dry_run"
    )
    [slot] = floor.slots
    await floor.write(slot, label())
    who = await as_reviewer(client, floor, floor.reviewers[-1])
    await give_unit(db, slot, who.member)
    await review_unit(db, floor.prepared[0], floor.reviewers[0])
    item = await floor.item_of(slot)

    with asked_of(engine.sync_engine) as asked:
        await _use_everything(who, slot, item, floor.annotators[0].member)
        for revision, chosen in (("none", "accept"), (None, "bypass")):
            seen = revision or (await who.unit(slot))["draft"]["revision"]
            saved = await who.save(slot, decision(chosen=chosen), revision=seen)
            assert saved.status_code == 200, saved.text

    assert len(asked) > 40
    async with engine.connect() as conn:
        for each in dict(asked).items():
            assert await conn.run_sync(whole_tables, each) == set(), each[0]


@pytest.mark.parametrize(
    "statement",
    [
        "SELECT id FROM annotation_record WHERE version = 1",
        "SELECT records.id FROM annotation_record AS records WHERE records.version = 1",
        "SELECT run_id FROM annotation_record AS records WHERE records.status <> 'abandoned'",
        "SELECT (SELECT count(*) FROM annotation_record AS records) FROM task",
    ],
    ids=["by its name", "by another name", "through an index", "in a subquery"],
)
async def test_a_statement_that_reads_everything_is_found(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, statement: str
) -> None:
    """The check is worth something."""
    del client, account_db
    async with app.state.engine.connect() as conn:
        assert await conn.run_sync(whole_tables, (statement, ())) == {"annotation_record"}
