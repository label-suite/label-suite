"""What ``record_history`` refuses before it touches the database (annotation-history D5, D6).

Covers the refusals of the spec ``annotation-history`` requirements
"動作只有八種而且要符合任務角色", "答案有變就一定留快照", "理由一定寫入且輸出類型照動作填" and
"每一次動作都記起算時間且耗時只在第一筆",
and the protected keys of "快照只能是作答". The session here fails on any use, so a refusal also
proves that nothing was written; what is accepted, and the shape of a snapshot, which depends
on the settings of the run, is in ``tests/integration/task/test_history_writer.py``.
"""

import itertools
import uuid
from dataclasses import replace
from datetime import datetime
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TASK_ROLES
from app.modules.task.history_types import HistoryEntryError, HistoryItem, HistoryWrite, WorkTiming
from app.modules.task.service import record_history
from app.modules.task.work_states import HISTORY_ACTIONS
from tests.support.history import AT, answer, marker

ALLOWED = {
    ("draft_saved", "annotator"),
    ("submitted", "annotator"),
    ("modified", "reviewer"),
    ("accepted", "reviewer"),
    ("bypassed", "reviewer"),
    ("adjudicated", "reviewer"),
    ("adjudicated", "project_leader"),
    ("exception_resolved", "project_leader"),
    ("excluded", "project_leader"),
}
ROLE = {action: role for action, role in sorted(ALLOWED)}
WHOLE = {"draft_saved", "submitted"}


class _Untouched:
    """A session nobody may use."""

    def __getattr__(self, name: str) -> Any:
        raise AssertionError(f"the database was touched: {name}")


def _item(action: str, **values: Any) -> HistoryItem:
    fields: dict[str, Any] = {
        "assignment_id": uuid.uuid4(),
        "action": action,
        "output_key": None if action in WHOLE else "single_label",
        "reason": "",
        # A ruling only has a snapshot when it changed the answer.
        "answer_changed": action in ("adjudicated", "exception_resolved"),
        "snapshot": None if action in {"draft_saved", "excluded"} else answer("positive"),
        "source_id": None,
    }
    return HistoryItem(**(fields | values))


def _write(*items: HistoryItem, **values: Any) -> HistoryWrite:
    write = HistoryWrite(
        task_id=uuid.uuid4(),
        actor_membership_id=uuid.uuid4(),
        actor_task_role=cast(Any, ROLE.get(items[0].action, "reviewer") if items else "annotator"),
        account_session_id=None,
        at=AT,
        timing=WorkTiming.unknown(AT),
        items=items,
    )
    return replace(write, **values)


async def _refused(write: HistoryWrite) -> HistoryEntryError:
    with pytest.raises(HistoryEntryError) as raised:
        await record_history(cast(AsyncSession, _Untouched()), write)
    return raised.value


async def _passes_the_checks(write: HistoryWrite) -> None:
    """The first thing after the checks is the lock on the slots."""
    with pytest.raises(AssertionError, match="the database was touched"):
        await record_history(cast(AsyncSession, _Untouched()), write)


async def test_an_action_without_events_is_refused() -> None:
    assert (await _refused(_write())).reason == "empty_write"


@pytest.mark.parametrize(
    ("action", "role"),
    sorted(set(itertools.product(HISTORY_ACTIONS, TASK_ROLES)) - ALLOWED),
)
async def test_an_action_of_another_role_is_refused(action: str, role: Any) -> None:
    """動作與角色不符時拒絕."""
    error = await _refused(_write(_item(action), actor_task_role=role))

    assert (error.reason, error.action) == ("action_role", action)


@pytest.mark.parametrize(("action", "role"), sorted(ALLOWED))
async def test_an_action_of_its_own_role_passes(action: str, role: Any) -> None:
    """八種動作都能由對的角色寫入."""
    await _passes_the_checks(_write(_item(action), actor_task_role=role))


async def test_a_retired_action_is_refused_without_naming_it() -> None:
    error = await _refused(_write(_item("skipped")))

    assert (error.reason, error.action) == ("action_role", None)


async def test_one_wrong_event_refuses_the_whole_action() -> None:
    items = (_item("modified"), _item("accepted"), _item("excluded"))

    assert (await _refused(_write(*items))).reason == "action_role"


@pytest.mark.parametrize(
    ("action", "changed"),
    [
        ("submitted", False),
        ("modified", False),
        ("adjudicated", True),
        ("accepted", True),
        ("bypassed", True),
        ("exception_resolved", True),
    ],
)
async def test_a_changed_answer_without_a_snapshot_is_refused(action: str, changed: bool) -> None:
    """改過答案卻沒有快照時拒絕."""
    error = await _refused(_write(_item(action, snapshot=None, answer_changed=changed)))

    assert (error.reason, error.action) == ("snapshot_required", action)


@pytest.mark.parametrize("action", ["accepted", "bypassed", "adjudicated", "exception_resolved"])
async def test_an_unchanged_answer_needs_no_snapshot(action: str) -> None:
    await _passes_the_checks(_write(_item(action, snapshot=None, answer_changed=False)))


@pytest.mark.parametrize("action", ["draft_saved", "excluded"])
async def test_a_draft_and_an_exclusion_bring_no_snapshot(action: str) -> None:
    """草稿與排除不得帶快照."""
    error = await _refused(_write(_item(action, snapshot=answer("positive"))))

    assert (error.reason, error.action) == ("snapshot_forbidden", action)


def _together(action: str, *events: tuple[str, bool, bool]) -> HistoryWrite:
    """Return one ruling or one resolution: by event the output type, whether it changed the answer
    and whether it has one."""
    slot = uuid.uuid4()
    return _write(
        *(
            _item(
                action,
                assignment_id=slot,
                output_key=output,
                answer_changed=changed,
                snapshot=answer("positive") if has else None,
            )
            for output, changed, has in events
        ),
        actor_task_role="project_leader",
    )


of_many = pytest.mark.parametrize("action", ["adjudicated", "exception_resolved"])


ONE, OTHER = "single_label", "entity_recognition"


@pytest.mark.parametrize(
    "events",
    [
        pytest.param([(ONE, False, False), (ONE, True, False), (ONE, True, True)], id="the last"),
        pytest.param([(ONE, True, True), (ONE, False, False)], id="an unchanged one behind it"),
        pytest.param([(ONE, True, True), (OTHER, True, True)], id="one for each output type"),
        pytest.param([(ONE, False, False), (OTHER, False, False)], id="nothing was changed"),
    ],
)
@of_many
async def test_a_ruling_keeps_one_snapshot_per_output_type(
    action: str, events: list[tuple[str, bool, bool]]
) -> None:
    """Scenarios: 一次裁定每種輸出類型只存一份快照; 一次處置每種輸出類型只存一份快照."""
    await _passes_the_checks(_together(action, *events))


@pytest.mark.parametrize(
    ("events", "reason"),
    [
        pytest.param([(ONE, True, False), (ONE, True, False)], "snapshot_required", id="none"),
        pytest.param(
            [(ONE, True, True), (OTHER, True, False)], "snapshot_required", id="one for two"
        ),
        pytest.param([(ONE, True, True), (ONE, True, True)], "snapshot_forbidden", id="two"),
        pytest.param([(ONE, True, True), (ONE, True, False)], "snapshot_forbidden", id="the first"),
        pytest.param([(ONE, False, True)], "snapshot_forbidden", id="nothing was changed"),
        pytest.param(
            [(ONE, True, True), (ONE, False, True)], "snapshot_forbidden", id="an unchanged one"
        ),
    ],
)
@of_many
async def test_a_ruling_with_any_other_snapshots_is_refused(
    action: str, events: list[tuple[str, bool, bool]], reason: str
) -> None:
    """Scenario: 改過答案卻沒有快照時拒絕, a group of rulings and one of resolutions."""
    error = await _refused(_together(action, *events))

    assert (error.reason, error.action) == (reason, action)


async def test_only_a_resolution_may_say_that_something_was_left_out() -> None:
    """What was left out may be missing from its snapshot, so nobody else can claim it."""
    left = {"left_out": frozenset({OTHER})}
    await _passes_the_checks(
        _write(_item("exception_resolved"), actor_task_role="project_leader", **left)
    )

    for action in ("adjudicated", "excluded"):
        write = _write(_item(action), actor_task_role="project_leader", **left)
        assert (await _refused(write)).reason == "snapshot_shape"


async def test_the_rulings_on_two_slots_are_looked_at_apart() -> None:
    items = [_item("adjudicated"), _item("adjudicated")]
    await _passes_the_checks(_write(*items))

    error = await _refused(_write(items[0], replace(items[1], snapshot=None)))

    assert error.reason == "snapshot_required"


@pytest.mark.parametrize(
    ("action", "values", "reason"),
    [
        ("accepted", {"output_key": None}, "output_key"),
        ("exception_resolved", {"output_key": None}, "output_key"),
        ("excluded", {"output_key": None}, "output_key"),
        ("modified", {"output_key": "not_in_catalog"}, "output_key"),
        ("submitted", {"output_key": "single_label"}, "output_key"),
        ("draft_saved", {"output_key": "single_label"}, "output_key"),
        ("draft_saved", {"reason": "because"}, "reason_not_allowed"),
        ("submitted", {"reason": "because"}, "reason_not_allowed"),
    ],
)
async def test_the_output_type_and_the_reason_follow_the_action(
    action: str, values: dict[str, Any], reason: str
) -> None:
    """輸出類型或理由不合規定時拒絕."""
    error = await _refused(_write(_item(action, **values)))

    assert (error.reason, error.action, error.key) == (reason, action, None)


@pytest.mark.parametrize("action", ["adjudicated", "exception_resolved"])
async def test_a_project_leader_has_to_say_when_he_began(action: str) -> None:
    """專案負責人沒有給起算時間時拒絕."""
    timing = WorkTiming.unknown(cast(datetime, None))

    error = await _refused(_write(_item(action), actor_task_role="project_leader", timing=timing))

    assert error.reason == "timing_range"


@pytest.mark.parametrize(
    "timing",
    [
        WorkTiming.measured(AT, 2_147_483_648),
        WorkTiming.measured(AT, -1),
        WorkTiming.unknown(AT.replace(tzinfo=None)),
    ],
    ids=["too-long", "negative", "no-time-zone"],
)
async def test_a_time_that_cannot_be_stored_is_refused(timing: WorkTiming) -> None:
    """耗時超出範圍時拒絕."""
    assert (await _refused(_write(_item("submitted"), timing=timing))).reason == "timing_range"


@pytest.mark.parametrize("lead_time_ms", [0, 2_147_483_647])
async def test_the_longest_time_and_zero_pass(lead_time_ms: int) -> None:
    timing = WorkTiming.measured(AT, lead_time_ms)

    await _passes_the_checks(_write(_item("submitted"), timing=timing))


def _snapshots_with(key: str, value: object) -> list[dict[str, Any]]:
    """Return the same extra key at the top, in an output and deep in a value."""
    top, output, deep = answer("positive"), answer("positive"), answer("positive")
    top[key] = value
    output["outputs"][0][key] = value
    deep["outputs"][2]["value"]["spans"][0]["more"] = [{"deeper": {key: value}}]
    return [top, output, deep]


@pytest.mark.parametrize(
    "name",
    [
        "gold",
        "goldAnswer",
        "groundTruth",
        "expected",
        "isTest",
        "testSet",
        "split",
        "sourceText",
        "datasetItemId",
        "fields",
        "metadata",
        "email",
    ],
)
async def test_a_protected_key_is_refused_at_any_depth_and_in_any_spelling(name: str) -> None:
    """快照帶了作答以外的項目時拒絕."""
    snake = "".join(f"_{letter}" if letter.isupper() else letter for letter in name).lower()
    for key in (name, snake, name.upper()):
        for snapshot in _snapshots_with(key, marker("secret")):
            error = await _refused(_write(_item("submitted", snapshot=snapshot)))
            assert (error.reason, error.action, error.key) == ("protected_key", "submitted", name)
            assert "CANARY" not in str(error)


async def test_the_same_words_as_values_are_an_answer() -> None:
    snapshot = answer("gold")
    reason = "the expected label is not in the metadata"

    await _passes_the_checks(_write(_item("modified", snapshot=snapshot, reason=reason)))


async def test_a_null_character_is_refused_anywhere() -> None:
    """兩種資料庫都拒絕 NUL 字元: before either of them is asked."""
    in_text, in_key = answer("a\x00b"), answer("positive")
    in_key["outputs"][0]["value"]["a\x00b"] = 1

    for item in (
        _item("modified", reason="a\x00b"),
        _item("submitted", snapshot=in_text),
        _item("submitted", snapshot=in_key),
    ):
        assert (await _refused(_write(item))).reason == "nul_text"


async def test_half_a_surrogate_pair_is_refused_anywhere() -> None:
    """兩種資料庫都拒絕不成對的代理字元: SQLite would store it in a snapshot, PostgreSQL not."""
    in_key = answer("positive")
    in_key["outputs"][0]["value"]["a\ud800b"] = 1

    for item in (
        _item("modified", reason="a\ud800b"),
        _item("submitted", snapshot=answer("a\udfffb")),
        _item("submitted", snapshot=in_key),
    ):
        assert (await _refused(_write(item))).reason == "nul_text"
    await _passes_the_checks(_write(_item("submitted", snapshot=answer("a\U0001f600b"))))
