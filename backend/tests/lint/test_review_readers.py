"""The review reads the answer under review in one place, and nothing else that is closed to it.

Covers "標記工作區的讀取碰不到作答與整個任務的進度" of the spec backend-code-boundaries (V11, D10).
It starts from the routes and services of a reviewer's side of the workspace and follows every
import. An answer comes through ``service/reviewed_answer.py`` alone and is only asked for with one
unit; a reviewer's own draft is only used with one unit, when it is saved and when a review is sent;
what anybody has sent of a review comes through its repository alone and is only used when one is
sent, in ``service/sent_review.py`` and to work out what is in dispute; how somebody ruled on that
comes through a repository of its own and is only used to rule and to show what became of it; an
annotator's own rows are never written; and the dataset is reached through
``service/item_texts.py`` alone.
"""

import ast
from collections.abc import Callable, Mapping

import pytest

from tests.lint import test_annotation_list_readers as annotation_list
from tests.lint import test_review_list_readers as review_list
from tests.support.reader_reach import (
    imports_dataset,
    names_in,
    parsed,
    program,
    reachable,
    takes_a_whole_record,
)

ENTRIES = (
    "router/arbitration.py",
    "router/review_workspace.py",
    "service/arbitration.py",
    "router/exceptions.py",
    "router/leader_rulings.py",
    "service/exception_items.py",
    "service/exception_resolution.py",
    "service/final_exceptions.py",
    "service/leader_rulings.py",
    "service/review_drafts.py",
    "service/review_guideline.py",
    "service/review_submission.py",
    "service/review_viewer.py",
    "service/review_workspace.py",
)
"""Where a reviewer's reads and writes begin."""

COLUMN, ONE_UNIT, SAVE, SEND = (
    "service/review_workspace.py",
    "service/review_unit_reader.py",
    "service/review_drafts.py",
    "service/review_submission.py",
)
RULE, WRITE_RULING, DISPUTED = (
    "service/arbitration.py",
    "service/ruling_writer.py",
    "service/unit_rulings.py",
)
"""Who sends a ruling, writes it and works out what is in dispute."""
RESOLVE = "service/exception_resolution.py"
"""Who resolves what was left to the project leader."""
LEADS, POOL = "service/leader_rulings.py", "service/final_exceptions.py"
"""Who rules where no arbiter can, and who lists what was left with why."""
WAITS, ITS_RULE = "repository/leader_rulings.py", "repository/arbitration_rules.py"
"""The one list of what a project leader can rule on, and the one place that says when."""
STANDS = "service/review_facts.py"
"""Who tells the history whether a unit waits for him."""
FRAME = "service/review_viewer.py"
"""Who the caller is, which the frame is made of."""
ANSWER_DOOR = "service/reviewed_answer.py"
"""The one file that may read an answer, and only one that was submitted."""
DOORS: Mapping[str, frozenset[str]] = {
    ANSWER_DOOR: frozenset({"repository/annotation_work.py"}),
    # For the last activity of the reviewer; ``MAY_USE`` keeps it from writing an answer.
    SEND: frozenset({"repository/annotation_writes.py"}),
    RULE: frozenset({"repository/annotation_writes.py"}),
    RESOLVE: frozenset({"repository/annotation_writes.py"}),
    LEADS: frozenset({"repository/annotation_writes.py"}),
    # Adds events, and reads none back.
    "service/history_writer.py": frozenset({"repository/history.py"}),
    # Decides what somebody may see of an event before it reads any.
    "service/history_reader.py": frozenset({"repository/history.py"}),
}
"""Who may import a file that reads or writes what is closed to everybody else."""
SENT, SHOWN = "repository/review_revisions.py", "service/sent_review.py"
"""The one file that may name the reviews that were sent, and who shows somebody his own."""
RULINGS = "repository/rulings.py"
"""The one file that may name the final answers, and that gives out the votes."""
RESOLUTIONS, OPEN = "repository/resolutions.py", "repository/exceptions.py"
"""The one file that may name what a project leader decided, and the list of what is left to him.
Both look at votes, one to compare them with the unit and the other to list them."""
DATASET_DOOR = "service/item_texts.py"

MAY_USE: Mapping[str, frozenset[str]] = {
    # The door itself, and the one that shows what comes through it.
    "AnnotationWorkRepository": frozenset({ANSWER_DOOR}),
    "submitted_record": frozenset({ANSWER_DOOR}),
    "submitted_payloads": frozenset({ANSWER_DOOR}),
    "reviewed_answers": frozenset({DISPUTED}),
    "reviewed_answer": frozenset({ONE_UNIT, SEND, DISPUTED}),
    "answer_payload": frozenset({ONE_UNIT, SEND, DISPUTED}),
    "ReviewDraftRepository": frozenset({ONE_UNIT, SAVE, SEND}),
    "AnnotationWriteRepository": frozenset({SEND, RULE, RESOLVE, LEADS}),
    # What was sent of a review.
    "AnnotationReviewRevision": frozenset({SENT}),
    "review_revisions": frozenset({SENT, SEND, SHOWN, DISPUTED, WAITS}),
    "ReviewRevisionRepository": frozenset({SENT, SEND, SHOWN, DISPUTED}),
    # How somebody ruled, and what a unit ended with.
    "AnnotationArbitrationVote": frozenset({RULINGS, RESOLUTIONS, OPEN}),
    "AnnotationFinalAnswer": frozenset({RULINGS}),
    "RulingRepository": frozenset(
        {RULINGS, RULE, WRITE_RULING, RESOLVE, DISPUTED, SHOWN, LEADS, POOL}
    ),
    # Where a project leader rules, and how it is known that he can.
    "open_to_leader": frozenset({ITS_RULE, WAITS}),
    "open_among": frozenset({ITS_RULE, LEADS, STANDS}),
    "LeaderRulingRepository": frozenset({WAITS, LEADS}),
    # What a project leader decided of what was left to him.
    "AnnotationExceptionResolution": frozenset({RESOLUTIONS}),
    "ResolutionRepository": frozenset({RESOLUTIONS, RESOLVE, DISPUTED, SHOWN}),
    # Nobody: an annotator's own way to his answer and the writes of it, and the ways of the scoring
    # and of the history.
    "write_record": frozenset(),
    "current_record": frozenset(),
    "own_answer": frozenset(),
    "AnswerReader": frozenset(),
    "answer_access": frozenset(),
    "AnnotationHistoryEvent": frozenset(),
}
"""Which files may use a name that leads to an answer, a decision or a review."""


def problems(path: str, source: str) -> list[str]:
    """Return what the file ``path`` of the review reaches for although it must not."""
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


def _reached(files: Mapping[str, str]) -> set[str]:
    return reachable(files, ENTRIES, DOORS)


def _is_checked(path: str) -> bool:
    """Whether a file is code that reads: models declare and a package file only passes on."""
    return not path.startswith("models/") and not path.endswith("__init__.py")


def all_problems(files: Mapping[str, str]) -> list[str]:
    """Return what any file behind the reviewer's side reaches for although it must not."""
    return [
        found
        for path in sorted(_reached(files))
        if _is_checked(path)
        for found in problems(path, files[path])
    ]


def test_the_review_reaches_for_nothing_it_must_not() -> None:
    """Scenario: 審核讀受審的答案只有一處, the program as it is."""
    assert all_problems(program()) == []


def test_the_files_behind_the_review_are_found() -> None:
    """The check is worth something: it follows the imports to the last reader."""
    assert _reached(program()) >= {
        ANSWER_DOOR,
        DATASET_DOOR,
        ONE_UNIT,
        "answer_diff.py",
        "decision_payload.py",
        "repository/review_drafts.py",
        "repository/review_guidelines.py",
        "repository/review_units.py",
        "repository/review_viewers.py",
        "repository/reviewer_share.py",
        "repository/search_texts.py",
        "review_branch.py",
        "review_entities.py",
        "name_search.py",
        "service/member_directory.py",
        "service/review_facts.py",
        "service/workspace_parts.py",
    }


@pytest.mark.parametrize(
    ("path", "line", "found"),
    [
        (
            COLUMN,
            "async def units(self): return select(AnnotationRecord.answer_payload)",
            f"{COLUMN}: answer_payload",
        ),
        (COLUMN, "from .reviewed_answer import reviewed_answer", f"{COLUMN}: reviewed_answer"),
        (
            SAVE,
            "from app.modules.task.models import AnnotationReviewRevision",
            f"{SAVE}: AnnotationReviewRevision",
        ),
        (
            COLUMN,
            "from app.modules.task.repository import ReviewDraftRepository as Kept",
            f"{COLUMN}: ReviewDraftRepository",
        ),
        (ONE_UNIT, "rows = AnnotationWorkRepository(db)", f"{ONE_UNIT}: AnnotationWorkRepository"),
        (ONE_UNIT, "row = select(AnnotationRecord)", f"{ONE_UNIT}: a whole AnnotationRecord"),
        (ONE_UNIT, "import app.modules.dataset.service", f"{ONE_UNIT}: the dataset module"),
    ],
)
def test_every_way_around_is_named(path: str, line: str, found: str) -> None:
    """Scenario: 審核讀受審的答案只有一處: the file is named, and what it must not use."""
    files = program()
    files[path] += f"\n{line}\n"

    assert all_problems(files) == [found]


@pytest.mark.parametrize("path", [COLUMN, FRAME, SAVE], ids=["the column", "the frame", "saving"])
@pytest.mark.parametrize("behind", [False, True], ids=["itself", "through a neutral file"])
def test_what_was_sent_is_read_in_two_places(path: str, behind: bool) -> None:
    """Scenario: 讀送出過的審核內容只有兩處. That of an annotator's read is in
    ``test_annotation_list_readers.py``."""
    line = "from app.modules.task.repository.review_revisions import ReviewRevisionRepository\n"
    files, reads = program(), "service/handy.py" if behind else path
    if behind:
        files[path] += "\nfrom app.modules.task.service.handy import last\n"
    files[reads] = f"{files.get(reads, '')}\n{line}"

    assert set(all_problems(files)) == {
        f"{reads}: ReviewRevisionRepository",
        f"{reads}: review_revisions",
    }


CLOSED_TO: Mapping[str, tuple[str, Callable[[Mapping[str, str]], list[str]]]] = {
    "the column": (COLUMN, all_problems),
    "the frame": (FRAME, all_problems),
    "saving": (SAVE, all_problems),
    "the list": (review_list.LIST, review_list.all_problems),
    "an annotator's read": ("service/annotation_items.py", annotation_list.all_problems),
}
"""Where nobody may read a ruling or a resolution, and the check that covers it."""


@pytest.mark.parametrize("where", CLOSED_TO)
@pytest.mark.parametrize("behind", [False, True], ids=["itself", "through a neutral file"])
@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.repository.rulings import RulingRepository",
        "from app.modules.task.models.rulings import AnnotationFinalAnswer",
        "from app.modules.task.models.rulings import AnnotationArbitrationVote",
    ],
    ids=["the way", "the final answers", "the votes"],
)
def test_a_ruling_is_read_only_where_it_is_listed(where: str, behind: bool, line: str) -> None:
    """Scenario: 讀票與最後的答案只有列出的地方. The program as it is passes all three checks."""
    path, check = CLOSED_TO[where]
    files, reads = program(), "service/handy.py" if behind else path
    if behind:
        files[path] += "\nfrom app.modules.task.service.handy import last\n"
    files[reads] = f"{files.get(reads, '')}\n{line}\n"

    told = check(files)

    name = line.rpartition(" ")[2]
    ways = (f"{reads}: {name}", f"{reads}: answers ({name})", "repository/rulings.py: the review")
    assert set(ways) & set(told)
    assert check(program()) == []


@pytest.mark.parametrize("where", CLOSED_TO)
@pytest.mark.parametrize("behind", [False, True], ids=["itself", "through a neutral file"])
@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.repository.resolutions import ResolutionRepository",
        "from app.modules.task.models.exceptions import AnnotationExceptionResolution",
    ],
    ids=["the way", "the resolutions"],
)
def test_a_resolution_is_read_only_where_it_is_listed(where: str, behind: bool, line: str) -> None:
    """Scenario: 讀例外收尾只有列出的地方."""
    path, check = CLOSED_TO[where]
    files, reads = program(), "service/handy.py" if behind else path
    if behind:
        files[path] += "\nfrom app.modules.task.service.handy import last\n"
    files[reads] = f"{files.get(reads, '')}\n{line}\n"

    told = check(files)

    name = line.rpartition(" ")[2]
    ways = (f"{reads}: {name}", f"{reads}: answers ({name})")
    assert {*ways, "repository/resolutions.py: the review"} & set(told)
    assert check(program()) == []


def test_the_leaders_reads_go_through_the_same_doors() -> None:
    """Scenario: 讀例外收尾只有列出的地方, the other way round: showing somebody an exception reads
    no annotator's record on its own."""
    files, shows = program(), "service/exception_items.py"
    files[shows] += "\nfrom app.modules.task.models import AnnotationRecord\n"
    files[shows] += "row = select(AnnotationRecord.answer_payload)\n"

    assert all_problems(files) == [f"{shows}: answer_payload"]


@pytest.mark.parametrize("path", [COLUMN, FRAME, SAVE, "service/exception_items.py"])
@pytest.mark.parametrize("behind", [False, True], ids=["itself", "through a neutral file"])
@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.repository.leader_rulings import LeaderRulingRepository",
        "from app.modules.task.repository.arbitration_rules import open_to_leader",
        "from app.modules.task.repository.arbitration_rules import open_among",
    ],
    ids=["the list", "the rule", "some units"],
)
def test_what_a_leader_rules_on_is_asked_where_it_is_listed(
    path: str, behind: bool, line: str
) -> None:
    """Scenario: 專案負責人的裁定只經列出的地方: nobody else reads which units wait for him, and
    no other file says when they do."""
    files, reads = program(), "service/handy.py" if behind else path
    if behind:
        files[path] += "\nfrom app.modules.task.service.handy import last\n"
    files[reads] = f"{files.get(reads, '')}\n{line}\n"

    assert all_problems(files) == [f"{reads}: {line.rpartition(' ')[2]}"]


def test_a_leaders_reads_and_writes_go_through_the_same_doors() -> None:
    """The same scenario: neither the list, the pool nor the ruling reads an annotator's record or
    a review on its own."""
    for path in (LEADS, POOL):
        files = program()
        files[path] += "\nrow = select(AnnotationRecord.answer_payload)\n"
        files[path] += "from app.modules.task.repository.review_revisions import SentRevision\n"

        assert all_problems(files) == [
            f"{path}: answer_payload",
            f"{path}: review_revisions",
        ]


def test_protected_data_read_by_a_neutral_helper_is_found() -> None:
    """Scenario: 審核讀受審的答案只有一處, two files away."""
    files = program()
    files["service/review_viewer.py"] += "\nfrom app.modules.task.service import fetch\n"
    files["service/__init__.py"] += "\nfrom app.modules.task.service.handy import fetch\n"
    files["service/handy.py"] = "from app.modules.task.service.deeper import fetch\n"
    files["service/deeper.py"] = "from app.modules.dataset.repository import private_items\n"

    assert all_problems(files) == ["service/deeper.py: the dataset module"]


def test_what_is_behind_the_answer_door_is_found_by_any_other_way() -> None:
    files = program()
    files[DATASET_DOOR] += "\nfrom app.modules.task.repository.annotation_work import anything\n"

    assert "repository/annotation_work.py: answer_payload" in all_problems(files)
