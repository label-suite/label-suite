"""Helpers for tests that run a real uvicorn subprocess (not collected as tests).

Shared by the access-log and trusted-proxy integration tests so the port, the
health wait and the environment scrubbing live in one place.

``free_port`` only probes a port that was free a moment ago, so under ``pytest -n`` another
worker can bind it first. ``start_healthy_uvicorn`` handles that race where it happens: when
uvicorn exits with "address already in use" it starts again on a new port, up to
``BIND_ATTEMPTS`` times; any other failure is raised at once (pytest-xdist design D7).
"""

import os
import socket
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import IO

import httpx

HEALTH_PATH = "/api/v1/health"
BIND_ATTEMPTS = 5
"""How many ports ``start_healthy_uvicorn`` tries before it reports the port race as a failure."""
_PORT_TAKEN = "address already in use"
BACKEND_DIR = Path(__file__).resolve().parents[2]
SCRUBBED_ENVIRONMENT = {
    "DATABASE_URL",
    "TEST_DATABASE_URL",
    "LOG_LEVEL",
    "SQLITE_PATH",
    "FORWARDED_ALLOW_IPS",
    "AUTH_SECRET",
    "DATASET_DIGEST_KEY",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
    "RESEND_API_KEY",
    "MAIL_FROM",
    "REDIS_URL",
    "CELERY_TASK_ALWAYS_EAGER",
    "PUBLIC_BASE_URL",
    "RESEND_API_BASE_URL",
    "IAA_STAND_IN_ENABLED",
    "DATASET_SOURCE_STAND_IN_ENABLED",
}


def free_port() -> int:
    """Return a TCP port on 127.0.0.1 that was free a moment ago."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        port: int = probe.getsockname()[1]
    return port


def wait_until_healthy(base_url: str, server: subprocess.Popen[str]) -> None:
    """Block until ``GET /api/v1/health`` answers 200 or fail after 30 seconds.

    Raises:
        AssertionError: When the process exits first or never becomes healthy.
    """
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        assert server.poll() is None, "uvicorn exited before it became healthy"
        try:
            if httpx.get(f"{base_url}{HEALTH_PATH}", timeout=1).status_code == 200:
                return
        except httpx.TransportError:
            pass
        time.sleep(0.2)
    raise AssertionError("uvicorn did not become healthy within 30 seconds")


def scrubbed_env(tmp_path: Path, cors_origin: str, **extra: str) -> dict[str, str]:
    """Return the parent environment without settings that would leak into the child.

    The child gets its own ``SQLITE_PATH`` under ``tmp_path`` and ``cors_origin`` as the
    only allowed origin; ``extra`` adds or overrides further variables.
    """
    env = {key: value for key, value in os.environ.items() if key not in SCRUBBED_ENVIRONMENT}
    env["CORS_ALLOWED_ORIGINS"] = cors_origin
    env["SQLITE_PATH"] = str(tmp_path / "app.db")
    env.update(extra)
    return env


def start_uvicorn(
    target: str,
    port: int,
    env: dict[str, str],
    output: IO[str] | None = None,
) -> subprocess.Popen[str]:
    """Start ``python -m uvicorn <target> --factory`` on 127.0.0.1 with no proxy flags.

    ``output`` receives both stdout and stderr when given (a file the caller reads
    later); otherwise they are pipes the caller must drain with ``communicate``.
    """
    sink = output if output is not None else subprocess.PIPE
    return subprocess.Popen(  # noqa: S603 - fixed argv, no shell
        [
            sys.executable,
            "-m",
            "uvicorn",
            target,
            "--factory",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
        ],
        cwd=BACKEND_DIR,
        env=env,
        stdout=sink,
        stderr=subprocess.STDOUT if output is not None else subprocess.PIPE,
        text=True,
    )


def _stop(server: subprocess.Popen[str]) -> None:
    server.terminate()
    try:
        server.wait(timeout=30)
    except subprocess.TimeoutExpired:
        server.kill()
        server.wait()


def _read(log: Path) -> str:
    """Read ``log`` through a file of its own, never the description the child writes to."""
    return log.read_text(encoding="utf-8", errors="replace")


def _wait_until_bound(port: int, server: subprocess.Popen[str], log: Path) -> None:
    """Block until this server logs that it listens on ``port``, or fail when it exits.

    A health answer alone could come from another worker's server that took the port while
    this one was still starting; uvicorn only logs ``Uvicorn running on`` after its own bind.
    """
    bound = f"Uvicorn running on http://127.0.0.1:{port}"
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        if bound in _read(log):
            return
        assert server.poll() is None, "uvicorn exited before it bound its port"
        time.sleep(0.05)
    raise AssertionError(f"uvicorn did not log {bound!r} within 30 seconds")


def start_healthy_uvicorn(
    target: str, env: dict[str, str], log: Path
) -> tuple[subprocess.Popen[str], str]:
    """Start uvicorn on a free port and return it with its base URL once it is healthy.

    Args:
        target: The ``module:factory`` uvicorn imports.
        env: The child's whole environment.
        log: The file that receives the server's stdout and stderr. Each attempt opens it
            afresh for the child (so it only ever holds the last attempt's output) and the
            parent closes its copy at once; the parent reads it through separate opens, so
            it never moves the child's write position.

    Returns:
        The running server, which the caller must stop, and ``http://127.0.0.1:<port>``.

    Raises:
        AssertionError: uvicorn failed for any reason other than a taken port, or every one
            of ``BIND_ATTEMPTS`` ports was taken; the message ends with the server output.
            No started process is left running.
    """
    for attempt in range(1, BIND_ATTEMPTS + 1):
        port = free_port()
        base_url = f"http://127.0.0.1:{port}"
        with log.open("w", encoding="utf-8") as writer:
            server = start_uvicorn(target, port, env, writer)
        try:
            wait_until_healthy(base_url, server)
            _wait_until_bound(port, server, log)
        except AssertionError as error:
            _stop(server)
            text = _read(log)
            if attempt < BIND_ATTEMPTS and _PORT_TAKEN in text.lower():
                continue
            raise AssertionError(f"{error}\n{text}") from error
        return server, base_url
    raise AssertionError("unreachable: the last attempt either returns or raises")


@contextmanager
def running_uvicorn(target: str, env: dict[str, str]) -> Iterator[str]:
    """Run a healthy uvicorn subprocess and yield its base URL; stop it on exit.

    The server's output goes to a file in a temporary directory, so a long-lived server
    never blocks on a full pipe; when it fails to become healthy the output is appended
    to the error. A port another process took first is retried on a new port.
    """
    with tempfile.TemporaryDirectory() as directory:
        server, base_url = start_healthy_uvicorn(target, env, Path(directory) / "uvicorn.log")
        try:
            yield base_url
        finally:
            _stop(server)
