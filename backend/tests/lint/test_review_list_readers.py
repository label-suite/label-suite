"""The reviewer's list reads answers in one place, and nothing else that is closed to it.

Covers "審核清單讀作答只有一個出口" of the spec backend-code-boundaries (reviewer-list-rows D3). It
starts from the route and the service of the list and follows every import. An answer comes through
``service/review_list_answers.py`` alone, and only one that was submitted; what the reviewers
decided, drafts and sent reviews, is not read at all; what happened comes through the history's own
reader; and the dataset is reached through ``service/item_texts.py`` alone. The annotators' pages
may not use any file of the list (``test_annotation_list_readers.py``), and what counts answers has
a check of its own (``test_answer_reader_only.py``).
"""

import ast
from collections.abc import Mapping

import pytest

from tests.support.reader_reach import (
    imports_dataset,
    names_in,
    parsed,
    program,
    reachable,
    takes_a_whole_record,
)

ROUTER, LIST = "router/review_list.py", "service/review_list.py"
ENTRIES = (ROUTER, LIST)
ANSWER_DOOR = "service/review_list_answers.py"
"""The one file that may read an answer, and only one that was submitted."""
ANSWERS = "repository/review_list_answers.py"
DATASET_DOOR = "service/item_texts.py"
RESOLUTIONS, OPEN = "repository/resolutions.py", "repository/exceptions.py"
"""Which units have something left to the project leader, which ``review_facts`` asks for the
history; neither gives a vote out."""

MAY_USE: Mapping[str, frozenset[str]] = {
    "ReviewListAnswerRepository": frozenset({ANSWER_DOOR}),
    "StoredAnswer": frozenset({ANSWER_DOOR, ANSWERS}),
    "answer_payload": frozenset({ANSWERS}),
    # Nobody: every other way to an answer, and what the reviewers decided.
    "AnnotationWorkRepository": frozenset(),
    "AnnotationReviewRevision": frozenset(),
    "AnnotationArbitrationVote": frozenset({RESOLUTIONS, OPEN}),
    "AnnotationExceptionResolution": frozenset({RESOLUTIONS}),
    "AnnotationFinalAnswer": frozenset(),
    "AnnotationReviewDraft": frozenset(),
    "AnswerReader": frozenset(),
    "IaaAnswerRepository": frozenset(),
    "ReviewDraftRepository": frozenset(),
    "ResolutionRepository": frozenset({RESOLUTIONS}),
    "RulingRepository": frozenset(),
    "answer_access": frozenset(),
    "current_record": frozenset(),
    # Two schemas take the names of the three decisions from it.
    "decision_payload": frozenset({"schemas/arbitration.py", "schemas/review_workspace.py"}),
    "own_answer": frozenset(),
    "review_revisions": frozenset(),
    "reviewed_answer": frozenset(),
    "submitted_record": frozenset(),
}
"""Which files may use a name that leads to an answer, a decision or a review."""


def problems(path: str, source: str) -> list[str]:
    """Return what the file ``path`` reaches for although it must not."""
    tree = parsed(source)
    names = {name for node in ast.walk(tree) for name in names_in(node)}
    names |= {
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and node.value == "answer_payload"
    }
    found = [
        f"{path}: {name}"
        for name, allowed in MAY_USE.items()
        if name in names and path not in allowed
    ]
    if takes_a_whole_record(tree):
        found.append(f"{path}: a whole AnnotationRecord")
    if path != DATASET_DOOR and any(imports_dataset(node) for node in ast.walk(tree)):
        found.append(f"{path}: the dataset module")
    return found


def all_problems(files: Mapping[str, str]) -> list[str]:
    """Return what any file behind the list reaches for; models declare, packages pass on."""
    return [
        found
        for path in sorted(reachable(files, ENTRIES, {}))
        if not path.startswith("models/") and not path.endswith("__init__.py")
        for found in problems(path, files[path])
    ]


def test_the_list_reaches_for_nothing_it_must_not() -> None:
    """Scenario: 審核清單的越界都被擋下, the program as it is."""
    assert all_problems(program()) == []


def test_the_files_behind_the_list_are_found() -> None:
    """The check is worth something: it follows the imports to the last reader."""
    assert reachable(program(), ENTRIES, {}) >= {
        ANSWERS,
        ANSWER_DOOR,
        DATASET_DOOR,
        "answer_excerpt.py",
        "answer_statistics.py",
        "answer_tones.py",
        "repository/review_units.py",
        "repository/review_viewers.py",
        "repository/reviewer_share.py",
        "repository/search_texts.py",
        "service/member_directory.py",
        "service/review_viewer.py",
    }


WAYS = (
    ("rows = select(AnnotationRecord.answer_payload)", "answer_payload"),
    ('rows = getattr(AnnotationRecord, "answer_payload")', "answer_payload"),
    ("row = select(AnnotationRecord)", "a whole AnnotationRecord"),
    (
        "from app.modules.task.repository.review_list_answers import ReviewListAnswerRepository",
        "ReviewListAnswerRepository",
    ),
    ("from app.modules.task.service.reviewed_answer import reviewed_answer", "reviewed_answer"),
    ("from app.modules.task.repository import ReviewDraftRepository", "ReviewDraftRepository"),
    ("from app.modules.task.models import AnnotationReviewRevision", "AnnotationReviewRevision"),
    ("import app.modules.dataset.service", "the dataset module"),
)


@pytest.mark.parametrize("entry", ENTRIES)
@pytest.mark.parametrize(("line", "found"), WAYS)
def test_every_way_around_is_named_directly_and_behind_a_neutral_name(
    entry: str, line: str, found: str
) -> None:
    """Scenario: 審核清單的越界都被擋下: the file is named, and what it must not use."""
    files = program()
    direct = files | {entry: f"{files[entry]}\n{line}\n"}
    behind = files | {
        entry: f"{files[entry]}\nfrom app.modules.task.service.handy import told\n",
        "service/handy.py": f"{line}\n",
    }

    assert f"{entry}: {found}" in all_problems(direct)
    assert f"service/handy.py: {found}" in all_problems(behind)
