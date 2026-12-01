"""Guard: no test app that signs in reaches a real Redis (design D6, login-state-security).

The default test ``REDIS_URL`` is ``redis://localhost:6379``; on a developer machine a
Redis may listen there, and a test app built with ``create_app`` that keeps its real
``RedisLoginFailureStore`` would write sign-in counts into it. The shared fixtures in
``tests/conftest.py`` and ``tests/integration/conftest.py`` swap in
``FakeLoginFailureStore``. A test file that builds its own app and signs in must do the
same, or point ``REDIS_URL`` at an address with no server on purpose.
"""

from pathlib import Path

TESTS_DIR = Path(__file__).resolve().parents[1]
SIGN_IN_MARKERS = (".sign_in(", 'post("/api/v1/sessions"', "post(SESSIONS")
SAFE_MARKERS = ("FakeLoginFailureStore", "redis://127.0.0.1:1")
REAUTH_SAFE_MARKERS = ("reauth_attempt_store", "redis://127.0.0.1:1")
"""A file that swaps the sign-in store must swap the current-password store too (D10)."""
FIXTURE_FILES = ("conftest.py", "integration/conftest.py")
EXEMPTIONS = {
    # Signs in only through the shared ``client`` fixture; its own create_app call
    # only builds the OpenAPI document and serves no request.
    "integration/test_create_seeder.py",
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


def test_every_shared_fixture_that_swaps_the_store_swaps_both() -> None:
    for relative in FIXTURE_FILES:
        text = (TESTS_DIR / relative).read_text(encoding="utf-8")
        swaps = text.count("state.login_failure_store = ")
        assert swaps > 0, relative
        assert text.count("state.reauth_attempt_store = ") == swaps, relative
