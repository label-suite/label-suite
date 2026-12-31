"""What the leak scan lets through of the exception pool, and what is refused next to it (#1517).

Whatever names ``annotation_exception_resolution`` is refused, unless it is one of the statements
``leak_exceptions`` writes out, sent by an operation that needs it. The statements here are the
program's own, for both databases.
"""

import re
import uuid
from collections.abc import Awaitable, Callable
from typing import Any, cast

import pytest
from sqlalchemy import Dialect, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.repository.exceptions import ExceptionRepository
from app.modules.task.repository.resolutions import ResolutionRepository
from app.modules.task.repository.review_revisions import ReviewRevisionRepository
from app.modules.task.repository.rulings import RulingRepository
from tests.support.leak_calls import operations
from tests.support.leak_scan import forbidden_statement
from tests.support.leak_scene import DOCUMENT
from tests.unit.test_leak_scan_rules import DIALECTS, _said

RESOLUTION = AnnotationExceptionResolution
EVERY = sorted(each.id for each in operations(DOCUMENT))
FRAME, ITEMS, ITEM, RESOLVE = (
    *("getExceptionWorkspace", "listExceptionItems", "getExceptionItem"),
    "updateExceptionResolution",
)
POOL = "listFinalExceptions"
LEADER = {FRAME, ITEMS, ITEM, RESOLVE, POOL}
ID = uuid.UUID(int=1517)


class _Stop(Exception):
    """The statement was kept; nothing is read."""


class _Session:
    """Keeps the statement a repository sends."""

    def __init__(self) -> None:
        self.asked: list[Any] = []

    async def _keep(self, statement: Any) -> Any:
        self.asked.append(statement)
        raise _Stop

    execute = scalar = scalars = _keep


type Ask = Callable[[AsyncSession], Awaitable[object]]


async def _sent(ask: Ask) -> Any:
    session = _Session()
    with pytest.raises(_Stop):
        await ask(cast(AsyncSession, session))
    [statement] = session.asked
    return statement


READS: dict[str, tuple[Ask, set[str]]] = {
    "a page": (lambda db: ExceptionRepository(db).page(ID, 20, 0), LEADER),
    "the next one": (lambda db: ExceptionRepository(db).next_open(ID, ID, ID), LEADER),
    "the first one": (lambda db: ExceptionRepository(db).next_open(ID, ID), LEADER),
    "the one": (lambda db: ExceptionRepository(db).position_of(ID, ID), LEADER),
    "one": (lambda db: ExceptionRepository(db).locate(ID, ID), LEADER),
    "who had a part": (lambda db: ExceptionRepository(db).people(ID), LEADER),
    "who had a part in a page": (
        lambda db: ExceptionRepository(db).people_of([ID, uuid.uuid4()]),
        LEADER,
    ),
    "why they were left": (lambda db: RulingRepository(db).notes([ID, uuid.uuid4()]), {POOL}),
    "what was decided": (
        lambda db: ResolutionRepository(db).of_unit(ID),
        {ITEM, RESOLVE, "getReviewWorkspaceUnit"},
    ),
    "whether he sent it": (lambda db: ResolutionRepository(db).was_sent(ID, ID, "a"), {RESOLVE}),
    "the reviews of a page": (
        lambda db: ReviewRevisionRepository(db).latest_of([ID, uuid.uuid4()]),
        {ITEMS},
    ),
}


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
@pytest.mark.parametrize("name", READS)
async def test_each_read_is_let_through_where_it_is_needed(name: str, dialect: Dialect) -> None:
    """Whole and by operation: with a column more, half its condition or a second one it is not."""
    ask, allowed = READS[name]
    read = _said(await _sent(ask), dialect)

    assert {each for each in EVERY if not forbidden_statement(read, each)} == allowed
    for operation in allowed:
        for changed in (
            read.replace("SELECT ", "SELECT annotation_arbitration_vote.reason, ", 1),
            f"{read} UNION {read}",
            re.sub(r" WHERE (?!.* WHERE ).*$", "", read),
        ):
            assert forbidden_statement(changed, operation)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
def test_nobody_reads_a_reason_or_a_digest(dialect: Dialect) -> None:
    """Also not of one unit, and not who resolved it: the history tells that to whoever may know."""
    for column in (RESOLUTION.reason, RESOLUTION.request_digest, RESOLUTION.resolved_at):
        read = _said(select(column).where(RESOLUTION.assignment_id == ID), dialect)
        assert all(forbidden_statement(read, each) for each in EVERY)


@pytest.mark.parametrize("dialect", DIALECTS, ids=lambda each: each.name)
def test_only_resolving_adds_one_and_gets_nothing_back(dialect: Dialect) -> None:
    written = _said(insert(RESOLUTION), dialect)

    assert [each for each in EVERY if not forbidden_statement(written, each)] == [RESOLVE]
    assert forbidden_statement(f"{written} RETURNING custom_answer", RESOLVE)
