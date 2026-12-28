"""Shared helpers that build throwaway ``app`` trees and run ``lint-imports`` on them.

Used by the import-contract tests (B1, B12; issue #563, clarification Q9). The file has no
``test_`` prefix, so pytest does not collect it. A sample tree holds every top-level package
that an entry contract lists in ``source_modules``, because ``lint-imports`` exits with
``Module 'app.scripts' does not exist.`` when one is missing. It also holds the imports the
independence contract lets through (``OPERATION_LOG_EXEMPTION``, ``TASK_SETTINGS_EXEMPTION``
and ``MEMBER_DIRECTORY_EXEMPTION``): an ignored import that matches nothing fails the run,
so a tree without them would fail every test for a reason none of them is about. For the
same reason ``account`` keeps its ``service`` and ``repository`` as packages, with
``repository/account_lock.py``, the ``service/account_gate.py`` that imports it (the one
import the account write gate contract lets through, ``ACCOUNT_GATE_EXEMPTION``) and
``tasks.py``, all of which that contract names; and ``dataset`` holds the two modules whose
importers are limited, the protected model with its repository and the scoring reads, while
``task.service.task_create`` and the other submodules of ``DATASET_EXEMPTIONS`` import its
service.
"""

import os
import pkgutil
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[2]
PYPROJECT = BACKEND_DIR / "pyproject.toml"
LINT_IMPORTS = Path(sys.executable).parent / "lint-imports"

MAIL = "Mail only through its entry"
OIDC = "OIDC only through its entry"
HTTP_CLIENT = "Outbound HTTP only through its entry"
DB_DRIVERS = "Only core imports database drivers"

INDEPENDENCE = "Modules do not import each other"
ROUTER_PROTECTED = "Only the assembly point imports routers"

ROUTER_MAIL = "Routers do not import the mail entry"
MAIL_MODULES = "Mail entry does not import modules"

SCHEDULER_MODULES = "Scheduler entry does not import modules"

OPERATION_LOG_EXEMPTION = "app.modules.admin.service.operation_log -> app.modules.account.service"
"""A cross-module import ``pyproject.toml`` lets through (#729, ADR-003 D12)."""

TASK_SETTINGS_EXEMPTION = "app.modules.task.service.settings -> app.modules.account.service"
"""A cross-module import ``pyproject.toml`` lets through (#764, ADR-003 D12)."""

MEMBER_DIRECTORY_EXEMPTION = (
    "app.modules.task.service.member_directory -> app.modules.account.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#766, ADR-003 D12)."""

TASK_CREATE_EXEMPTION = "app.modules.task.service.task_create -> app.modules.dataset.service"
"""A cross-module import ``pyproject.toml`` lets through (#1199, ADR-003 D12)."""

DATASET_LINEAGE_EXEMPTION = (
    "app.modules.task.service.dataset_lineage -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1199, ADR-003 D12)."""

DATASET_SOURCES_EXEMPTION = (
    "app.modules.task.service.dataset_sources -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1199, ADR-003 D12)."""

DATASET_READING_EXEMPTION = (
    "app.modules.task.service.dataset_reading -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1200, ADR-003 D12)."""

DATASET_IMPORT_PLAN_EXEMPTION = (
    "app.modules.task.service.dataset_import_plan -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1200, ADR-003 D12)."""

DATASET_UPDATE_EXEMPTION = "app.modules.task.service.dataset_update -> app.modules.dataset.service"
"""A cross-module import ``pyproject.toml`` lets through (#1200, ADR-003 D12)."""

DATASET_REREADING_EXEMPTION = (
    "app.modules.task.service.dataset_rereading -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1295, ADR-003 D12)."""

DATASET_REMOVAL_EXEMPTION = (
    "app.modules.task.service.dataset_removal -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1295, ADR-003 D12)."""

SETTINGS_UPDATE_EXEMPTION = (
    "app.modules.task.service.settings_update -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1200, ADR-003 D12)."""

ITEM_TEXTS_EXEMPTION = "app.modules.task.service.item_texts -> app.modules.dataset.service"
"""A cross-module import ``pyproject.toml`` lets through (#773, ADR-003 D12)."""

IAA_TEXT_LENGTHS_EXEMPTION = (
    "app.modules.task.service.iaa_text_lengths -> app.modules.dataset.service"
)
"""A cross-module import ``pyproject.toml`` lets through (#1419, ADR-003 D12)."""

DATASET_EXEMPTIONS = {
    TASK_CREATE_EXEMPTION: "#1199",
    DATASET_LINEAGE_EXEMPTION: "#1199",
    DATASET_SOURCES_EXEMPTION: "#1199",
    DATASET_READING_EXEMPTION: "#1200",
    DATASET_IMPORT_PLAN_EXEMPTION: "#1200",
    DATASET_UPDATE_EXEMPTION: "#1200",
    DATASET_REREADING_EXEMPTION: "#1295",
    DATASET_REMOVAL_EXEMPTION: "#1295",
    SETTINGS_UPDATE_EXEMPTION: "#1200",
    ITEM_TEXTS_EXEMPTION: "#773",
    IAA_TEXT_LENGTHS_EXEMPTION: "#1419",
}
"""Every import of the dataset module by the task module that is let through, in the order of
``pyproject.toml``, and the issue its comment names."""

ACCOUNT_GATE = "Only the account write gate locks account rows"
ACCOUNT_GATE_EXEMPTION = (
    "app.modules.account.service.account_gate -> app.modules.account.repository.account_lock"
)
"""The one import of the account row lock ``pyproject.toml`` lets through (#1017)."""

PRIVATE_ITEMS = "Only the private item repository reads protected dataset content"
SCORING_ACCESS = "Only registered scoring jobs import dataset scoring access"

# Third-party packages each entry owns; must equal that contract's forbidden_modules (design D4).
ENTRY_THIRD_PARTY: dict[str, set[str]] = {
    MAIL: {"resend", "smtplib", "aiosmtplib"},
    OIDC: {"authlib"},
    HTTP_CLIENT: {"httpx", "requests", "aiohttp", "urllib3"},
}
# Top-level packages registered as entries (design D3): app/oidc is the OIDC entry
# (login-auth-guard PL5, design D5) and app/mail the mail entry (email-celery-worker D9).
ENTRY_TOP_LEVEL_PACKAGES: set[str] = {"oidc", "mail"}

MODULE_FILES = {
    "__init__.py": "",
    "schemas.py": "from app.core.base import Base\n",
    "repository.py": "from app.core.base import Base\n",
    "service.py": (
        "from app.modules.{m}.repository import x\nfrom app.modules.{m}.schemas import y\n"
    ),
    "router.py": "from app.modules.{m}.service import x\nfrom app.modules.{m}.schemas import y\n",
}


def write(root: Path, relative: str, content: str) -> None:
    path = root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content)


def build_tree(root: Path, modules: tuple[str, ...] = ("health", "other")) -> None:
    """Write a clean ``app`` tree containing every top-level production item."""
    shutil.copy(PYPROJECT, root / "pyproject.toml")
    write(root, "app/__init__.py", "")
    write(root, "app/core/__init__.py", "")
    write(root, "app/core/base.py", "class Base: ...\n")
    write(root, "app/scripts/__init__.py", "")
    write(root, "app/mail/__init__.py", "")
    write(root, "app/oidc/__init__.py", "")
    write(root, "app/scheduler/__init__.py", "")
    write(root, "app/worker.py", "")
    write(root, "app/modules/__init__.py", "")
    for module in modules:
        for name, content in MODULE_FILES.items():
            write(root, f"app/modules/{module}/{name}", content.format(m=module))
    imports = "".join(f"from app.modules.{m}.router import router as {m}_router\n" for m in modules)
    write(root, "app/main.py", imports)
    write_operation_log_exemption(root)
    write_task_settings_exemption(root)
    write_account_gate(root)
    write_dataset_boundary(root)


def write_operation_log_exemption(root: Path) -> None:
    """Add ``account`` and an ``admin`` whose service package holds the exempt import.

    ``admin.service`` is a package, as in the backend, and only its ``operation_log``
    submodule imports ``account.service``.
    """
    for module in ("account", "admin"):
        for name, content in MODULE_FILES.items():
            write(root, f"app/modules/{module}/{name}", content.format(m=module))
    service = root / "app/modules/admin/service.py"
    write(root, "app/modules/admin/service/__init__.py", service.read_text())
    service.unlink()
    write(
        root,
        "app/modules/admin/service/operation_log.py",
        "import app.modules.account.service as account_service\n",
    )


def write_task_settings_exemption(root: Path) -> None:
    """Add a ``task`` whose service package's ``settings`` and ``member_directory`` submodules
    import ``account.service``.

    Call it after ``write_operation_log_exemption``, which adds ``account``.
    """
    for name, content in MODULE_FILES.items():
        write(root, f"app/modules/task/{name}", content.format(m="task"))
    service = root / "app/modules/task/service.py"
    write(root, "app/modules/task/service/__init__.py", service.read_text())
    service.unlink()
    for submodule in ("settings", "member_directory"):
        write(
            root,
            f"app/modules/task/service/{submodule}.py",
            "import app.modules.account.service as account_service\n",
        )


def write_account_gate(root: Path) -> None:
    """Turn ``account`` into packages that hold the row lock and the gate importing it.

    ``service`` and ``repository`` keep their single-file content as ``__init__.py``;
    ``repository/account_lock.py`` is the lock, ``service/account_gate.py`` the one
    importer the contract lets through, and ``tasks.py`` exists because it is a source.
    """
    base = root / "app/modules/account"
    for package in ("service", "repository"):
        single = base / f"{package}.py"
        write(root, f"app/modules/account/{package}/__init__.py", single.read_text())
        single.unlink()
    write(root, "app/modules/account/repository/account_lock.py", "class AccountRowLock: ...\n")
    write(
        root,
        "app/modules/account/service/account_gate.py",
        "from app.modules.account.repository.account_lock import AccountRowLock\n",
    )
    write(root, "app/modules/account/tasks.py", "")


def write_dataset_boundary(root: Path) -> None:
    """Add a ``dataset`` whose packages hold the protected model and who may import it.

    ``repository/private_items.py`` is the one importer of ``models/private_items.py``, and
    ``service/scoring_access.py``, which nobody may import yet, reads through it. The task's
    submodules of ``DATASET_EXEMPTIONS`` import the public service, as the contract lets them.
    """
    for relative, content in {
        "__init__.py": "",
        "models/__init__.py": "from app.core.base import Base\n",
        "models/private_items.py": "class DatasetItemPrivate: ...\n",
        "repository/__init__.py": "",
        "repository/private_items.py": (
            "from app.modules.dataset.models.private_items import DatasetItemPrivate\n"
        ),
        "repository/versions.py": "from app.modules.dataset.models import Base\n",
        "service/__init__.py": "from app.modules.dataset.repository.versions import Base\n",
        "service/scoring_access.py": (
            "from app.modules.dataset.repository.private_items import DatasetItemPrivate\n"
        ),
    }.items():
        write(root, f"app/modules/dataset/{relative}", content)
    for exemption in DATASET_EXEMPTIONS:
        write(
            root,
            exemption.split(" ->")[0].replace(".", "/") + ".py",
            "import app.modules.dataset.service as dataset_service\n",
        )


def run_lint_imports(cwd: Path) -> subprocess.CompletedProcess[str]:
    env = {**os.environ, "PYTHONPATH": str(cwd)}
    return subprocess.run(  # noqa: S603 - fixed argv, no shell
        [str(LINT_IMPORTS)], cwd=cwd, env=env, capture_output=True, text=True, check=False
    )


def append(root: Path, relative: str, line: str) -> None:
    path = root / relative
    path.write_text(path.read_text() + line + "\n")


def load_contracts(path: Path = PYPROJECT) -> list[dict[str, Any]]:
    with path.open("rb") as handle:
        contracts: list[dict[str, Any]] = tomllib.load(handle)["tool"]["importlinter"]["contracts"]
    return contracts


def unclassified_top_level(
    app_dir: Path, source_modules: dict[str, list[str]], exempt_packages: set[str]
) -> list[str]:
    """Return messages for top-level app items omitted from a source-module contract.

    Args:
        app_dir: Directory containing the top-level application packages and modules.
        source_modules: Contract names mapped to their configured source modules.
        exempt_packages: Top-level names intentionally excluded from every mapped contract.

    Returns:
        One message per contract and top-level item whose classification is invalid.
    """
    names = sorted(info.name for info in pkgutil.iter_modules([str(app_dir)]))
    problems: list[str] = []
    for contract, sources in source_modules.items():
        for name in names:
            listed = "app" in sources or f"app.{name}" in sources
            if name in exempt_packages and listed and "app" not in sources:
                problems.append(f"{contract}: exempt package '{name}' is listed in source_modules")
            elif name not in exempt_packages and not listed:
                problems.append(
                    f"{contract}: top-level package '{name}' is not in source_modules; "
                    "list it there or register it as exempt"
                )
    return problems
