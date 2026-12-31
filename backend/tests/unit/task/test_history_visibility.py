"""Unit tests of how much of one event one viewer may see (annotation-history D1, D3, D11).

One table row per cell of system-design §級別, named after the cells of ``system-analysis.md``
§誰看得到什麼 (A annotator, R reviewer, J arbiter, L project leader, O own work open). The same
cells are read from both databases in ``tests/integration/task/test_history_reader_*.py``.
"""

import uuid
from dataclasses import MISSING, fields, replace
from typing import Any

import pytest

from app.modules.task.history_visibility import (
    EventFacts,
    HistoryLevel,
    HistoryUse,
    HistoryViewer,
    ReviewStanding,
    UnitFacts,
    level_for,
    sees_only_own,
)

HIDDEN, ROW, CONTENT, TIMED = HistoryLevel

SELF, OTHER = uuid.uuid4(), uuid.uuid4()
OPEN_ROUND = UnitFacts(
    assignee_membership_id=OTHER,
    run_type="dry_run",
    revealed=False,
    submitted=True,
    own_work_settled=True,
)
"""A submitted slot of a running dry-run round, held by somebody else."""

MINE = replace(OPEN_ROUND, assignee_membership_id=SELF)
REVIEWS = ReviewStanding(reviews=True)
ARBITRATES = ReviewStanding(arbitrates=True)
ARBITRATED = ReviewStanding(arbitrated=True)
RULES = ReviewStanding(rules=True)


def _viewer(role: str) -> HistoryViewer:
    return HistoryViewer(task_id=uuid.uuid4(), user_id=uuid.uuid4(), membership_id=SELF, role=role)


def _event(action: str, role: str, actor: uuid.UUID = OTHER) -> EventFacts:
    return EventFacts(action=action, actor_membership_id=actor, actor_task_role=role)


OWN_SUBMITTED = _event("submitted", "annotator", SELF)
OWN_DRAFT = _event("draft_saved", "annotator", SELF)
SUBMITTED = _event("submitted", "annotator")
DRAFT = _event("draft_saved", "annotator")
REVIEWED = _event("modified", "reviewer")
ADJUDICATED = _event("adjudicated", "reviewer")
RULED_BY_LEADER = _event("adjudicated", "project_leader")
RESOLVED = _event("exception_resolved", "project_leader")
EXCLUDED = _event("excluded", "project_leader")
OF_OTHER_ROLES = (REVIEWED, ADJUDICATED, RULED_BY_LEADER, RESOLVED, EXCLUDED)


def _unit(base: UnitFacts = OPEN_ROUND, **values: Any) -> UnitFacts:
    return replace(base, **values)


def _level(role: str, unit: UnitFacts, event: EventFacts, use: HistoryUse = "timeline") -> Any:
    return level_for(_viewer(role), unit, event, use=use)


@pytest.mark.parametrize("event", [OWN_SUBMITTED, OWN_DRAFT])
@pytest.mark.parametrize(
    "unit",
    [
        MINE,
        _unit(MINE, submitted=False),
        _unit(MINE, revealed=True),
        _unit(MINE, run_type="official_run"),
        _unit(MINE, run_type=None),
    ],
    ids=["running", "draft", "revealed", "official", "unknown-stage"],
)
def test_a1_an_annotator_sees_the_content_of_his_own_event(
    unit: UnitFacts, event: EventFacts
) -> None:
    assert _level("annotator", unit, event) is CONTENT


@pytest.mark.parametrize("assignee", [OTHER, None], ids=["handed-over", "unassigned"])
@pytest.mark.parametrize("event", [OWN_SUBMITTED, SUBMITTED, *OF_OTHER_ROLES])
def test_a7_a_slot_he_does_not_hold_now_is_closed_to_an_annotator(
    assignee: uuid.UUID | None, event: EventFacts
) -> None:
    unit = _unit(MINE, assignee_membership_id=assignee, revealed=True)

    assert _level("annotator", unit, event) is HIDDEN


@pytest.mark.parametrize("event", [SUBMITTED, DRAFT])
@pytest.mark.parametrize("values", [{"revealed": True}, {"run_type": "official_run"}])
def test_a2_another_annotators_event_never_reaches_an_annotator(
    values: dict[str, Any], event: EventFacts
) -> None:
    assert _level("annotator", _unit(MINE, **values), event) is HIDDEN


@pytest.mark.parametrize("event", OF_OTHER_ROLES)
def test_a3_before_the_round_is_revealed_other_roles_stay_hidden(event: EventFacts) -> None:
    assert _level("annotator", MINE, event) is HIDDEN


@pytest.mark.parametrize("event", OF_OTHER_ROLES)
@pytest.mark.parametrize(
    "values", [{"revealed": True}, {"run_type": "official_run"}], ids=["revealed", "official"]
)
def test_a4_a5_afterwards_an_annotator_sees_only_that_other_roles_acted(
    values: dict[str, Any], event: EventFacts
) -> None:
    assert _level("annotator", _unit(MINE, **values), event) is ROW


@pytest.mark.parametrize("event", OF_OTHER_ROLES)
@pytest.mark.parametrize(
    "values", [{"revealed": False}, {"run_type": None}, {"run_type": None, "revealed": True}]
)
def test_a6_a_slot_of_an_unknown_round_or_stage_counts_as_not_revealed(
    values: dict[str, Any], event: EventFacts
) -> None:
    """看不出回合時別人的事件不在."""
    assert _level("annotator", _unit(MINE, **values), event) is HIDDEN


@pytest.mark.parametrize("event", [SUBMITTED, *OF_OTHER_ROLES])
@pytest.mark.parametrize("values", [{"revealed": True}, {"run_type": "official_run"}])
def test_a8_in_a_list_an_annotator_only_counts_his_own_actions(
    values: dict[str, Any], event: EventFacts
) -> None:
    unit = _unit(MINE, **values)

    assert _level("annotator", unit, event, "activity") is HIDDEN
    assert _level("annotator", unit, OWN_SUBMITTED, "activity") is CONTENT


def test_an_annotator_sees_that_he_acted_in_another_role_but_not_what_he_did() -> None:
    """G3: the roles of one person are not added together."""
    own_other_role = _event("modified", "reviewer", uuid.uuid4())

    assert _level("annotator", _unit(MINE, revealed=True), own_other_role) is ROW


@pytest.mark.parametrize("event", [SUBMITTED, DRAFT, *OF_OTHER_ROLES])
def test_r1_r3_the_reviewer_of_the_slot_sees_everything(event: EventFacts) -> None:
    assert _level("reviewer", _unit(standing=REVIEWS), event) is TIMED


@pytest.mark.parametrize("event", [SUBMITTED, *OF_OTHER_ROLES])
def test_r2_r4_another_reviewer_sees_only_that_something_happened(event: EventFacts) -> None:
    assert _level("reviewer", OPEN_ROUND, event) is ROW


@pytest.mark.parametrize("standing", [ReviewStanding(), ARBITRATES, ARBITRATED])
def test_drafts_are_hidden_from_everyone_but_the_reviewer_of_the_slot(
    standing: ReviewStanding,
) -> None:
    unit = _unit(standing=standing, item_arbitrates=standing.arbitrates)

    assert _level("reviewer", unit, DRAFT) is HIDDEN


@pytest.mark.parametrize("standing", [ReviewStanding(), REVIEWS, ARBITRATES])
def test_a_slot_that_is_not_submitted_is_closed_to_every_reviewer(
    standing: ReviewStanding,
) -> None:
    unit = _unit(submitted=False, standing=standing, item_arbitrates=True)

    assert _level("reviewer", unit, DRAFT) is HIDDEN
    assert _level("reviewer", unit, SUBMITTED) is HIDDEN


@pytest.mark.parametrize("event", [SUBMITTED, *OF_OTHER_ROLES])
@pytest.mark.parametrize("standing", [ARBITRATES, ARBITRATED], ids=["in-dispute", "settled"])
def test_j1_j2_j4_an_arbiter_sees_what_was_submitted_on_the_slot(
    standing: ReviewStanding, event: EventFacts
) -> None:
    assert _level("reviewer", _unit(standing=standing), event) is TIMED


def test_j1_j3_on_the_other_slots_an_arbiter_sees_the_annotations_and_no_reviews() -> None:
    unit = _unit(item_arbitrates=True)

    assert _level("reviewer", unit, SUBMITTED) is TIMED
    assert {_level("reviewer", unit, event) for event in OF_OTHER_ROLES} == {ROW}


def test_j5_once_settled_the_other_slots_are_rows_again() -> None:
    assert _level("reviewer", _unit(item_arbitrates=False), SUBMITTED) is ROW


@pytest.mark.parametrize("event", [SUBMITTED, *OF_OTHER_ROLES])
@pytest.mark.parametrize("values", [{"standing": RULES, "item_rules": True}, {"item_rules": True}])
def test_l1_l2_a_project_leader_who_rules_on_the_item_sees_the_content(
    values: dict[str, Any], event: EventFacts
) -> None:
    assert _level("project_leader", _unit(**values), event) is CONTENT


@pytest.mark.parametrize(
    "values",
    [{}, {"item_rules": True, "submitted": False}, {"standing": REVIEWS}],
    ids=["nothing-to-rule-on", "not-submitted", "standing-of-another-role"],
)
@pytest.mark.parametrize("use", ["timeline", "activity"])
def test_l3_otherwise_a_project_leader_gets_nothing(
    values: dict[str, Any], use: HistoryUse
) -> None:
    for event in (SUBMITTED, DRAFT, *OF_OTHER_ROLES):
        assert _level("project_leader", _unit(**values), event, use) is HIDDEN


def test_a_project_leader_never_sees_a_saved_draft() -> None:
    assert _level("project_leader", _unit(item_rules=True), DRAFT) is HIDDEN


@pytest.mark.parametrize("event", [SUBMITTED, DRAFT, *OF_OTHER_ROLES])
@pytest.mark.parametrize(
    ("role", "values"),
    [
        ("reviewer", {"standing": REVIEWS}),
        ("reviewer", {"standing": ARBITRATES, "item_arbitrates": True}),
        ("reviewer", {}),
        ("project_leader", {"standing": RULES, "item_rules": True}),
    ],
    ids=["reviewer", "arbiter", "another-reviewer", "project-leader"],
)
def test_o1_o2_whoever_still_owes_his_own_annotation_sees_nothing(
    role: str, values: dict[str, Any], event: EventFacts
) -> None:
    assert _level(role, _unit(own_work_settled=False, **values), event) is HIDDEN


@pytest.mark.parametrize(("event", "expected"), [(SUBMITTED, ROW), (REVIEWED, ROW), (DRAFT, ROW)])
def test_o3_in_a_list_such_a_reviewer_sees_that_something_happened(
    event: EventFacts, expected: HistoryLevel
) -> None:
    unit = _unit(own_work_settled=False, standing=REVIEWS)

    assert _level("reviewer", unit, event, "activity") is expected
    assert _level("reviewer", _unit(unit, submitted=False), event, "activity") is HIDDEN


def test_o3_does_not_hold_for_a_project_leader() -> None:
    unit = _unit(own_work_settled=False, item_rules=True)

    assert _level("project_leader", unit, SUBMITTED, "activity") is HIDDEN


SETTLED = _unit(settled=True)


@pytest.mark.parametrize("event", [SUBMITTED, REVIEWED, ADJUDICATED, RESOLVED])
@pytest.mark.parametrize(
    "standing", [ReviewStanding(), REVIEWS, ARBITRATED], ids=["another", "reviewed", "arbitrated"]
)
def test_c1_the_card_of_a_settled_unit_is_told_to_every_reviewer(
    standing: ReviewStanding, event: EventFacts
) -> None:
    """Whoever may open the unit gets what the chain is made of, and no time of the work."""
    assert _level("reviewer", replace(SETTLED, standing=standing), event, "settled") is CONTENT


@pytest.mark.parametrize("event", [SUBMITTED, DRAFT, *OF_OTHER_ROLES])
@pytest.mark.parametrize(
    ("role", "unit"),
    [
        ("reviewer", _unit(standing=REVIEWS)),
        ("reviewer", _unit(standing=ARBITRATES, item_arbitrates=True)),
        ("reviewer", replace(SETTLED, own_work_settled=False)),
        ("reviewer", replace(SETTLED, submitted=False)),
        ("annotator", replace(SETTLED, assignee_membership_id=SELF, run_type="official_run")),
        ("project_leader", replace(SETTLED, standing=RULES, item_rules=True)),
        ("owner", SETTLED),
    ],
    ids=["pending", "dispute", "own-open", "not-submitted", "annotator", "leader", "unknown"],
)
def test_c2_nobody_else_gets_a_card_and_no_unit_before_it_is_settled(
    role: str, unit: UnitFacts, event: EventFacts
) -> None:
    assert _level(role, unit, event, "settled") is HIDDEN


def test_c3_a_saved_draft_is_not_on_the_card() -> None:
    assert _level("reviewer", replace(SETTLED, standing=REVIEWS), DRAFT, "settled") is HIDDEN


@pytest.mark.parametrize("use", ["timeline", "activity"])
@pytest.mark.parametrize("standing", [ReviewStanding(), REVIEWS, ARBITRATED])
@pytest.mark.parametrize("role", ["annotator", "reviewer", "project_leader"])
def test_c4_that_a_unit_is_settled_changes_nothing_else(
    role: str, standing: ReviewStanding, use: HistoryUse
) -> None:
    for base in (_unit(standing=standing), _unit(MINE, standing=standing, revealed=True)):
        for event in (OWN_SUBMITTED, OWN_DRAFT, SUBMITTED, DRAFT, *OF_OTHER_ROLES):
            settled = _level(role, replace(base, settled=True), event, use)
            assert settled is _level(role, base, event, use)


def test_the_facts_that_must_be_known_have_no_default() -> None:
    """缺少事實時給得最少: nobody can forget to say them, and the rest default to no."""
    required = {f.name for f in fields(UnitFacts) if f.default is MISSING}
    required -= {f.name for f in fields(UnitFacts) if f.default_factory is not MISSING}

    assert required == {
        "assignee_membership_id",
        "run_type",
        "revealed",
        "submitted",
        "own_work_settled",
    }
    assert ReviewStanding() == ReviewStanding(False, False, False, False)
    with pytest.raises(TypeError):
        level_for(_viewer("reviewer"), OPEN_ROUND, SUBMITTED)  # type: ignore[call-arg]


def test_a_role_nobody_knows_gets_nothing() -> None:
    unit = _unit(MINE, standing=REVIEWS, item_rules=True)

    assert _level("system_admin", unit, SUBMITTED) is HIDDEN
    assert _level("annotator", _unit(MINE, revealed=True), _event("modified", "guest")) is HIDDEN


@pytest.mark.parametrize("role", ["annotator", "reviewer", "project_leader"])
@pytest.mark.parametrize("use", ["timeline", "activity"])
def test_who_sees_only_his_own_never_sees_another_event(role: str, use: HistoryUse) -> None:
    """The database leaves the others out before ``level_for`` is asked, so both must agree."""
    others = (SUBMITTED, DRAFT, *OF_OTHER_ROLES)
    units = [
        _unit(base, revealed=revealed, run_type=run_type, standing=standing)
        for base in (OPEN_ROUND, MINE)
        for revealed in (False, True)
        for run_type in ("dry_run", "official_run")
        for standing in (ReviewStanding(), REVIEWS, ARBITRATES, ARBITRATED, RULES)
    ]
    sees_others = any(_level(role, unit, event, use) for unit in units for event in others)

    assert sees_only_own(_viewer(role), use) is (role == "annotator" and use == "activity")
    assert sees_others is not sees_only_own(_viewer(role), use)
