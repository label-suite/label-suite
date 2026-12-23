"""The annotation list never touches answers, the progress of a whole run or the dataset.

What an annotator can reach must not be able to hold an answer or somebody else's work (Hard
Rule 6; spec backend-code-boundaries "標記清單的讀取碰不到作答與整個任務的進度"). The check reads
the files of the list with ``ast``: they may not import what reads answers or counts a whole run,
under its own module or through its package, nor name the column of the answers or take a whole
record. The dataset module is reached through ``service/item_texts.py`` alone. The responses
themselves are held by ``test_annotation_list_schemas.py`` and the isolation tests.
"""

import ast
from pathlib import Path

import pytest

MODULE = Path(__file__).resolve().parents[2] / "app" / "modules" / "task"
READERS = (
    "annotator_work_rules.py",
    "item_summary.py",
    "repository/annotation_tasks.py",
    "repository/annotator_share.py",
    "repository/slot_states.py",
    "router/annotation_list.py",
    "service/annotation_items.py",
    "service/annotation_tasks.py",
    "service/annotator_work.py",
    "service/item_texts.py",
)
"""Every file of the annotation list and of the annotator's numbers."""

DATASET_DOOR = "service/item_texts.py"
"""The one file that may import the dataset module."""

ANSWERS = frozenset({"answer_access", "AnswerReader", "answer_payload", "current_record"})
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
RECORD = "AnnotationRecord"


def _said(node: ast.AST) -> set[str]:
    """Return the names a node imports or uses; a module by each of its parts."""
    if isinstance(node, ast.ImportFrom):
        named = {part for alias in node.names for part in alias.name.split(".")}
        return named | set((node.module or "").split("."))
    if isinstance(node, ast.Import):
        return {part for alias in node.names for part in alias.name.split(".")}
    if isinstance(node, ast.Attribute):
        return {node.attr}
    if isinstance(node, ast.Name):
        return {node.id}
    return set()


def _imports_dataset(node: ast.AST) -> bool:
    if isinstance(node, ast.ImportFrom):
        module = node.module or ""
        whole = {f"{module}.{alias.name}" for alias in node.names} | {module}
    elif isinstance(node, ast.Import):
        whole = {alias.name for alias in node.names}
    else:
        return False
    return any(name.startswith("app.modules.dataset") for name in whole)


def _takes_a_whole_record(tree: ast.Module) -> bool:
    """Whether the record's model is used otherwise than for one of its columns."""
    columns = {id(node.value) for node in ast.walk(tree) if isinstance(node, ast.Attribute)}
    joined = {
        id(argument)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in ("join", "outerjoin")
        for argument in node.args
    }
    return any(
        isinstance(node, ast.Name) and node.id == RECORD and id(node) not in columns | joined
        for node in ast.walk(tree)
    )


def problems(path: str, source: str) -> list[str]:
    """Return what the file ``path`` of the list reaches for although it must not."""
    tree = ast.parse(source)
    said = {name for node in ast.walk(tree) for name in _said(node)}
    found = [f"{path}: answers ({name})" for name in sorted(said & ANSWERS)]
    found += [f"{path}: the whole run ({name})" for name in sorted(said & WHOLE_RUN)]
    if _takes_a_whole_record(tree):
        found.append(f"{path}: a whole {RECORD}")
    if path != DATASET_DOOR and any(_imports_dataset(node) for node in ast.walk(tree)):
        found.append(f"{path}: the dataset module")
    return found


def test_the_list_reaches_for_nothing_it_must_not() -> None:
    """Scenario: 三種越界都被擋下 (the program as it is)."""
    assert [
        problem for path in READERS for problem in problems(path, (MODULE / path).read_text())
    ] == []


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
        ("from app.modules import dataset", "the dataset module"),
    ],
)
def test_every_way_out_is_found_and_named(line: str, found: str) -> None:
    """Scenario: 三種越界都被擋下: with the file and what it must not use."""
    path = "service/annotation_items.py"

    told = problems(path, f"{line}\n")

    assert told
    assert all(each.startswith(f"{path}: {found}") for each in told)


def test_the_door_to_the_dataset_is_the_only_one() -> None:
    line = "import app.modules.dataset.service as dataset_service\n"

    assert problems(DATASET_DOOR, line) == []


def test_columns_and_the_join_are_allowed() -> None:
    source = """\
query = select(AnnotationRecord.submitted_at).outerjoin(
    AnnotationRecord, AnnotationRecord.assignment_id == slot.id
)
"""

    assert problems("repository/annotator_share.py", source) == []
