"""The annotation list and workspace never touch answers, a whole run's progress or the dataset.

What an annotator can reach must not be able to hold an answer or somebody else's work (Hard
Rule 6; spec backend-code-boundaries "標記清單的讀取碰不到作答與整個任務的進度" and
"標記工作區的讀取碰不到作答與整個任務的進度"). The check starts from the routes and services of both
pages and follows every import inside the task module, so a new helper is checked however it is
called. None of these files may import what reads answers or counts a whole run, under its own
module or through its package, nor name the column of the answers or take a whole record. The
dataset module is reached through ``service/item_texts.py`` alone. One read may give out an answer:
a question has the caller's own with it, which comes through ``service/own_answer.py`` alone, and
the frame and the left column may not use that either. The responses themselves are
held by the two schema tests of the pages and by the isolation tests. Of the reviews only
``service/answer_lock.py`` may ask, and only for two yes or no (annotation-answer-lock).

It follows import statements and does not claim to see an import made at run time or an object
handed in; that no answer gets out is proved by the isolation tests, with real answers.
"""

import ast
from collections.abc import Mapping

import pytest

from tests.support.reader_reach import (
    MODULE,
    RECORD,
    imports_dataset,
    names_in,
    parsed,
    program,
    reachable,
    takes_a_whole_record,
)

ENTRIES = (
    "router/annotation_guideline.py",
    "router/annotation_list.py",
    "router/annotation_workspace.py",
    "service/annotation_guideline.py",
    "service/annotation_items.py",
    "service/annotation_tasks.py",
    "service/annotation_workspace.py",
)
"""Where the reads of the two pages begin."""

DATASET_DOOR = "service/item_texts.py"
"""The one file that may import the dataset module."""

ANSWER_DOOR = "service/own_answer.py"
"""The one file that may read an answer, and only the caller's own."""

BEHIND_THE_ANSWER_DOOR = frozenset({"service/annotation_work.py", "repository/annotation_work.py"})
"""What reads the answer for it; whoever else imports these is found."""

OWN_ANSWER = "own_answer"
"""The reader behind that door, and the one method that may call it."""
MAY_READ_ITS_OWN = ("service/annotation_workspace.py", "item")

ANSWERS = frozenset(
    {
        "AnnotationWorkRepository",
        "AnswerReader",
        "answer_access",
        "answer_payload",
        "current_record",
    }
)
WHOLE_RUN = frozenset(
    {
        "annotation_progress",
        "run_progress",
        "run_progress_reader",
        "RunProgressReader",
        "RunProgressRepository",
        "running_run",
        "slot_counts",
    }
)
BOTH_GROUPS = frozenset({"TaskSectionRepository", "find_guideline"})
"""What reads the instructions for annotators and for reviewers together."""
REVIEW = frozenset(
    {
        "answer_diff.py",
        "answer_excerpt.py",
        "answer_names.py",
        "answer_statistics.py",
        "answer_tones.py",
        "decision_payload.py",
        "dispute_items.py",
        "final_answer.py",
        "name_search.py",
        "repository/arbitration_rules.py",
        "repository/review_drafts.py",
        "repository/review_guidelines.py",
        "repository/review_list_answers.py",
        "repository/review_revisions.py",
        "repository/review_viewers.py",
        "repository/reviewer_search.py",
        "repository/reviewer_share.py",
        "repository/rulings.py",
        "repository/unsubmitted_items.py",
        "review_branch.py",
        "review_entities.py",
        "review_outcome.py",
        "review_summary_rules.py",
        "router/arbitration.py",
        "router/review_list.py",
        "router/review_summary.py",
        "router/review_workspace.py",
        "schemas/arbitration.py",
        "schemas/review_list.py",
        "schemas/review_submission.py",
        "schemas/review_summary.py",
        "schemas/review_workspace.py",
        "service/arbitration.py",
        "service/ruling_data.py",
        "service/ruling_writer.py",
        "service/unit_rulings.py",
        "service/review_actionable.py",
        "service/review_drafts.py",
        "service/review_events.py",
        "service/review_guideline.py",
        "service/review_list.py",
        "service/review_list_answers.py",
        "service/review_list_search.py",
        "service/review_problems.py",
        "service/review_submission.py",
        "service/review_summary.py",
        "service/review_unit_reader.py",
        "service/review_viewer.py",
        "service/review_workspace.py",
        "service/reviewed_answer.py",
        "service/sent_review.py",
    }
)
"""A reviewer's side of both pages, which has files of its own so that nothing here uses it."""

FACTS = "service/review_facts.py"
"""What the rest of the program may ask about a review."""
BEHIND_THE_FACTS = frozenset(
    {"repository/arbitration_rules.py", "repository/review_viewers.py", "review_branch.py"}
)
"""Who arbitrates, which the history asks for a viewer who acts as a reviewer."""
MAY_ASK: Mapping[str, frozenset[str]] = {
    "service/answer_lock.py": frozenset({"review_lock"}),
    "service/history_reader.py": frozenset({"RecordedStandings"}),
}
"""Who here may ask, and for what. The first says why the caller's own answer cannot be changed
and gets two yes or no; the second is for a viewer who acts as a reviewer."""


def _columns_of_reviewers(tree: ast.Module) -> set[str]:
    """Return the columns of the reviewers' instructions that are read from the table.

    The settings' own fields have the same names, and naming one of those reads nothing.
    """
    return {
        node.attr
        for node in ast.walk(tree)
        if isinstance(node, ast.Attribute)
        and node.attr.startswith("reviewer_guideline")
        and isinstance(node.value, ast.Name)
        and node.value.id == "TaskGuidelineVersion"
    }


def _uses_own_answer(path: str, tree: ast.Module) -> bool:
    """Whether the caller's own answer is read elsewhere than with a question."""
    file, method = MAY_READ_ITS_OWN
    allowed: set[int] = set()
    if path == file:
        for node in ast.walk(tree):
            is_method = isinstance(node, ast.AsyncFunctionDef) and node.name == method
            if is_method or isinstance(node, ast.ImportFrom):
                allowed |= {id(each) for each in ast.walk(node)}
    return any(OWN_ANSWER in names_in(node) for node in ast.walk(tree) if id(node) not in allowed)


def _facts(files: Mapping[str, str]) -> frozenset[str]:
    """Return the names ``FACTS`` gives out, and its own as a module."""
    kinds = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
    made = {node.name for node in parsed(files[FACTS]).body if isinstance(node, kinds)}
    return frozenset(name for name in made if not name.startswith("_"))


def _asks_too_much(path: str, source: str, facts: frozenset[str]) -> list[str]:
    """Return what a file asks about a review although it must not."""
    said = {name for node in ast.walk(parsed(source)) for name in names_in(node)}
    asked = said & facts
    if path not in MAY_ASK and "review_facts" in said:
        asked = asked | {"review_facts"}
    return [f"{path}: the review ({name})" for name in sorted(asked - MAY_ASK.get(path, set()))]


def problems(path: str, source: str) -> list[str]:
    """Return what the file ``path`` of the list reaches for although it must not."""
    tree = parsed(source)
    said = {name for node in ast.walk(tree) for name in names_in(node)}
    allowed = {"answer_payload", "current_record"} if path == ANSWER_DOOR else set()
    found = [f"{path}: answers ({name})" for name in sorted((said & ANSWERS) - allowed)]
    if path != ANSWER_DOOR and _uses_own_answer(path, tree):
        found.append(f"{path}: answers ({OWN_ANSWER})")
    found += [f"{path}: the whole run ({name})" for name in sorted(said & WHOLE_RUN)]
    both = sorted((said & BOTH_GROUPS) | _columns_of_reviewers(tree))
    found += [f"{path}: the reviewers' instructions ({name})" for name in both]
    if takes_a_whole_record(tree):
        found.append(f"{path}: a whole {RECORD}")
    if path != DATASET_DOOR and any(imports_dataset(node) for node in ast.walk(tree)):
        found.append(f"{path}: the dataset module")
    return found


def _reached(files: Mapping[str, str]) -> set[str]:
    doors = {ANSWER_DOOR: BEHIND_THE_ANSWER_DOOR, FACTS: BEHIND_THE_FACTS}
    return reachable(files, ENTRIES, doors)


def all_problems(files: Mapping[str, str]) -> list[str]:
    """Return what any file behind the two pages reaches for although it must not.

    The models declare the columns, and which of them a file names is checked there.
    """
    reached, facts = _reached(files), _facts(files)
    found = [f"{path}: the review" for path in sorted(reached & REVIEW)]
    for path in sorted(reached - {FACTS}):
        found += _asks_too_much(path, files[path], facts)
    return found + [
        problem
        for path in sorted(reached)
        if not path.startswith("models/")
        for problem in problems(path, files[path])
    ]


def test_both_pages_reach_for_nothing_they_must_not() -> None:
    """Scenarios: 三種越界都被擋下; 工作區的三種越界都被擋下 (the program as it is)."""
    assert all_problems(program()) == []


def test_the_lock_of_an_answer_is_reached_and_asks_for_two_facts() -> None:
    """The exception is worth something: it is behind the read of a question and used there."""
    files = program()

    assert _reached(files) >= {"service/answer_lock.py", FACTS}
    assert _facts(files) >= {"find_unit", "lock_unit", "review_lock"}
    assert "review_lock" in files["service/answer_lock.py"]


@pytest.mark.parametrize(
    ("path", "line"),
    [
        ("service/answer_lock.py", "from app.modules.task.service.review_facts import {name}"),
        ("service/answer_lock.py", "told = review_facts.{name}"),
        ("service/own_answer.py", "from app.modules.task.service.review_facts import {name}"),
        ("service/annotation_items.py", "from app.modules.task.service import {name} as told"),
    ],
)
def test_the_lock_of_an_answer_gets_two_facts_and_no_more(path: str, line: str) -> None:
    """Scenario: 標記員的讀取只問得到兩個是非: any other function of the same file."""
    names = ("find_unit", "lock_unit", "lock_for_review", "RecordedStandings")
    files = program()
    files[path] += "".join(f"\n{line.format(name=name)}\n" for name in names)

    assert {f"{path}: the review ({name})" for name in names} <= set(all_problems(files))


def test_what_a_reviewer_sent_is_found_two_files_away() -> None:
    """Scenario: 讀送出過的審核內容只有兩處, a read of an annotator through a neutral name."""
    files = program()
    files["service/annotation_items.py"] += "\nfrom app.modules.task.service.handy import x\n"
    files["service/handy.py"] = (
        "from app.modules.task.repository.review_revisions import ReviewRevisionRepository\n"
    )

    assert "repository/review_revisions.py: the review" in all_problems(files)


@pytest.mark.parametrize("behind", sorted(BEHIND_THE_FACTS))
def test_who_arbitrates_is_asked_through_the_facts_alone(behind: str) -> None:
    """The door is one file wide: any other file of the pages that opens these is found."""
    files, module = program(), behind.removesuffix(".py").replace("/", ".")
    files["service/annotation_items.py"] += f"\nimport app.modules.task.{module}\n"

    assert f"{behind}: the review" in all_problems(files)


def test_nothing_else_asks_whether_an_answer_was_reviewed() -> None:
    """Scenario: 標記員的讀取只問得到兩個是非: the two facts in the frame."""
    files, frame = program(), "service/annotation_workspace.py"
    files[frame] += "\nfrom app.modules.task.service.review_facts import review_lock as told\n"

    assert f"{frame}: the review (review_lock)" in all_problems(files)


def test_the_files_behind_the_pages_are_found() -> None:
    """The check is worth something: it follows the imports to the last reader."""
    assert _reached(program()) >= {
        "annotator_work_rules.py",
        "item_fields.py",
        "item_summary.py",
        "item_turns.py",
        "repository/annotation_tasks.py",
        "repository/guideline_confirmations.py",
        "repository/annotation_workspace.py",
        "repository/annotator_share.py",
        "repository/slot_states.py",
        "router/common.py",
        "service/annotator_work.py",
        "service/guideline_files.py",
        "service/item_texts.py",
        "service/own_answer.py",
    }


@pytest.mark.parametrize(
    "imported",
    [
        "from app.modules.task.service.handy import fetch",
        "from app.modules.task.service import fetch",
        "from app.modules.task.service import handy",
        "import app.modules.task.service.handy",
        "from app.modules.task.service import *",
        "from ..service.handy import fetch",
        "from ..service import handy",
        "from .. import service\nfrom ..service import fetch as neutral",
    ],
)
@pytest.mark.parametrize("entry", ENTRIES)
def test_an_answer_read_by_a_helper_of_a_helper_is_found(entry: str, imported: str) -> None:
    """Scenario: 工作區的三種越界都被擋下, under a neutral name and two files away."""
    files = program()
    files[entry] += f"\n{imported}\n"
    files["service/__init__.py"] += "\nfrom app.modules.task.service.handy import fetch\n"
    files["service/handy.py"] = "from app.modules.task.service.deeper import fetch\n"
    files["service/deeper.py"] = """\
from app.modules.task.repository import AnnotationWorkRepository


async def fetch(db, task_id, run_id, slot_id, member_id):
    return await AnnotationWorkRepository(db).current_record(task_id, run_id, slot_id, member_id)
"""

    told = all_problems(files)

    assert "service/deeper.py: answers (current_record)" in told


def test_a_star_brings_the_code_of_the_package_file_too() -> None:
    files = program()
    files["service/annotation_workspace.py"] += "\nfrom ..service import *\n"
    files["service/__init__.py"] += "\nquery = select(AnnotationRecord.answer_payload)\n"

    assert "service/__init__.py: answers (answer_payload)" in all_problems(files)


@pytest.mark.parametrize("entry", ["router", "service"])
def test_the_instructions_do_not_come_through_the_settings(entry: str) -> None:
    """The settings' own reader takes group and version from whoever asks, both groups at once."""
    files = program()
    files[f"{entry}/annotation_guideline.py"] += (
        "\nfrom app.modules.task.service import TaskGuidelineUpdateService\n"
    )

    told = all_problems(files)

    assert "service/guideline_update.py: the reviewers' instructions (find_guideline)" in told


@pytest.mark.parametrize(
    ("line", "found"),
    [
        ("from app.modules.task.service.answer_access import open_answers", "answers"),
        ("from app.modules.task.service import AnswerReader", "answers"),
        ("query = select(AnnotationRecord.answer_payload)", "answers"),
        ("query = select(AnnotationRecord)", "a whole AnnotationRecord"),
        ("row = await db.get(AnnotationRecord, record_id)", "a whole AnnotationRecord"),
        ("from app.modules.task.service.run_progress_reader import running_run", "the whole run"),
        ("from app.modules.task.repository import RunProgressRepository", "the whole run"),
        ("counts = await repository.slot_counts(task_id, run_id)", "the whole run"),
        ("from app.modules.dataset.service import public_values", "the dataset module"),
        ("import app.modules.dataset.service as dataset_service", "the dataset module"),
        ("text = TaskGuidelineVersion.reviewer_guideline_text", "the reviewers' instructions"),
        ("found = await sections.find_guideline(task_id, 1)", "the reviewers' instructions"),
        ("from app.modules import dataset", "the dataset module"),
    ],
)
def test_every_way_out_is_found_and_named(line: str, found: str) -> None:
    """Scenario: 三種越界都被擋下: with the file and what it must not use."""
    path = "service/annotation_items.py"

    told = problems(path, f"{line}\n")

    assert told
    assert all(each.startswith(f"{path}: {found}") for each in told)


@pytest.mark.parametrize(
    ("line", "found"),
    [
        ("from app.modules.task.service.answer_access import open_answers", "answers"),
        ("from app.modules.task.service import RunProgressReader", "the whole run"),
        ("from app.modules.dataset.service import public_values", "the dataset module"),
    ],
)
@pytest.mark.parametrize("path", [path for path in ENTRIES if "workspace" in path])
def test_the_workspace_is_held_to_the_same(path: str, line: str, found: str) -> None:
    """Scenario: 工作區的三種越界都被擋下: added to each of its files as it is."""
    source = (MODULE / path).read_text()

    told = problems(path, f"{source}\n{line}\n")

    assert told
    assert all(each.startswith(f"{path}: {found}") for each in told)


def test_the_door_to_the_dataset_is_the_only_one() -> None:
    line = "import app.modules.dataset.service as dataset_service\n"

    assert problems(DATASET_DOOR, line) == []


@pytest.mark.parametrize(
    ("path", "line"),
    [
        (
            "service/annotation_workspace.py",
            "async def item(self): return select(AnnotationRecord.answer_payload)",
        ),
        ("service/annotation_workspace.py", "async def items(self): return await own_answer(db)"),
        ("service/annotation_workspace.py", "async def open(self): return await own_answer(db)"),
        (
            "service/annotation_items.py",
            "from app.modules.task.service.own_answer import own_answer",
        ),
        ("service/annotation_items.py", "from app.modules.task.service import own_answer as told"),
        (ANSWER_DOOR, "rows = AnnotationWorkRepository(db)"),
        (ANSWER_DOOR, "from app.modules.task.service.answer_access import open_answers"),
    ],
)
def test_an_own_answer_is_read_in_one_place_only(path: str, line: str) -> None:
    """Scenario: 讀自己的作答只有一處."""
    source = (MODULE / path).read_text()

    assert problems(path, source) == []
    [told] = problems(path, f"{source}\n{line}\n")
    assert told.startswith(f"{path}: answers")


@pytest.mark.parametrize("behind", sorted(BEHIND_THE_ANSWER_DOOR))
def test_what_is_behind_the_answer_door_is_found_by_any_other_way(behind: str) -> None:
    files = program()
    module = behind.removesuffix(".py").replace("/", ".")
    files["service/item_texts.py"] += f"\nfrom app.modules.task.{module} import anything\n"

    assert any(each.startswith(f"{behind}: answers") for each in all_problems(files))


def test_columns_and_the_join_are_allowed() -> None:
    source = """\
query = select(AnnotationRecord.submitted_at).outerjoin(
    AnnotationRecord, AnnotationRecord.assignment_id == slot.id
)
"""

    assert problems("repository/annotator_share.py", source) == []


@pytest.mark.parametrize(
    ("entry", "used"),
    [
        *(("service/annotation_workspace.py", used) for used in sorted(REVIEW)),
        *((entry, "service/reviewed_answer.py") for entry in ENTRIES),
    ],
)
def test_nothing_of_the_review_is_used(entry: str, used: str) -> None:
    """標記員的讀取也不得用到審核的程式, whichever file of it and by a neutral name in between."""
    files = program()
    assert used in files
    module = used.removesuffix(".py").replace("/", ".")
    files[entry] += "\nfrom app.modules.task.service.handy import told\n"
    files["service/handy.py"] = f"from app.modules.task.{module} import anything as told\n"

    assert f"{used}: the review" in all_problems(files)
