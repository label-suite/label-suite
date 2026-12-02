"""Unit tests for the daily purge's log line (login-state-security 3.4).

Spec ``account-retention`` "清除個資的筆數寫進執行紀錄": the line holds the kind, the
removed and scrubbed counts, the batch count and whether the run finished; nothing else.
"""

from app.modules.account.service.retention import RetentionOutcome
from app.modules.account.tasks import outcome_line


def test_the_line_holds_the_kind_and_the_four_counts_only() -> None:
    line = outcome_line(
        "login_sessions", RetentionOutcome(removed=2, scrubbed=1, batches=1, complete=True)
    )

    assert line == "accountRetention=login_sessions removed=2 scrubbed=1 batches=1 complete=true"
    assert [part.split("=", 1)[0] for part in line.split()] == [
        "accountRetention",
        "removed",
        "scrubbed",
        "batches",
        "complete",
    ]


def test_an_unfinished_run_says_so() -> None:
    line = outcome_line(
        "refresh_tokens", RetentionOutcome(removed=1000, scrubbed=0, batches=2, complete=False)
    )

    assert line.endswith("batches=2 complete=false")
