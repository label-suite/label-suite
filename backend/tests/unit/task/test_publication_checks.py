"""The conditions of publishing, the revision notes and the request digest (trial-rounds
design D3; system-design §分層與類別).

One list of conditions serves the overview and the publication, so these cases decide what
both say. Spec ``task-publication`` "資料池不夠時整次拒絕", "發布當下的人數不夠就擋下", "最新
回合沒算完就不能離開等待 IAA 確認", "第二回合起要有修訂紀錄".
"""

import uuid
from dataclasses import replace
from typing import Any

import pytest

from app.modules.task.dataset_items import DatasetBinding, DatasetBlockReason
from app.modules.task.publication_checks import (
    REVISION_NOTE_MAX_LENGTH,
    PublicationCondition,
    PublicationFacts,
    condition_problems,
    conditions,
    note_problems,
    publication_kinds,
    request_digest,
)
from app.modules.task.schemas import TaskPublicationCreate, TaskRevisionNotes
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType

VERSION = uuid.UUID(int=7)
DRAFT = PublicationFacts(
    status="draft",
    sampling_value=20,
    min_annotators=3,
    annotator_ids=tuple(uuid.UUID(int=n) for n in range(1, 5)),
    reviewers=2,
    arbiters=1,
    arbiter_listed=True,
    unselected_reviewers=0,
    dataset=DatasetBinding(VERSION, 100, None),
    used_items=0,
    latest_iaa_status=None,
)
WAITING = replace(DRAFT, status="waiting_iaa_confirmation", used_items=20, latest_iaa_status="done")


def _dataset(count: int, reason: DatasetBlockReason | None = None) -> DatasetBinding:
    return DatasetBinding(VERSION, count, reason)


def _codes(kind: RunType, facts: PublicationFacts) -> list[str]:
    problems = condition_problems(conditions(kind, facts))
    assert all(problem.path == () for problem in problems)
    return [problem.code for problem in problems]


def test_a_draft_that_meets_everything_lists_every_condition_in_order() -> None:
    assert conditions("dry_run", DRAFT) == (
        PublicationCondition("annotators", True, 3, 4),
        PublicationCondition("reviewers", True, 1, 2),
        PublicationCondition("nonArbiterReviewers", True, 1, 1),
        PublicationCondition("officialPoolAfterSampling", True, 20, 99),
    )
    assert _codes("dry_run", DRAFT) == []


def test_awaiting_confirmation_adds_the_computation_to_both_kinds() -> None:
    assert [c.key for c in conditions("dry_run", WAITING)] == [
        "annotators",
        "reviewers",
        "nonArbiterReviewers",
        "officialPoolAfterSampling",
        "iaaComputed",
    ]
    official = conditions("official_run", WAITING)
    assert [c.key for c in official] == [
        "annotators",
        "reviewers",
        "nonArbiterReviewers",
        "officialPool",
        "iaaComputed",
    ]
    assert official[3:] == (
        PublicationCondition("officialPool", True, 1, 80),
        PublicationCondition("iaaComputed", True, None, None),
    )


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
@pytest.mark.parametrize("reviewers", [0, 2])
def test_unselected_reviewers_and_a_listed_arbiter_change_no_condition(
    kind: RunType, reviewers: int
) -> None:
    facts = replace(WAITING, reviewers=reviewers, arbiters=0)
    told = replace(facts, unselected_reviewers=5, arbiter_listed=False)

    assert conditions(kind, told) == conditions(kind, facts)


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
@pytest.mark.parametrize(
    ("change", "codes"),
    [
        pytest.param({"annotator_ids": DRAFT.annotator_ids[:2]}, ["annotators_short"], id="team"),
        pytest.param(
            {"reviewers": 0, "arbiters": 0},
            ["reviewers_short", "non_arbiter_reviewers_short"],
            id="no reviewer",
        ),
        pytest.param(
            {"reviewers": 1, "arbiters": 1}, ["non_arbiter_reviewers_short"], id="only arbiters"
        ),
        pytest.param({"arbiters": 0}, [], id="no arbiter is no obstacle"),
        pytest.param({"latest_iaa_status": "pending"}, ["iaa_not_computed"], id="computing"),
        pytest.param({"latest_iaa_status": "failed"}, ["iaa_not_computed"], id="failed"),
        pytest.param({"dataset": None}, ["dataset_missing"], id="no dataset"),
        pytest.param({"used_items": 100}, ["official_pool_short"], id="pool is empty"),
    ],
)
def test_each_gap_is_reported_by_its_own_code(
    kind: RunType, change: dict[str, Any], codes: list[str]
) -> None:
    assert _codes(kind, replace(WAITING, **change)) == codes


@pytest.mark.parametrize(
    ("total", "used", "sample", "met", "actual"),
    [
        (21, 0, 20, True, 20),
        (20, 0, 20, False, 19),
        (100, 79, 20, True, 20),
        (100, 80, 20, False, 19),
        (100, 99, 1, False, 0),
        (100, 100, 1, False, 0),
        (90, 100, 1, False, 0),
    ],
)
def test_a_dry_run_leaves_at_least_one_item_for_the_official_run(
    total: int, used: int, sample: int, met: bool, actual: int
) -> None:
    facts = replace(WAITING, dataset=_dataset(total), used_items=used, sampling_value=sample)

    pool = conditions("dry_run", facts)[3]

    assert pool == PublicationCondition("officialPoolAfterSampling", met, sample, actual)


@pytest.mark.parametrize(
    ("used", "met", "actual"), [(99, True, 1), (100, False, 0), (101, False, 0)]
)
def test_the_official_run_needs_one_item_left(used: int, met: bool, actual: int) -> None:
    pool = conditions("official_run", replace(WAITING, used_items=used))[3]

    assert pool == PublicationCondition("officialPool", met, 1, actual)


@pytest.mark.parametrize("reason", ["not_sealed", "withdrawn", "incomplete_records"])
@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
def test_a_dataset_that_is_not_ready_adds_one_condition_without_the_reason(
    kind: RunType, reason: DatasetBlockReason
) -> None:
    listed = conditions(kind, replace(WAITING, dataset=_dataset(100, reason)))

    assert listed[-1] == PublicationCondition("datasetReady", False, None, None)
    assert [problem.code for problem in condition_problems(listed)] == ["dataset_not_ready"]


def test_every_gap_is_listed_at_once_in_the_fixed_order() -> None:
    facts = replace(
        WAITING,
        annotator_ids=(),
        reviewers=0,
        arbiters=0,
        used_items=100,
        latest_iaa_status="failed",
        dataset=_dataset(100, "withdrawn"),
    )

    assert _codes("official_run", facts) == [
        "annotators_short",
        "reviewers_short",
        "non_arbiter_reviewers_short",
        "official_pool_short",
        "iaa_not_computed",
        "dataset_not_ready",
    ]


@pytest.mark.parametrize(
    ("status", "kinds"),
    [
        ("draft", ("dry_run",)),
        ("dry_run_in_progress", ()),
        ("waiting_iaa_confirmation", ("official_run", "dry_run")),
        ("official_run_in_progress", ()),
        ("completed", ()),
    ],
)
def test_the_status_decides_which_publications_there_are(
    status: TaskStatus, kinds: tuple[RunType, ...]
) -> None:
    assert publication_kinds(status) == kinds


# --- 修訂紀錄 ---------------------------------------------------------------------------


def _notes(
    findings: str = "測試用的前一輪發現",
    summary: str | None = "測試用的指引異動",
    reason: str | None = None,
) -> TaskRevisionNotes:
    return TaskRevisionNotes.model_validate(
        {
            "priorRoundFindings": findings,
            "guidelineChangeSummary": summary,
            "noChangeReason": reason,
        }
    )


def _note_codes(round_no: int | None, notes: TaskRevisionNotes | None) -> list[tuple[str, str]]:
    return [
        (".".join(str(step) for step in problem.path), problem.code)
        for problem in note_problems(round_no, notes)
    ]


FINDINGS = "revisionNotes.priorRoundFindings"
SUMMARY = "revisionNotes.guidelineChangeSummary"
REASON = "revisionNotes.noChangeReason"


@pytest.mark.parametrize("round_no", [1, None])
def test_the_first_round_and_the_official_run_take_no_notes(round_no: int | None) -> None:
    assert _note_codes(round_no, None) == []
    assert _note_codes(round_no, _notes()) == [("revisionNotes", "note_not_allowed")]


@pytest.mark.parametrize(
    ("notes", "expected"),
    [
        pytest.param(_notes(), [], id="summary"),
        pytest.param(_notes(summary=None, reason="測試用的理由"), [], id="reason"),
        pytest.param(
            None, [(FINDINGS, "note_required"), (SUMMARY, "note_required")], id="no notes"
        ),
        pytest.param(
            _notes(findings=" \n\t　", summary=None),
            [(FINDINGS, "note_required"), (SUMMARY, "note_required")],
            id="blank and neither",
        ),
        pytest.param(_notes(summary=""), [(SUMMARY, "note_required")], id="blank summary"),
        pytest.param(
            _notes(summary=None, reason="   "), [(REASON, "note_required")], id="blank reason"
        ),
        pytest.param(_notes(reason="測試用的理由"), [(REASON, "note_not_allowed")], id="both"),
        pytest.param(_notes(findings="a\x00b"), [(FINDINGS, "invalid_characters")], id="nul"),
    ],
)
def test_a_later_round_needs_its_notes(
    notes: TaskRevisionNotes | None, expected: list[tuple[str, str]]
) -> None:
    assert _note_codes(2, notes) == expected
    assert _note_codes(7, notes) == expected


@pytest.mark.parametrize("character", ["字", "\U0001f600"])
def test_the_length_is_counted_in_code_points(character: str) -> None:
    assert REVISION_NOTE_MAX_LENGTH == 10_000
    fits, long = character * 10_000, character * 10_001

    assert _note_codes(2, _notes(findings=fits, summary=fits)) == []
    assert _note_codes(2, _notes(findings=long, summary=None, reason=long)) == [
        (FINDINGS, "too_long"),
        (REASON, "too_long"),
    ]


# --- 請求摘要 ---------------------------------------------------------------------------


def _request(**changes: Any) -> TaskPublicationCreate:
    values: dict[str, Any] = {
        "kind": "dry_run",
        "cycleNo": 1,
        "latestRoundNo": 1,
        "revisionNotes": {
            "priorRoundFindings": "測試用的前一輪發現",
            "guidelineChangeSummary": None,
            "noChangeReason": "測試用的理由",
        },
    } | changes
    return TaskPublicationCreate.model_validate(values)


def test_the_digest_tells_a_repeat_from_other_content() -> None:
    same = request_digest(_request())

    assert len(same) == 64
    assert same == request_digest(_request())
    others = [
        _request(kind="official_run"),
        _request(cycleNo=2),
        _request(cycleNo=None),
        _request(latestRoundNo=2),
        _request(latestRoundNo=None),
        _request(revisionNotes=None),
        _request(
            revisionNotes={
                "priorRoundFindings": "測試用的前一輪發現 ",
                "guidelineChangeSummary": None,
                "noChangeReason": "測試用的理由",
            }
        ),
        _request(
            revisionNotes={
                "priorRoundFindings": "測試用的前一輪發現",
                "guidelineChangeSummary": "測試用的理由",
                "noChangeReason": None,
            }
        ),
    ]
    assert len({same, *(request_digest(other) for other in others)}) == len(others) + 1
