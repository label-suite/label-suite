"""The annotation history has one entrance and one exit (annotation-history D3).

Covers the spec ``annotation-history`` requirement "歷程只有一個寫入入口與一個讀取出口". Whoever
read the table on his own, made up a viewer or brought his own review standings would decide
for himself what somebody may see, and the first who is too generous shows an annotator another
person's work. The rules are in ``tests/support/history_access_check.py``.
"""

import ast
from pathlib import Path

import pytest

from tests.support.history_access_check import Violation, history_violations

APP = Path(__file__).resolve().parents[2] / "app"
ENDPOINT = "modules/task/service/annotation_items.py"


def _rules(source: str, path: str = ENDPOINT) -> list[tuple[int, str]]:
    return [(found.line, found.rule) for found in history_violations(path, source)]


def test_the_application_goes_through_the_entrances() -> None:
    """現有的程式全部通過."""
    found = [
        violation
        for path in sorted(APP.rglob("*.py"))
        for violation in history_violations(
            path.relative_to(APP).as_posix(), path.read_text("utf-8")
        )
    ]

    assert found == [], "read the history with HistoryReader and write it with record_history"


def test_the_check_sees_the_entrances_themselves() -> None:
    """Moved elsewhere, each of them breaks a rule: the check does not pass for want of code."""
    task = APP / "modules" / "task"
    expected = {
        "repository/history.py": "table",
        "service/history_writer.py": "repository",
        "service/history_reader.py": "viewer",
        "models/history_events.py": "table",
    }

    for name, rule in expected.items():
        assert rule in {r for _, r in _rules((task / name).read_text("utf-8"))}, name


@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.models import AnnotationHistoryEvent",
        "from app.modules.task.models import AnnotationHistoryEvent as Event",
        "query = select(models.AnnotationHistoryEvent.reason)",
        "rows = db.execute(text('SELECT * FROM annotation_history_event'))",
        "name = f'annotation_history_event{suffix}'",
    ],
)
def test_reading_the_table_is_found(line: str) -> None:
    assert _rules(f"import os\n{line}\n") == [(2, "table")]


@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.task.repository.history import HistoryRepository",
        "from app.modules.task.repository.history import UnitRow",
        "from app.modules.task.repository import history",
        "import app.modules.task.repository.history as events",
        "from ..repository.history import UnitRow",
        "from ..repository import history",
        "rows = module.HistoryRepository(db)",
    ],
)
def test_using_the_repository_is_found(line: str) -> None:
    assert _rules(f"import os\n{line}\n") == [(2, "repository")]


@pytest.mark.parametrize(
    "line",
    [
        "viewer = HistoryViewer(task_id, user_id, membership_id, 'reviewer')",
        "viewer = Someone(task_id, user_id, membership_id, 'reviewer')",
        "viewer = visibility.HistoryViewer(task_id, user_id, membership_id, 'reviewer')",
        "make = partial(HistoryViewer, task_id)",
        "other = replace(viewer, role='reviewer')",
        "other = dataclasses.replace(self._viewer, membership_id=other_id)",
    ],
)
def test_making_up_a_viewer_is_found(line: str) -> None:
    imported = (
        "from app.modules.task.history_visibility import HistoryViewer, HistoryViewer as Someone"
    )

    assert _rules(f"{imported}\n{line}\n") == [(2, "viewer")]


def test_a_copy_of_a_viewer_is_found_under_any_name() -> None:
    source = """\
def promote(who: HistoryViewer) -> object:
    return replace(who, role="project_leader")
"""

    assert _rules(source) == [(2, "viewer")]


@pytest.mark.parametrize(
    "line",
    [
        "reader = HistoryReader(db, standings=MyStandings())",
        "reader = service.HistoryReader(db, standings=MyStandings())",
        "make = partial(HistoryReader, standings=MyStandings())",
        "reader = HistoryReader(db, **options)",
        "reader = Reader(db, **options)",
    ],
)
def test_bringing_review_standings_is_found(line: str) -> None:
    imported = "from app.modules.task.service import HistoryReader, HistoryReader as Reader"

    assert _rules(f"{imported}\n{line}\n") == [(2, "standings")]


WRITER = "modules/task/service/history_writer.py"
READER = "modules/task/service/history_reader.py"
REFERENCES = "modules/task/service/history_session_references.py"
_IMPORT = "from app.modules.task.repository.history import HistoryRepository\n"


@pytest.mark.parametrize(
    ("path", "line"),
    [
        (READER, "await HistoryRepository(db).add_events(write, units, numbers)"),
        (READER, "await HistoryRepository(db).lock_units(task_id, slots)"),
        (WRITER, "rows = await HistoryRepository(db).contents(event_ids)"),
        (WRITER, "rows = await HistoryRepository(db).headers(units)"),
        (REFERENCES, "rows = await HistoryRepository(db).headers(units)"),
        (READER, "read = getattr(HistoryRepository(db), name)"),
        (READER, "make = HistoryRepository"),
    ],
)
def test_a_service_only_uses_its_own_part_of_the_repository(path: str, line: str) -> None:
    """The reader cannot write, the writer cannot read what an event says."""
    assert (2, "repository") in _rules(f"{_IMPORT}{line}\n", path)


@pytest.mark.parametrize(
    "use",
    [
        "await self._events.add_events(write, units, numbers)",
        "other = self._events",
        "helper(self._events)",
    ],
)
def test_a_repository_that_is_kept_is_followed(use: str) -> None:
    source = f"""{_IMPORT}
class Reader:
    def __init__(self, db: AsyncSession) -> None:
        self._events = HistoryRepository(db)

    async def read(self) -> None:
        rows.append(await self._events.headers(units))
        {use}
"""

    assert _rules(source, READER) == [(9, "repository")]


def test_a_repository_that_is_handed_in_is_followed() -> None:
    source = f"""{_IMPORT}
async def told(events: HistoryRepository) -> None:
    await events.contents(event_ids)
"""

    assert _rules(source, WRITER) == [(4, "repository")]


def test_a_service_only_imports_its_own_part_of_the_repository() -> None:
    line = "from app.modules.task.repository.history import referenced_sessions\n"

    assert _rules(line, READER) == [(1, "repository")]
    assert _rules(line, REFERENCES) == []


def test_another_model_may_not_use_the_events() -> None:
    source = """\
from app.modules.task.models.history_events import AnnotationHistoryEvent

latest = select(AnnotationHistoryEvent.reason)
"""

    assert _rules(source, "modules/task/models/runs.py") == [(1, "table"), (3, "table")]
    assert _rules(source, "modules/task/models/__init__.py") == [(3, "table")]


def test_a_violation_names_the_file_the_line_and_the_rule() -> None:
    """繞過出口的程式被擋下."""
    source = "import os\n\nviewer = HistoryViewer()\n"

    assert history_violations(ENDPOINT, source) == [Violation(ENDPOINT, 3, "viewer")]


def test_using_the_entrances_is_allowed() -> None:
    source = '''\
"""Shows what happened, from annotation_history_event."""

from app.modules.task.history_visibility import HistoryViewer
from app.modules.task.service import HistoryReader, record_history


async def page(db: AsyncSession, viewer: HistoryViewer | None) -> Mapping[UUID, UnitActivity]:
    """Return the activity; HistoryViewer comes from the reader."""
    reader = HistoryReader(db)
    viewer = await reader.viewer(task_id, user_id, role)
    text = name.replace("a", "b")
    return await reader.activity(viewer, slots)
'''

    assert _rules(source) == []


@pytest.mark.parametrize("name", ["repository/history.py", "service/history_reader.py"])
def test_reading_the_history_reaches_for_nothing_the_list_may_not(name: str) -> None:
    """The annotation list is going to read through these two files (tasks 5.1)."""
    tree = ast.parse((APP / "modules" / "task" / name).read_text("utf-8"))
    imported = {
        f"{node.module}.{alias.name}"
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
        for alias in node.names
    } | {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    forbidden = ("AnnotationWorkRepository", "run_progress", "app.modules.dataset")

    assert [found for found in sorted(imported) if any(word in found for word in forbidden)] == []
