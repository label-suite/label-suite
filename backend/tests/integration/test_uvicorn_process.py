"""Integration tests for the uvicorn subprocess helpers (pytest-xdist design D7).

``free_port`` only probes a port that was free a moment ago; under ``pytest -n`` another
worker can take it before uvicorn binds. ``start_healthy_uvicorn`` therefore starts again on a
new port when uvicorn exits with "address already in use", and only then. A taken port is
simulated by a listening socket the test holds open.
"""

import socket
import subprocess
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import httpx
import pytest

from tests.conftest import ALLOWED_ORIGIN
from tests.integration import uvicorn_process
from tests.integration.uvicorn_process import (
    BIND_ATTEMPTS,
    HEALTH_PATH,
    running_uvicorn,
    scrubbed_env,
    start_healthy_uvicorn,
)

pytestmark = pytest.mark.integration

TARGET = "app.main:create_app"


@contextmanager
def _taken_port() -> Iterator[int]:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as holder:
        holder.bind(("127.0.0.1", 0))
        holder.listen()
        port: int = holder.getsockname()[1]
        yield port


def test_running_uvicorn_moves_to_another_port_when_its_port_is_taken(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    with _taken_port() as taken:
        offered = [taken]
        monkeypatch.setattr(
            uvicorn_process, "free_port", lambda: offered.pop() if offered else real_free_port()
        )

        with running_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN)) as base_url:
            response = httpx.get(f"{base_url}{HEALTH_PATH}", timeout=5)

    assert offered == []
    assert base_url != f"http://127.0.0.1:{taken}"
    assert response.status_code == 200


def test_start_healthy_uvicorn_keeps_only_the_last_attempts_output(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    log = tmp_path / "out.log"
    with _taken_port() as taken:
        offered = [taken]
        monkeypatch.setattr(
            uvicorn_process, "free_port", lambda: offered.pop() if offered else real_free_port()
        )
        server, base_url = start_healthy_uvicorn(
            TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN), log
        )
        try:
            assert base_url != f"http://127.0.0.1:{taken}"
        finally:
            server.terminate()
            server.wait(timeout=30)

    text = log.read_text(encoding="utf-8")
    assert "address already in use" not in text.lower()
    assert text.count("Application startup complete") == 1


def test_the_log_is_read_without_moving_the_childs_write_position(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The parent reads the log through its own open file, never the child's.

    Every read seeks; if it used the file description the child writes through, a later line
    from the child would land at the parent's position instead of the end. The writer handed
    to the child is recorded here and must never be read or moved by the helper.
    """
    handed: list[object] = []
    real_start = uvicorn_process.start_uvicorn

    def recorded(target: str, port: int, env: dict[str, str], output: object = None) -> object:
        handed.append(output)
        return real_start(target, port, env, output)  # type: ignore[arg-type]

    monkeypatch.setattr(uvicorn_process, "start_uvicorn", recorded)
    log = tmp_path / "out.log"
    server, base_url = start_healthy_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN), log)
    try:
        assert httpx.get(f"{base_url}{HEALTH_PATH}", timeout=5).status_code == 200
    finally:
        server.terminate()
        server.wait(timeout=30)

    assert len(handed) == 1
    writer = handed[0]
    assert getattr(writer, "closed", False), "the parent keeps no writer open on the log"
    text = log.read_text(encoding="utf-8")
    assert text.count("Application startup complete") == 1
    assert text.index("Application startup complete") < text.index("Uvicorn running on")
    assert "Shutting down" in text
    assert "\x00" not in text


def test_a_port_held_by_another_healthy_server_is_not_mistaken_for_ours(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    with running_uvicorn(TARGET, scrubbed_env(tmp_path / "a", ALLOWED_ORIGIN)) as other_url:
        other_port = int(other_url.rsplit(":", 1)[1])
        offered = [other_port]
        monkeypatch.setattr(
            uvicorn_process, "free_port", lambda: offered.pop() if offered else real_free_port()
        )
        log = tmp_path / "b.log"
        server, base_url = start_healthy_uvicorn(
            TARGET, scrubbed_env(tmp_path / "b", ALLOWED_ORIGIN), log
        )
        try:
            assert offered == []
            assert base_url != other_url
            assert httpx.get(f"{other_url}{HEALTH_PATH}", timeout=5).status_code == 200
            text = log.read_text(encoding="utf-8")
            assert f"Uvicorn running on {base_url}" in text
        finally:
            server.terminate()
            server.wait(timeout=30)


def test_running_uvicorn_gives_up_after_a_bounded_number_of_taken_ports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[int] = []
    with _taken_port() as taken:

        def always_taken() -> int:
            attempts.append(taken)
            return taken

        monkeypatch.setattr(uvicorn_process, "free_port", always_taken)

        with pytest.raises(AssertionError, match="(?i)address already in use"):
            with running_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN)):
                pass

    assert len(attempts) == BIND_ATTEMPTS


def test_running_uvicorn_does_not_retry_a_start_up_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    attempts: list[int] = []

    def counted() -> int:
        port = real_free_port()
        attempts.append(port)
        return port

    monkeypatch.setattr(uvicorn_process, "free_port", counted)
    env = scrubbed_env(tmp_path, ALLOWED_ORIGIN, FORWARDED_ALLOW_IPS="*")

    with pytest.raises(AssertionError, match="FORWARDED_ALLOW_IPS"):
        with running_uvicorn(TARGET, env):
            pass

    assert len(attempts) == 1


def test_start_healthy_uvicorn_leaves_no_process_behind_when_it_gives_up(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[subprocess.Popen[str]] = []
    real_start = uvicorn_process.start_uvicorn

    def recorded(*args: object, **kwargs: object) -> subprocess.Popen[str]:
        server = real_start(*args, **kwargs)  # type: ignore[arg-type]
        started.append(server)
        return server

    monkeypatch.setattr(uvicorn_process, "start_uvicorn", recorded)
    with _taken_port() as taken:
        monkeypatch.setattr(uvicorn_process, "free_port", lambda: taken)
        with pytest.raises(AssertionError):
            start_healthy_uvicorn(
                TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN), tmp_path / "out.log"
            )

    assert len(started) == BIND_ATTEMPTS
    assert all(server.poll() is not None for server in started)
