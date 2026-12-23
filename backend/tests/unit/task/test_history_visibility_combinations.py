"""Every combination of facts, checked for what must hold in all of them (annotation-history D3).

Covers the spec ``annotation-history`` scenario "全部組合都不會因為少知道而看到更多".
"""

import uuid
from collections.abc import Iterator
from dataclasses import replace
from itertools import product
from typing import Any, get_args

import pytest

from app.modules.task.history_visibility import (
    EventFacts,
    HistoryLevel,
    HistoryUse,
    HistoryViewer,
    ReviewStanding,
    UnitFacts,
    level_for,
)
from app.modules.task.work_states import HISTORY_ACTIONS, HistoryAction

SELF, OTHER = uuid.uuid4(), uuid.uuid4()
BOOLS = (False, True)
STANDINGS = ("reviews", "arbitrates", "arbitrated", "rules")
USES: tuple[HistoryUse, ...] = get_args(HistoryUse.__value__)

ACTORS = tuple(product(("annotator", "reviewer", "project_leader"), (SELF, OTHER)))


def _units() -> Iterator[UnitFacts]:
    for assignee, run_type, revealed, submitted, settled, arbitrates, rules in product(
        (SELF, OTHER, None), ("dry_run", "official_run", None), *[BOOLS] * 5
    ):
        for standing in product(BOOLS, repeat=4):
            yield UnitFacts(
                assignee_membership_id=assignee,
                run_type=run_type,
                revealed=revealed,
                submitted=submitted,
                own_work_settled=settled,
                standing=ReviewStanding(**dict(zip(STANDINGS, standing, strict=True))),
                item_arbitrates=arbitrates,
                item_rules=rules,
            )


def _with_one_fact_less(unit: UnitFacts) -> Iterator[UnitFacts]:
    """Yield ``unit`` with each fact that holds taken away in turn."""
    flags = ("revealed", "submitted", "own_work_settled", "item_arbitrates", "item_rules")
    for name in flags:
        if getattr(unit, name):
            yield replace(unit, **{name: False})
    for name in STANDINGS:
        if getattr(unit.standing, name):
            yield replace(unit, standing=replace(unit.standing, **{name: False}))
    if unit.run_type is not None:
        yield replace(unit, run_type=None)
    if unit.assignee_membership_id is not None:
        yield replace(unit, assignee_membership_id=None)


def _events(actions: tuple[HistoryAction, ...]) -> tuple[EventFacts, ...]:
    return tuple(
        EventFacts(action=action, actor_membership_id=actor, actor_task_role=role)
        for action, (role, actor) in product(actions, ACTORS)
    )


def _viewer(role: Any) -> HistoryViewer:
    return HistoryViewer(task_id=uuid.uuid4(), user_id=uuid.uuid4(), membership_id=SELF, role=role)


@pytest.mark.parametrize("use", USES)
@pytest.mark.parametrize("role", ["annotator", "reviewer", "project_leader"])
def test_knowing_less_never_shows_more(role: str, use: HistoryUse) -> None:
    """全部組合都不會因為少知道而看到更多."""
    viewer = _viewer(role)
    # Only whether an action is a draft matters to the rules; the other seven are one case.
    events = _events(("draft_saved", "submitted", "adjudicated"))
    for unit in _units():
        levels = [level_for(viewer, unit, event, use=use) for event in events]
        for less in _with_one_fact_less(unit):
            fewer = [level_for(viewer, less, event, use=use) for event in events]
            assert all(low <= high for low, high in zip(fewer, levels, strict=True)), (unit, less)


@pytest.mark.parametrize("use", USES)
def test_no_combination_gives_too_much(use: HistoryUse) -> None:
    annotator, reviewer = _viewer("annotator"), _viewer("reviewer")
    leader = _viewer("project_leader")
    for unit, event in product(_units(), _events(HISTORY_ACTIONS)):
        own = event.actor_task_role == "annotator" and event.actor_membership_id == SELF
        as_annotator = level_for(annotator, unit, event, use=use)
        assert as_annotator <= (HistoryLevel.CONTENT if own else HistoryLevel.ROW)
        assert level_for(leader, unit, event, use=use) < HistoryLevel.TIMED
        if unit.standing == ReviewStanding() and not (unit.item_arbitrates or unit.item_rules):
            assert level_for(reviewer, unit, event, use=use) <= HistoryLevel.ROW
            assert level_for(leader, unit, event, use=use) is HistoryLevel.HIDDEN
