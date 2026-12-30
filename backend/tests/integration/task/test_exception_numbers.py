"""How many items are left to the project leader once some are resolved (final-exceptions
system-design §數字; spec review-arbitration "爭議與例外的數字只有一個來源").

Member management, the overview, the end of a round and completing the task read one count. The
numbers before anything is resolved are in ``test_arbitration_numbers.py``, whose reviews and
rulings are sent for real here too.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository.rulings import RulingCounts
from app.modules.task.run_progress import ReviewCounts
from tests.integration.task.test_arbitration_numbers import DISPUTE, _completed, _open, _pools
from tests.support.annotation_list import exclude_slot
from tests.support.arbitration import ruled
from tests.support.closing import run_state
from tests.support.exceptions import MARKED, answered, leader_of, leave_open
from tests.support.review_sending import ONE, TEXT, THREE, TWO, running_of
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court, span
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"


async def _left(where: Court, unit: uuid.UUID, *choices: str) -> None:
    """Bring as many output types of a unit into dispute and rule on them like this."""
    kinds = THREE[: len(choices)]
    await where.jia.sent(unit, dict.fromkeys(kinds, DISPUTE))
    await where.settle(
        unit, *(ruled(kind, choice=choice) for kind, choice in zip(kinds, choices, strict=True))
    )


async def test_the_pools_say_what_is_left(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S188] 爭議池與例外池兩列唯讀: none, three, one resolved and all of them; and what
    waits for an arbiter stays what it is."""
    db = account_db
    where = await court(client, db, outputs=THREE, slots=2)
    first, second = where.floor.slots
    seen = [await _pools(where.floor)]
    await _left(where, first, NEITHER, NEITHER, NEITHER)
    await where.jia.sent(second, dict.fromkeys((ONE, TWO), DISPUTE))
    seen.append(await _pools(where.floor))
    for number in (2, 1, 3):
        await leader_of(where.floor).decide(first, number, "exclude" if number == 1 else B)
        seen.append(await _pools(where.floor))

    assert seen == [(0, 0), (2, 3), (2, 2), (2, 1), (2, 0)]


async def test_resolving_takes_one_off_and_no_more(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 收尾一次少一項: one of three, then an answer of his own that resolves two at once
    and takes the place of one an arbiter had decided."""
    db = account_db
    changed = [span("Bob"), span("Rome"), span("today")]
    answer = answered(ENTITIES, {"spans": [span("Ann"), *changed]})
    where = await marked_court(client, db, [[answer]] * 2, kind="official_run")
    one, two = where.floor.slots
    for unit, gone, left in ((one, changed[2:], (0,)), (two, changed, (0, 2))):
        kept = [each for each in answer["value"]["spans"] if each not in gone]
        review = answered(ENTITIES, {"spans": kept}) | {"decision": "modify", "reason": "fewer"}
        await where.jia.sent(unit, {ENTITIES: review})
        await leave_open(where, unit, *left)
    leader = leader_of(where.floor)
    seen = [await _pools(where.floor)]

    await leader.decide(one, 1)
    seen.append(await _pools(where.floor))
    # The ruling that is replaced has a resolution too, and was never counted.
    await leader.decide(two, 3, "custom", own={"spans": [span("Ann")]})
    seen.append(await _pools(where.floor))

    assert seen == [(0, 3), (0, 2), (0, 0)]


async def test_an_item_that_was_resolved_twice_counts_as_one(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Resolved on its own and then with an answer of his own; the relation is still left."""
    db = account_db
    where = await marked_court(client, db, [MARKED], kind="official_run")
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [span("Rome")]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review, RELATIONS: DISPUTE})
    await leave_open(where, unit, 0, 1, 2, 3)
    leader = leader_of(where.floor)

    await leader.decide(unit, 1)
    await leader.decide(unit, 2, "custom", own={"spans": [span("Ann")]})

    assert await _pools(where.floor) == (0, 1)


async def test_the_rounds_conditions_tell_units_and_items_apart(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S199] 待審核與待仲裁分開列: a unit of three exceptions is one in dispute until the
    last is resolved, and the round waits as long."""
    db = audit_db
    where = await court(audit_client, db, outputs=THREE)
    [unit] = where.floor.slots
    await _left(where, unit, NEITHER, NEITHER, NEITHER)
    seen = [await _open(where, db)]
    leader = leader_of(where.floor)
    for number in (1, 2):
        await leader.decide(unit, number)
        seen.append(await _open(where, db))

    assert seen == [ReviewCounts(0, disputed=1, exceptions=left) for left in (3, 2, 1)]
    running = await running_of(db, where.floor)
    assert (await run_state(db, running)).status == "dry_run_in_progress"
    await leader.decide(unit, 3)
    assert (await run_state(db, running)).status == "waiting_iaa_confirmation"


async def test_completing_the_task_names_what_is_left(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S205] 結案被擋要逐項列原因: disputes and exceptions, then without any exception the
    disputes alone, whose units are not added to the items."""
    db = audit_db
    where = await court(audit_client, db, outputs=(ONE, TWO), kind="official_run", slots=2)
    first, second = where.floor.slots
    await _left(where, first, NEITHER, NEITHER)
    await where.jia.sent(second, {ONE: DISPUTE})

    both = assert_status(await _completed(where), 400, "TASK_CLOSURE_INVALID")
    for number in (1, 2):
        await leader_of(where.floor).decide(first, number, "exclude")
    one = assert_status(await _completed(where), 400, "TASK_CLOSURE_INVALID")

    assert [each["code"] for each in both["errors"]] == ["disputes_open", "exceptions_open"]
    assert [each["code"] for each in one["errors"]] == ["disputes_open"]
    assert await _open(where, db) == ReviewCounts(0, disputed=1, exceptions=0)


async def test_a_task_is_completed_once_everything_is_resolved(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S202] 結案五條都滿足才完成: refused while one item is left, which is named with its
    number; completed after it was left out, although it has no answer."""
    where = await court(audit_client, audit_db, kind="official_run")
    [unit] = where.floor.slots
    await _left(where, unit, NEITHER)
    refused = assert_status(await _completed(where), 400, "TASK_CLOSURE_INVALID")

    await leader_of(where.floor).decide(unit, 1, "exclude")
    done = await _completed(where)

    assert "exceptions_open" in [each["code"] for each in refused["errors"]]
    assert done.status_code == 201, done.text
    running = await running_of(audit_db, where.floor)
    assert (await run_state(audit_db, running)).status == "completed"


async def test_the_numbers_are_never_added_up(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S253] 不把三種單位相加: annotations, units in dispute and items are three numbers. The
    progress page itself comes with #1258."""
    db = account_db
    where = await court(client, db, outputs=THREE, slots=3)
    first, second, _ = where.floor.slots
    await _left(where, first, NEITHER, NEITHER, NEITHER)
    await where.jia.sent(second, dict.fromkeys((ONE, TEXT), DISPUTE))
    await leader_of(where.floor).decide(first, 2)

    left = await _open(where, db)

    assert (left.pending_review, left.disputed, left.exceptions) == (1, 2, 2)
    assert await _pools(where.floor) == (2, 2)


async def test_an_excluded_slot_and_another_run_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Open or resolved, what was excluded is not there; and a run only counts its own."""
    db = account_db
    where = await court(client, db, outputs=(ONE, TWO), slots=3)
    for unit in where.floor.slots:
        await _left(where, unit, NEITHER, NEITHER)
    first, second, third = where.floor.slots
    for unit in (first, second):
        await leader_of(where.floor).decide(unit, 1)
    before = await _pools(where.floor)

    await exclude_slot(db, first)
    await exclude_slot(db, third)

    assert (before, await _pools(where.floor)) == ((0, 4), (0, 1))
    counts, run = RulingCounts(db), where.floor.work.run_id
    asked = ([], [uuid.uuid4()], [run], [uuid.uuid4(), run])
    assert [await counts.open_exceptions(runs) for runs in asked] == [0, 0, 1, 1]
