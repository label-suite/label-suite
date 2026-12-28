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
held by the two schema tests of the pages and by the isolation tests.

It follows import statements and does not claim to see an import made at run time or an object
handed in; that no answer gets out is proved by the isolation tests, with real answers.
"""

import ast
from collections.abc import Collection, Mapping
from functools import cache
from pathlib import Path

import pytest

MODULE = Path(__file__).resolve().parents[2] / "app" / "modules" / "task"
TASK = "app.modules.task"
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
RECORD = "AnnotationRecord"


@cache
def _parsed(source: str) -> ast.Module:
    """Return the tree of a source; each test looks at the whole module."""
    return ast.parse(source)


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
    return any(OWN_ANSWER in _said(node) for node in ast.walk(tree) if id(node) not in allowed)


def problems(path: str, source: str) -> list[str]:
    """Return what the file ``path`` of the list reaches for although it must not."""
    tree = _parsed(source)
    said = {name for node in ast.walk(tree) for name in _said(node)}
    allowed = {"answer_payload", "current_record"} if path == ANSWER_DOOR else set()
    found = [f"{path}: answers ({name})" for name in sorted((said & ANSWERS) - allowed)]
    if path != ANSWER_DOOR and _uses_own_answer(path, tree):
        found.append(f"{path}: answers ({OWN_ANSWER})")
    found += [f"{path}: the whole run ({name})" for name in sorted(said & WHOLE_RUN)]
    both = sorted((said & BOTH_GROUPS) | _columns_of_reviewers(tree))
    found += [f"{path}: the reviewers' instructions ({name})" for name in both]
    if _takes_a_whole_record(tree):
        found.append(f"{path}: a whole {RECORD}")
    if path != DATASET_DOOR and any(_imports_dataset(node) for node in ast.walk(tree)):
        found.append(f"{path}: the dataset module")
    return found


def _program() -> dict[str, str]:
    """Return every source of the task module by its path in it."""
    return {path.relative_to(MODULE).as_posix(): path.read_text() for path in MODULE.rglob("*.py")}


def _file_of(module: str, files: Mapping[str, str]) -> str | None:
    """Return the file of a module of the task module, or ``None`` when it is not one."""
    if module != TASK and not module.startswith(f"{TASK}."):
        return None
    path = module.removeprefix(TASK).removeprefix(".").replace(".", "/")
    found = (f"{path}.py", f"{path}/__init__.py" if path else "__init__.py")
    return next((each for each in found if each in files), None)


def _source_of(node: ast.ImportFrom, path: str) -> str:
    """Return the module an import names, a relative one seen from the file ``path``."""
    if node.level == 0:
        return node.module or ""
    package = [*TASK.split("."), *path.split("/")[:-1]]
    parents = package[: len(package) - (node.level - 1)]
    return ".".join([*parents, *([node.module] if node.module else [])])


def _imported(path: str, files: Mapping[str, str], names: Collection[str] | None) -> set[str]:
    """Return the files ``path`` imports; of a package file only those that give ``names``.

    A package passes on names of all its files, and importing one of them reaches one of those.
    """
    reached: set[str] = set()
    passed_on: set[str] = set()
    for node in ast.walk(_parsed(files[path])):
        if isinstance(node, ast.Import):
            reached |= {found for each in node.names if (found := _file_of(each.name, files))}
        if not isinstance(node, ast.ImportFrom):
            continue
        module = _source_of(node, path)
        source = _file_of(module, files)
        taken = [
            each
            for each in node.names
            if names is None or each.name == "*" or (each.asname or each.name) in names
        ]
        if source is None or not taken:
            continue
        passed_on |= {each.asname or each.name for each in taken}
        modules = {each.name for each in taken if _file_of(f"{module}.{each.name}", files)}
        reached |= {str(_file_of(f"{module}.{name}", files)) for name in modules}
        asked = {each.name for each in taken} - modules
        if not asked:
            continue
        if source.endswith("__init__.py"):
            reached |= _imported(source, files, None if "*" in asked else asked)
            if "*" in asked:
                reached.add(source)
        else:
            reached.add(source)
    # A name the package does not pass on is made in the package file itself.
    if names is not None and "*" not in passed_on and set(names) - passed_on:
        reached.add(path)
    return reached


def reachable(files: Mapping[str, str], entries: Collection[str] = ENTRIES) -> set[str]:
    """Return the entries and every file they import, directly or through others."""
    found, waiting = set(entries), list(entries)
    while waiting:
        path = waiting.pop()
        fresh = _imported(path, files, None) - found
        if path == ANSWER_DOOR:
            fresh -= BEHIND_THE_ANSWER_DOOR
        found |= fresh
        waiting += fresh
    return found


def all_problems(files: Mapping[str, str]) -> list[str]:
    """Return what any file behind the two pages reaches for although it must not.

    The models declare the columns, and which of them a file names is checked there.
    """
    return [
        found
        for path in sorted(reachable(files))
        if not path.startswith("models/")
        for found in problems(path, files[path])
    ]


def test_both_pages_reach_for_nothing_they_must_not() -> None:
    """Scenarios: 三種越界都被擋下; 工作區的三種越界都被擋下 (the program as it is)."""
    assert all_problems(_program()) == []


def test_the_files_behind_the_pages_are_found() -> None:
    """The check is worth something: it follows the imports to the last reader."""
    assert reachable(_program()) >= {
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
    files = _program()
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
    files = _program()
    files["service/annotation_workspace.py"] += "\nfrom ..service import *\n"
    files["service/__init__.py"] += "\nquery = select(AnnotationRecord.answer_payload)\n"

    assert "service/__init__.py: answers (answer_payload)" in all_problems(files)


@pytest.mark.parametrize("entry", ["router", "service"])
def test_the_instructions_do_not_come_through_the_settings(entry: str) -> None:
    """The settings' own reader takes group and version from whoever asks, both groups at once."""
    files = _program()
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
    files = _program()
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
