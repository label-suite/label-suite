"""Every file that reads protected values, public values or answers is held to 90% coverage.

``critical-coverage.json`` lists the files of the item "answer-isolation" by hand, and a list by
hand is forgotten (spec ci-quality-gates "漏列讀內容的檔案時失敗", #1279). This check finds the
files in the program with ``ast``. It starts from what holds content: the columns, and whole rows
of a model with such a column. Every function of the dataset module, of a repository or of a
service in ``DOORS`` that touches one is a reader, and so is every one there that calls a reader;
whoever uses a reader has to be listed too. A new one fails here until it is, and the coverage job
then measures it.

It reads names and does not claim to see through a name built at run time; that no answer gets
out is proved by the isolation tests and the leak scan, with real answers.
"""

import ast
import json
from collections.abc import Mapping
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
APP = ROOT / "backend" / "app"
LIST = ROOT / "critical-coverage.json"

COLUMNS = frozenset(
    {
        "public_payload",
        "hidden_answer",
        "protected_payload",
        "answer_payload",
        "result_snapshot",
        "search_text",
    }
)
"""The columns that hold an item's content or an answer; their names count as strings too."""

ROWS = frozenset(
    {
        "DatasetItem",
        "DatasetItemPrivate",
        "AnnotationRecord",
        "AnnotationHistoryEvent",
        "TaskItemSearchText",
    }
)
"""The models whose whole row brings content along."""


FACTS = frozenset({"public_column_facts", "version_column_facts", "ColumnFactsRepository"})
"""The facts of whole columns, and what reads them. They hold no value, but whether a column is
filled everywhere is told to nobody (#778). Only a file's own use counts: ``add_files`` and
``seal`` touch them on the way, and following every caller of such names would list the program."""
DOORS = (
    "/modules/task/service/history_reader.py",
    "/modules/task/service/sent_review.py",
    "/modules/task/service/review_unit_reader.py",
    "/modules/task/service/review_workspace.py",
)
"""Services that hand content on to others, so whoever calls them reads content as well.

A service that reads through one of them is one too (``not_a_door``).
"""


def _said(node: ast.AST) -> set[str]:
    """Return the names a node imports, defines, uses, passes by keyword or spells out."""
    if isinstance(node, ast.Import | ast.ImportFrom):
        return {part for alias in node.names for part in alias.name.split(".")}
    if isinstance(node, ast.Attribute):
        return {node.attr}
    if isinstance(node, ast.Name):
        return {node.id}
    if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
        return {node.name}
    if isinstance(node, ast.keyword):
        return {node.arg or ""}
    if isinstance(node, ast.Constant) and node.value in COLUMNS | FACTS:
        return {str(node.value)}
    return set()


def _written(tree: ast.AST) -> set[int]:
    """Return the keywords of ``.values(column=...)``, which write a column and read none."""
    return {
        id(keyword)
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == "values"
        for keyword in node.keywords
    }


def _whole_rows(tree: ast.AST) -> set[str]:
    """Return the models of ``ROWS`` that are selected or loaded whole."""
    taken = {
        argument.id
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and (node.func.id if isinstance(node.func, ast.Name) else getattr(node.func, "attr", ""))
        in ("select", "get", "get_one", "scalars", "aliased")
        for argument in node.args
        if isinstance(argument, ast.Name)
    }
    return taken & ROWS


def _is_only_exports(tree: ast.Module) -> bool:
    """Whether a package file does nothing but import names and list them."""
    return all(
        isinstance(node, ast.Import | ast.ImportFrom)
        or (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant))
        or (
            isinstance(node, ast.Assign)
            and [ast.unparse(target) for target in node.targets] == ["__all__"]
        )
        for node in tree.body
    )


@cache
def _parsed(source: str) -> ast.Module:
    """Return the tree of a source; each test looks at the whole program."""
    return ast.parse(source)


@cache
def _names(tree: ast.AST) -> set[str]:
    written = _written(tree)
    return {name for node in ast.walk(tree) if id(node) not in written for name in _said(node)}


@dataclass(frozen=True)
class Readers:
    """The functions that return content: ``(None, name)``, or a class and its method."""

    known: frozenset[tuple[str | None, str]] = frozenset()

    def used_by(self, tree: ast.AST, own_class: str | None = None) -> set[str]:
        """Return the readers the code uses.

        A method counts by its name alone, whatever it is called on, because nothing here knows
        the type of a receiver. A private one counts inside its own class.
        """
        names, asked = _names(tree), _attributes(tree)
        return {
            name if owner is None else f"{owner}.{name}"
            for owner, name in self.known
            if (name in names if owner is None else name in asked)
            and (not name.startswith("_") or owner == own_class)
        }


@cache
def _attributes(tree: ast.AST) -> set[str]:
    return {node.attr for node in ast.walk(tree) if isinstance(node, ast.Attribute)}


@cache
def _touches(tree: ast.AST) -> set[str]:
    """Return the columns and whole rows with content that the code takes."""
    return (_names(tree) & COLUMNS) | {f"a whole {name}" for name in _whole_rows(tree)}


def _functions(tree: ast.Module) -> list[tuple[str | None, str, ast.AST]]:
    """Return the functions of a module and the methods of its classes, with their class."""
    kinds = (ast.FunctionDef, ast.AsyncFunctionDef)
    found: list[tuple[str | None, str, ast.AST]] = [
        (None, node.name, node) for node in tree.body if isinstance(node, kinds)
    ]
    for owner in tree.body:
        if isinstance(owner, ast.ClassDef):
            found += [
                (owner.name, each.name, each) for each in owner.body if isinstance(each, kinds)
            ]
    return found


def readers_in(files: Mapping[str, str], doors: tuple[str, ...] = DOORS) -> Readers:
    """Find every reader of the dataset module, the repositories and ``DOORS``, however indirect."""
    functions = [
        each
        for path, source in files.items()
        if "/modules/dataset/" in path or "/repository/" in path or path.endswith(doors)
        for each in _functions(_parsed(source))
    ]
    known = {(owner, name) for owner, name, body in functions if _touches(body)}
    while True:
        readers = Readers(frozenset(known))
        more = {
            (owner, name) for owner, name, body in functions if readers.used_by(body, owner)
        } - known
        if not more:
            return readers
        known |= more


def reads(source: str, readers: Readers, *, package: bool = False) -> list[str]:
    """Return what the source reads content by; a docstring does not count.

    Args:
        source: The source.
        readers: The functions that return content.
        package: Whether it is an ``__init__.py``; one that only passes names on reads nothing.
    """
    tree = _parsed(source)
    if package and _is_only_exports(tree):
        return []
    # The protected half counts whatever is done with it; only one repository may import it.
    protected = _names(tree) & {"DatasetItemPrivate"}
    facts = _names(tree) & FACTS
    return sorted(_touches(tree) | protected | facts | readers.used_by(tree))


def not_a_door(files: Mapping[str, str], doors: tuple[str, ...] = DOORS) -> list[str]:
    """Return a message for each service that reads through a door and is not one itself.

    A router calls the service and not the door, so it would be named by nobody.
    """
    readers = readers_in(files, doors)
    handed_on = {
        (owner, name)
        for path, source in files.items()
        if path.endswith(doors)
        for owner, name, _ in _functions(_parsed(source))
    }
    through = Readers(readers.known & handed_on)
    return [
        f"{path}: uses {', '.join(sorted(used))}; add it to DOORS, so that its callers are followed"
        for path, source in sorted(files.items())
        if "/service/" in path
        and not path.endswith(doors)
        and not (path.endswith("/__init__.py") and _is_only_exports(_parsed(source)))
        and (used := through.used_by(_parsed(source)))
    ]


def missing(
    files: Mapping[str, str], listed: list[str], doors: tuple[str, ...] = DOORS
) -> list[str]:
    """Return a message for each file that reads content and is not listed.

    Args:
        files: The sources by path from the repository root.
        listed: The entries of the item; one that ends in ``/`` is a directory.
        doors: The services whose callers are followed.
    """
    readers = readers_in(files, doors)
    return [
        f"{path}: reads {', '.join(found)} but is not under answer-isolation in {LIST.name}"
        for path, source in sorted(files.items())
        if (found := reads(source, readers, package=path.endswith("/__init__.py")))
        and not any(
            path == each or (each.endswith("/") and path.startswith(each)) for each in listed
        )
    ]


@cache
def _program() -> Mapping[str, str]:
    """Return every source but the models, which declare the columns."""
    return {
        path.relative_to(ROOT).as_posix(): path.read_text()
        for path in APP.rglob("*.py")
        if path.parent.name != "models"
    }


def _listed() -> list[str]:
    [item] = [
        each for each in json.loads(LIST.read_text())["items"] if each["id"] == "answer-isolation"
    ]
    listed: list[str] = item["backend"]
    return listed


def test_every_file_that_reads_content_is_listed() -> None:
    files = _program()

    assert missing(files, _listed()) == []
    assert "backend/app/modules/task/service/item_texts.py" in files


@pytest.mark.parametrize(
    "line",
    [
        "from app.modules.dataset.models.private_items import DatasetItemPrivate",
        "values = await dataset_service.public_values(db, items, columns)",
        "from app.modules.dataset.service import public_values as read",
        "named = await is_public_in_every_record(db, version_id, column)",
        "query = select(AnnotationRecord.answer_payload)",
        "row = Row(answer_payload=answer)",
        "query = select(DatasetItem.public_payload)",
        "async for item_id, payload in PublicItemRepository(db).payloads(ids): pass",
        "query = select(items.c.public_payload)",
        'answer = row["answer_payload"]',
        "query = select(DatasetItem)",
        "row = await db.get(AnnotationRecord, record_id)",
        "row = await AnnotationWorkRepository(db).current_record(task, run, slot, member)",
        "query = select(AnnotationHistoryEvent.result_snapshot)",
        "query = select(AnnotationHistoryEvent)",
        "told = await events.contents(event_ids)",
        "rows = await HistoryReader(db).timeline(viewer, slot)",
        "rows = await reader.timeline(viewer, slot)",
    ],
)
@pytest.mark.parametrize("name", ["new_reader.py", "new_package/__init__.py"])
def test_a_file_that_is_not_listed_is_named(line: str, name: str) -> None:
    """Scenario: 漏列讀內容的檔案時失敗, with a file that does not exist."""
    path = f"backend/app/modules/task/service/{name}"
    line = f"async def read(db):\n    {line}"

    [told] = missing({**_program(), path: f"{line}\n"}, _listed())

    assert told.startswith(f"{path}: reads ")


@pytest.mark.parametrize(
    "line",
    [
        "query = select(DatasetImportBatch.public_column_facts)",
        "facts = batch.public_column_facts",
        'row = {"public_column_facts": facts}',
        "facts = await dataset_service.version_column_facts(db, version_id)",
        "from app.modules.dataset.service import version_column_facts as facts",
        "facts = await ColumnFactsRepository(db).files(version_id)",
    ],
)
def test_a_file_that_uses_the_facts_of_columns_is_named_alone(line: str) -> None:
    """Scenario: 漏列讀內容的檔案時失敗, the facts of whole columns; its callers are not named."""
    path = "backend/app/modules/dataset/service/new_facts.py"
    source = f"class Odd:\n    async def write(self, db):\n        {line}\n"

    [told] = missing({**_program(), path: source}, _listed())

    assert told.startswith(f"{path}: reads ")


def test_a_new_reader_is_found_by_what_it_touches() -> None:
    """Nobody has to name it here: neither the repository nor whoever uses it."""
    repository = "backend/app/modules/dataset/repository/odd.py"
    service = "backend/app/modules/dataset/service/odder.py"
    outside = "backend/app/modules/task/service/oddest.py"
    files = {**_program()} | {
        repository: """\
class OddRepository:
    async def fetch(self):
        return await self._rows()

    async def _rows(self):
        return await self._db.execute(select(DatasetItem.public_payload))

    async def count(self):
        return 1
""",
        service: """\
from app.modules.dataset.repository.odd import OddRepository


async def handy(db):
    return await OddRepository(db).fetch()
""",
        outside: "from app.modules.dataset.service import handy\n",
    }

    told = missing(files, _listed())

    assert [each.split(":")[0] for each in told] == [repository, service, outside]
    counting = {**files, service: "async def handy(db):\n    return OddRepository(db).count()\n"}
    assert [each.split(":")[0] for each in missing(counting, _listed())] == [repository]


def test_a_reader_handed_in_is_found_by_its_method() -> None:
    path = "backend/app/modules/task/service/relay.py"
    source = "async def relay(repo, ids):\n    return await repo.payloads(ids)\n"

    [told] = missing({**_program(), path: source}, _listed())

    assert told.startswith(f"{path}: reads PublicItemRepository.payloads ")


def test_every_service_that_hands_the_history_on_is_a_door() -> None:
    assert not_a_door(_program()) == []


def test_a_router_is_found_behind_two_services_in_a_row() -> None:
    """Each service has to become a door, and only then whoever calls it is named."""
    wrapping = "backend/app/modules/task/service/wrapping.py"
    outer = "backend/app/modules/task/service/outer.py"
    router = "backend/app/modules/task/router/told.py"
    files = {**_program()} | {
        wrapping: """\
class WrappingService:
    async def past_events(self, viewer, slot):
        return await self._reader.timeline(viewer, slot)

    async def how_many(self):
        return 1
""",
        outer: "async def whole_story(service):\n    return await service.past_events()\n",
        router: "async def told(service):\n    return await service.whole_story()\n",
    }

    [told] = not_a_door(files)
    assert told.startswith(f"{wrapping}: uses HistoryReader.timeline; add it to DOORS")

    doors = (*DOORS, wrapping)
    [next_one] = not_a_door(files, doors)
    assert next_one.startswith(f"{outer}: uses WrappingService.past_events; add it to DOORS")
    assert _named(files, doors) == [outer, wrapping]

    doors = (*doors, outer)
    assert not_a_door(files, doors) == []
    assert _named(files, doors) == [router, outer, wrapping]
    counting = "async def told(service):\n    return await service.how_many()\n"
    assert _named({**files, router: counting}, doors) == [outer, wrapping]


def _named(files: Mapping[str, str], doors: tuple[str, ...]) -> list[str]:
    return [each.split(":")[0] for each in missing(files, _listed(), doors)]


def test_a_listed_file_a_listed_directory_and_a_docstring_pass() -> None:
    source = "query = select(DatasetItem.public_payload)\n"

    assert missing({"backend/app/a.py": source}, ["backend/app/a.py"]) == []
    assert missing({"backend/app/x/a.py": source}, ["backend/app/x/"]) == []
    assert missing({"backend/app/b.py": '"""Uses ``public_payload``."""\n'}, []) == []


def test_passing_a_name_on_and_writing_a_column_read_nothing() -> None:
    exports = """\
from app.modules.dataset.service.public_values import public_values

__all__ = ["public_values"]
"""

    readers = readers_in(_program())

    assert reads(exports, readers, package=True) == []
    assert reads(exports, readers) == ["public_values"]
    writing = "insert(DatasetItem).values(public_payload=bindparam('payload'))"
    assert reads(writing, readers) == []
