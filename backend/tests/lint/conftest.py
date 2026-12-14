"""Mark every test in ``tests/lint/`` as ``lint`` (testing-agent-rules T1, T3).

The tests here are architecture lint: they read source code with ``ast`` and test their own
violation samples, so no database is involved. CI runs them once, in the architecture lint
step of ``backend-sqlite`` (``pytest -m lint -p no:xdist tests/lint``); both database rounds
deselect them with ``-m "not redis and not lint"``. The mark comes from the directory, so a
new file here needs no marker of its own.
"""

from pathlib import Path

import pytest

_LINT_DIR = Path(__file__).resolve().parent


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    """Add the ``lint`` mark to every collected item under this directory."""
    for item in items:
        if _LINT_DIR in item.path.resolve().parents:
            item.add_marker(pytest.mark.lint)
