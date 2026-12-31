"""The whole statements that read or write a review, a ruling or a count of them (``leak_scan``).

Whatever reads one of these tables is refused by the scan. The statements here are let through for
the operations ``leak_scan.MAY_SELECT`` names, and only word for word: with a column more, without
its condition or with anything behind it a statement does not match.
``tests/unit/test_leak_scan_rules.py`` has what is refused next to each.
"""

import re

__all__ = [
    "BOUND",
    "FINAL_ANSWER",
    "LAST_REVIEW",
    "LEFT_TO_LEADER",
    "OWN_DRAFT",
    "OWN_REVIEW",
    "RULES_ON_IT",
    "SAVES_DRAFT",
    "SENDS_REVIEW",
    "VOTES",
]

BOUND = r"(?:\?|\$\d+::[A-Z][A-Z ]*)"
"""One bound value as SQLite and as PostgreSQL gets it; ``:v`` in the statements below."""

_DRAFT = "annotation_review_draft"
OWN_DRAFT = re.compile(
    r"^SELECT :d\.id, :d\.version, :d\.decision_payload FROM :d WHERE :d\.assignment_id = :v"
    r" AND :d\.reviewer_membership_id = :v AND :d\.invalidated_at IS NULL$".replace(
        ":d", _DRAFT
    ).replace(":v", BOUND)
)
SAVES_DRAFT = tuple(
    re.compile(rf"^{statement.replace(':d', _DRAFT).replace(':v', BOUND)}$")
    for statement in (
        # No value comes back: nothing may follow, a RETURNING least of all.
        r"INSERT INTO :d \([\w, ]+\) VALUES \(:v(?:, :v)*\)",
        r"UPDATE :d SET decision_payload=:v, version=:v, updated_at=:v WHERE :d\.id = :v"
        r" AND :d\.version = :v AND :d\.reviewer_membership_id = :v AND :d\.invalidated_at IS NULL",
    )
)
"""What a reviewer writes his own draft with."""
"""What one reviewer decided on one unit and has not sent, whole: without his membership in the
condition it does not match (spec 04-02 §決策草稿 第 1、2 條: a reviewer gets his own back).
Which file may read it is held by ``tests/lint/test_review_draft_access.py``; that nobody else
learns of it is shown by ``test_review_draft_blind.py``."""

_SENT = "annotation_review_submission_revision"
OWN_REVIEW = re.compile(
    r"^SELECT :s\.version, :s\.decision_payload FROM :s"
    r" JOIN annotation_review_unit ON annotation_review_unit\.assignment_id = :s\.assignment_id"
    r" JOIN task_membership"
    r" ON task_membership\.id = annotation_review_unit\.reviewer_membership_id"
    r" WHERE :s\.assignment_id = :v AND task_membership\.user_id = :v"
    r" ORDER BY :s\.version DESC LIMIT :v(?: OFFSET :v)?$".replace(":s", _SENT).replace(":v", BOUND)
)
"""The last review of one unit when the caller sent it, whole: without his account in the
condition it does not match (spec review-submission 「別人看不出審核的內容」)."""
SENDS_REVIEW = re.compile(
    r"^INSERT INTO :s \([\w, ]+\) VALUES \(:v(?:, :v)*\)$".replace(":s", _SENT).replace(":v", BOUND)
)
"""What adds a review; no value comes back, so nothing may follow."""

LAST_REVIEW, VOTES, FINAL_ANSWER = (
    re.compile(rf"^{statement.replace(':t', table).replace(':v', BOUND)}$")
    for table, statement in (
        (
            _SENT,
            r"SELECT :t\.id, :t\.version, :t\.decision_payload FROM :t"
            r" WHERE :t\.assignment_id = :v ORDER BY :t\.version DESC LIMIT :v(?: OFFSET :v)?",
        ),
        (
            "annotation_arbitration_vote",
            r"SELECT :t\.id, :t\.output_key, :t\.item_key, :t\.choice, :t\.reason,"
            r" :t\.ruled_as FROM :t"
            r" WHERE :t\.assignment_id = :v ORDER BY :t\.item_no",
        ),
        (
            "annotation_final_answer",
            r"SELECT :t\.assignment_id, :t\.payload FROM :t WHERE :t\.assignment_id IN \(:v\)",
        ),
    )
)
"""What is in dispute in one unit, how it was ruled on and the answer it ended with, each whole:
without the unit it does not match (#1350). Who may see any of it is shown by
``test_arbitration_isolation.py``; the reason of a ruling is only compared with one sent again."""
LEFT_TO_LEADER = re.compile(
    r"^SELECT count\(CASE WHEN \(:e\.id IS NULL\) THEN open\.assignment_id END\) AS \w+"
    r" FROM \(SELECT every\.assignment_id AS assignment_id FROM"
    r" \(SELECT :t\.id AS vote_id, :t\.assignment_id AS assignment_id, 0 AS is_resolved FROM :t"
    r" WHERE :t\.run_id IN \(:v(?:, :v)*\) AND :t\.choice = 'neither' UNION ALL"
    r" SELECT :r\.vote_id AS vote_id, :r\.assignment_id AS assignment_id, 1 FROM :r"
    r" WHERE :r\.run_id IN \(:v(?:, :v)*\)\) AS every"
    r" GROUP BY every\.vote_id, every\.assignment_id"
    r" HAVING max\(every\.is_resolved\) = 0"
    r"\) AS open FULL OUTER JOIN :e ON :e\.assignment_id = open\.assignment_id$".replace(
        ":t", "annotation_arbitration_vote"
    )
    .replace(":r", "annotation_exception_resolution")
    .replace(":e", "task_annotation_exclusion")
    .replace(":v", BOUND)
)
"""How many items of some runs were left to the project leader, whole: one number and nothing of
which they are. It is for whoever shows that number or has to know whether a round is over."""
RULES_ON_IT = re.compile(
    r"^INSERT INTO annotation_(?:arbitration_vote|final_answer) \([\w, ]+\)"
    r" VALUES \(:v(?:, :v)*\)$".replace(":v", BOUND)
)
"""What a ruling adds; no value comes back, so nothing may follow."""
