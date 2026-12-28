"""What a reviewer has not sent is read in one file, for that reviewer (review-unit-state
"決策草稿只有本人讀得到"; design D8).

Another file that reached for the drafts would decide for itself whom it shows them to. The rules
are in ``tests/support/review_draft_check.py``.
"""

from pathlib import Path

import pytest

from tests.support.review_draft_check import REPOSITORY, Violation, draft_violations

APP = Path(__file__).resolve().parents[2] / "app"
ELSEWHERE = "modules/task/service/review_facts.py"


def _rules(source: str, path: str = ELSEWHERE) -> list[tuple[int, str]]:
    return [(found.line, found.rule) for found in draft_violations(path, source)]


def test_the_application_reads_drafts_in_one_file_only() -> None:
    """Scenario: 別處直接讀草稿被擋下, the whole back end."""
    found: list[Violation] = [
        violation
        for path in sorted(APP.rglob("*.py"))
        for violation in draft_violations(path.relative_to(APP).as_posix(), path.read_text("utf-8"))
    ]

    assert found == [], "read and write a draft with ReviewDraftRepository, for its reviewer"


def test_the_check_sees_the_repository_itself() -> None:
    """Moved elsewhere it breaks the rule: the check does not pass for want of code."""
    source = (APP / REPOSITORY).read_text("utf-8")

    assert {rule for _, rule in _rules(source)} == {"model"}
    assert _rules(source, REPOSITORY.as_posix()) == []


@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.models.review_drafts import AnnotationReviewDraft",
        "from app.modules.task.models.review_drafts import AnnotationReviewDraft as Draft",
        "from app.modules.task.models import review_drafts",
        "import app.modules.task.models.review_drafts as drafts",
        "from ..models.review_drafts import *",
        "from ..models import review_drafts",
        "query = select(models.AnnotationReviewDraft.decision_payload)",
        "rows = db.execute(text('SELECT * FROM annotation_review_draft'))",
        "name = f'annotation_review_draft{suffix}'",
    ],
)
def test_reaching_for_a_draft_elsewhere_is_found(line: str) -> None:
    """Scenario: 別處直接讀草稿被擋下, the samples; each names its line."""
    assert _rules(f"import os\n{line}\n") == [(2, "model")]


def test_what_only_mentions_a_draft_is_not() -> None:
    source = (
        '"""Nothing of ``annotation_review_draft`` is read here."""\nfrom .. import repository\n'
    )

    assert _rules(source + "ended = repository.ReviewDraftRepository(db).invalidate\n") == []


@pytest.mark.parametrize(
    ("signature", "broken"),
    [
        ("async def find(self, assignment_id):", True),
        ("async def find(self, assignment_id, reviewer_membership_id=None):", True),
        ("async def find(self, *, reviewer_membership_id=None):", True),
        ("async def find(self, assignment_id, reviewer_membership_id):", False),
        ("async def find(self, *, reviewer_membership_id):", False),
        ("async def _find(self, assignment_id):", False),
    ],
)
def test_a_way_to_a_draft_asks_whose_it_is(signature: str, broken: bool) -> None:
    source = f"class ReviewDraftRepository:\n    {signature}\n        return None\n"

    assert _rules(source, REPOSITORY.as_posix()) == ([(2, "reviewer")] if broken else [])
