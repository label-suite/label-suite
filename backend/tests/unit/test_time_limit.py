"""A test over its time limit names itself, shows every thread and fails the run (issue #1553).

Each case runs pytest once more, in a process of its own, with this suite's ``pyproject.toml``, the
hooks of ``tests/support/time_limit.py`` and a limit of one second, on a file with one test that
would hang for a minute. That ``conftest.py`` really has the hooks is a test of its own.
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

from tests.support import time_limit

BACKEND_DIR = Path(__file__).resolve().parents[2]

HANGING = {
    "async": "async def test_hangs():\n    await asyncio.sleep(60)  # here\n",
    "sync": "def test_hangs():\n    time.sleep(60)  # here\n",
    "teardown of a failed test": (
        "@pytest.fixture\ndef stuck():\n    yield\n    time.sleep(60)  # here\n\n"
        "def test_hangs(stuck):\n    raise AssertionError('the first reason')\n"
    ),
}


def test_the_limit_is_far_above_the_slowest_test_and_below_the_job(
    pytestconfig: pytest.Config,
) -> None:
    """The slowest took 444 s and the backend jobs may take 3600 s (ci.yml), 2026-12-31."""
    assert 900 <= float(pytestconfig.getini("faulthandler_timeout")) <= 1800
    assert pytestconfig.getini("faulthandler_exit_on_timeout") is True


def test_every_test_of_this_suite_runs_under_the_hooks(pytestconfig: pytest.Config) -> None:
    hooks = pytestconfig.pluginmanager.hook
    for name in ("pytest_runtest_protocol", "pytest_exception_interact"):
        used = [each.function for each in getattr(hooks, name).get_hookimpls()]
        assert getattr(time_limit, name) in used


@pytest.mark.parametrize("workers", [(), ("-n", "2")], ids=["plain", "xdist"])
@pytest.mark.parametrize("body", HANGING.values(), ids=HANGING.keys())
def test_a_hanging_test_names_itself_and_fails_the_run(
    body: str, workers: tuple[str, ...], tmp_path: Path
) -> None:
    file = tmp_path / "test_stuck.py"
    file.write_text(f"import asyncio\nimport time\n\nimport pytest\n\n\n{body}")
    line = file.read_text().splitlines().index(next(x for x in body.splitlines() if "# here" in x))
    # Nothing of the run this test is part of: its worker, its options, its database, its coverage.
    env = {
        name: value
        for name, value in os.environ.items()
        if not name.startswith(("PYTEST_", "COV_CORE_", "TEST_"))
    }
    options = ["-c", "pyproject.toml", "-p", "no:cacheprovider", "-p", "tests.support.time_limit"]
    limit = ["-o", "faulthandler_timeout=1"]

    run = subprocess.run(  # noqa: S603  # this interpreter, on a file written above
        [
            sys.executable,
            "-m",
            "pytest",
            f"--rootdir={tmp_path}",
            f"--confcutdir={tmp_path}",
            *options,
            *limit,
            *workers,
            str(file),
        ],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )

    said = run.stdout + run.stderr
    assert run.returncode != 0, said
    assert "Test over its time limit of 1 s: test_stuck.py::test_hangs" in said, said
    assert "(most recent call first)" in said, "the stacks of the threads"
    assert f'test_stuck.py", line {line + 1}' in said, said
    if "raise" in body:
        first = f"It had failed in call at {file.resolve()}:"
        assert first in said, said
        assert "AssertionError: the first reason" in said, said
