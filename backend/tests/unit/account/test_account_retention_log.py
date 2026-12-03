"""Unit tests for the daily purge's log line (login-state-security 3.4).

Spec ``account-retention`` "清除個資的筆數寫進執行紀錄": the line holds the kind, the
removed and scrubbed counts, the batch count and whether the run finished; nothing else.
"""

from app.modules.account.service.avatar_orphan_sweep import AvatarOrphanSweepOutcome
from app.modules.account.service.avatar_reclaim import AvatarReclaimOutcome
from app.modules.account.service.retention import RetentionOutcome
from app.modules.account.tasks import avatar_reclaim_line, outcome_line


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


def test_avatar_reclaim_line_has_only_the_fourteen_fixed_fields() -> None:
    line = avatar_reclaim_line(
        AvatarReclaimOutcome(
            processed=4,
            deleted=1,
            missing=1,
            still_referenced=1,
            failed=1,
            batches=2,
            complete=False,
        ),
        AvatarOrphanSweepOutcome(
            processed=6,
            referenced=1,
            confirmed=3,
            unknown_owner=2,
            pages=2,
            failed=0,
            complete=True,
        ),
    )

    assert line == (
        "avatarReclaim processed=4 deleted=1 missing=1 still_referenced=1 "
        "failed=1 batches=2 complete=false scanProcessed=6 scanReferenced=1 "
        "scanConfirmed=3 scanUnknownOwner=2 scanPages=2 scanFailed=0 scanComplete=true"
    )
    fields = [part.split("=", 1) for part in line.split()]
    assert [field[0] for field in fields] == [
        "avatarReclaim",
        "processed",
        "deleted",
        "missing",
        "still_referenced",
        "failed",
        "batches",
        "complete",
        "scanProcessed",
        "scanReferenced",
        "scanConfirmed",
        "scanUnknownOwner",
        "scanPages",
        "scanFailed",
        "scanComplete",
    ]
    assert all(value.isdigit() or value in {"true", "false"} for _, value in fields[1:])
