"""Guard: no test app that signs in reaches a real Redis (design D6, login-state-security).

On a developer machine a Redis may listen on ``localhost:6379``, and a test app built
with ``create_app`` that keeps its real ``RedisLoginFailureStore`` would write counts
into it. Three layers keep that from happening. ``make_test_settings`` points
``REDIS_URL`` at ``CLOSED_PORT_REDIS_URL``, an address with no server, so a store left
in place takes the "unavailable" path. The fixtures in ``tests/conftest.py`` and
``tests/integration/account/conftest.py`` swap in ``FakeLoginFailureStore``. A test file that
builds its own app and signs in must do the same, or point ``REDIS_URL`` at an address
with no server on purpose. No test builds a real store except
``integration/account/test_login_failure_store_redis.py``, which runs only under the ``redis``
marker against ``TEST_REDIS_URL``.
"""

from pathlib import Path

from tests.conftest import make_test_settings
from tests.support.mail import CLOSED_PORT_REDIS_URL

TESTS_DIR = Path(__file__).resolve().parents[1]
SIGN_IN_MARKERS = (".sign_in(", 'post("/api/v1/sessions"', "post(SESSIONS")
SAFE_MARKERS = ("FakeLoginFailureStore", "redis://127.0.0.1:1")
REAUTH_SAFE_MARKERS = ("reauth_attempt_store", "redis://127.0.0.1:1")
"""A file that swaps the sign-in store must swap the current-password store too (D10)."""
EMAIL_CHANGE_SAFE_MARKERS = ("email_change_limit_store", "redis://127.0.0.1:1")
"""...and the Email-change count's store as well (email-change system-design D10)."""
FIXTURE_FILES = ("conftest.py", "integration/account/conftest.py")
EXEMPTIONS = {
    # Signs in only through the shared ``client`` fixture; its own create_app call
    # only builds the OpenAPI document and serves no request.
    "integration/account/test_create_seeder.py",
}


def test_every_test_file_that_builds_an_app_and_signs_in_swaps_the_store() -> None:
    offenders = []
    for path in sorted(TESTS_DIR.rglob("test_*.py")):
        text = path.read_text(encoding="utf-8")
        if "create_app(" not in text:
            continue
        if not any(marker in text for marker in SIGN_IN_MARKERS):
            continue
        relative = path.relative_to(TESTS_DIR).as_posix()
        if relative not in EXEMPTIONS and not any(marker in text for marker in SAFE_MARKERS):
            offenders.append(relative)

    assert offenders == []


def test_every_exemption_still_needs_one() -> None:
    for relative in EXEMPTIONS:
        text = (TESTS_DIR / relative).read_text(encoding="utf-8")
        assert "create_app(" in text, relative
        assert not any(marker in text for marker in SAFE_MARKERS), relative


def test_every_test_file_that_builds_an_app_and_signs_in_swaps_the_reauth_store() -> None:
    offenders = []
    for path in sorted(TESTS_DIR.rglob("test_*.py")):
        text = path.read_text(encoding="utf-8")
        if "create_app(" not in text:
            continue
        if not any(marker in text for marker in SIGN_IN_MARKERS):
            continue
        relative = path.relative_to(TESTS_DIR).as_posix()
        if relative not in EXEMPTIONS and not any(m in text for m in REAUTH_SAFE_MARKERS):
            offenders.append(relative)

    assert offenders == []


def test_every_test_file_that_builds_an_app_and_signs_in_swaps_the_email_change_store() -> None:
    offenders = []
    for path in sorted(TESTS_DIR.rglob("test_*.py")):
        text = path.read_text(encoding="utf-8")
        if "create_app(" not in text:
            continue
        if not any(marker in text for marker in SIGN_IN_MARKERS):
            continue
        relative = path.relative_to(TESTS_DIR).as_posix()
        if relative not in EXEMPTIONS and not any(m in text for m in EMAIL_CHANGE_SAFE_MARKERS):
            offenders.append(relative)

    assert offenders == []


def test_every_shared_fixture_that_swaps_the_store_swaps_all_three() -> None:
    for relative in FIXTURE_FILES:
        text = (TESTS_DIR / relative).read_text(encoding="utf-8")
        swaps = text.count("state.login_failure_store = ")
        assert swaps > 0, relative
        assert text.count("state.reauth_attempt_store = ") == swaps, relative
        assert text.count("state.email_change_limit_store = ") == swaps, relative


REAL_STORE_BUILDERS = ("create_login_failure_store" + "(", "RedisLoginFailureStore" + "(")
"""Calls that build a real store; spelled in parts so this file does not match itself."""
REAL_STORE_TEST = "integration/account/test_login_failure_store_redis.py"
"""The one file that builds a real store, under the ``redis`` marker and ``TEST_REDIS_URL``."""


def test_the_default_test_settings_point_redis_at_a_closed_port(tmp_path: Path) -> None:
    assert make_test_settings(tmp_path).redis_url == CLOSED_PORT_REDIS_URL


def test_no_test_builds_a_real_store_except_the_redis_marked_one() -> None:
    offenders = []
    for path in sorted(TESTS_DIR.rglob("*.py")):
        relative = path.relative_to(TESTS_DIR).as_posix()
        if relative == REAL_STORE_TEST:
            continue
        text = path.read_text(encoding="utf-8")
        if any(builder in text for builder in REAL_STORE_BUILDERS):
            offenders.append(relative)

    assert offenders == []
