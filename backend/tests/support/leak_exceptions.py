"""The whole statements that read what is left to a project leader or what he made of it (#1517).

They are written out here, apart from the program, and let through word for word for the operations
``leak_scan.MAY_SELECT`` names. A word like ``:open`` is one of ``_PARTS``, ``:v`` is one
bound value, ``:limit`` a limit with or without an offset, and ``:isnt`` how each database says
that two values differ. ``tests/unit/test_leak_scan_rules.py`` has what is refused next to each.
"""

import re

from tests.support.leak_statements import BOUND

__all__ = [
    "ADDS_RESOLUTION",
    "EXCEPTIONS",
    "LAST_REVIEWS",
    "RESOLUTIONS",
    "SENT_BEFORE",
    "VOTES_OF_UNIT",
    "WHY_LEFT",
]

_TOKENS = {
    ":limit": rf"LIMIT {BOUND}(?: OFFSET {BOUND})?",
    ":isnt": "(?:IS DISTINCT FROM|IS NOT)",
    ":some": rf"{BOUND}(?:, {BOUND})*",
    ":v": BOUND,
}


_PARTS = {
    ":item": """(SELECT task_annotation_assignment.dataset_item_id FROM task_annotation_assignment
 WHERE task_annotation_assignment.id = annotation_arbitration_vote.assignment_id)""",
    ":place": """(SELECT task_run_item.list_position FROM task_run_item
 WHERE task_run_item.task_run_cycle_id = (SELECT task_run.task_run_cycle_id FROM task_run
 WHERE task_run.id = annotation_arbitration_vote.run_id)
 AND task_run_item.dataset_item_id = :item)""",
    ":slotno": """(SELECT task_annotation_assignment.slot_no FROM task_annotation_assignment
 WHERE task_annotation_assignment.id = annotation_arbitration_vote.assignment_id)""",
    ":author": """(SELECT annotation_record.author_membership_id FROM annotation_record
 WHERE annotation_record.run_id = annotation_arbitration_vote.run_id
 AND annotation_record.assignment_id = annotation_arbitration_vote.assignment_id
 AND annotation_record.status = 'submitted' AND annotation_record.status != 'abandoned')""",
    ":unresolved": """(SELECT annotation_exception_resolution.vote_id
 FROM annotation_exception_resolution
 WHERE annotation_exception_resolution.run_id = annotation_arbitration_vote.run_id
 AND annotation_exception_resolution.vote_id >= annotation_arbitration_vote.id
 ORDER BY annotation_exception_resolution.vote_id :limit) :isnt annotation_arbitration_vote.id""",
    ":counts": """(SELECT task_annotation_exclusion.assignment_id FROM task_annotation_exclusion
 WHERE task_annotation_exclusion.assignment_id >= annotation_arbitration_vote.assignment_id
 ORDER BY task_annotation_exclusion.assignment_id :limit)
 :isnt annotation_arbitration_vote.assignment_id""",
    ":open": """SELECT annotation_arbitration_vote.id AS id,
 annotation_arbitration_vote.assignment_id AS assignment_id, :item AS dataset_item_id,
 :place AS list_position, :slotno AS slot_no, annotation_arbitration_vote.item_no AS item_no,
 annotation_arbitration_vote.output_key AS output_key, :author AS annotator_membership_id
 FROM annotation_arbitration_vote WHERE annotation_arbitration_vote.run_id = :v
 AND annotation_arbitration_vote.choice = 'neither' AND :unresolved AND :counts""",
    ":owed": """(SELECT count(*) AS count_1 FROM task_annotation_assignment
 JOIN task_membership ON task_membership.id = task_annotation_assignment.assignee_membership_id
 LEFT OUTER JOIN task_annotation_exclusion
 ON task_annotation_exclusion.assignment_id = task_annotation_assignment.id
 WHERE task_annotation_assignment.task_run_id = :v AND task_membership.user_id = :v
 AND task_annotation_exclusion.id IS NULL AND (SELECT annotation_record.id FROM annotation_record
 WHERE annotation_record.run_id = task_annotation_assignment.task_run_id
 AND annotation_record.assignment_id = task_annotation_assignment.id
 AND annotation_record.status = 'submitted' AND annotation_record.status != 'abandoned') IS NULL
 AND task_annotation_assignment.dataset_item_id = open.dataset_item_id)""",
}
"""What the statements have in common. ``:open`` lists which items are left, where they stand and
whose they are, without a choice, a reason or a key; ``:owed`` counts what the caller still
owes."""


def _whole(statement: str) -> re.Pattern[str]:
    """Return the pattern of a statement that is this and nothing more."""
    while any(part in statement for part in _PARTS):
        for part, meaning in _PARTS.items():
            statement = statement.replace(part, meaning)
    text = re.escape(" ".join(statement.split()))
    for token, meaning in _TOKENS.items():
        text = text.replace(re.escape(token), meaning)
    return re.compile(f"^{text}$")


EXCEPTIONS = tuple(
    _whole(statement)
    for statement in (
        # A page of the list.
        """SELECT open.id, open.assignment_id, open.dataset_item_id, open.list_position,
 open.slot_no, open.item_no, open.output_key, open.annotator_membership_id,
 count(*) OVER (PARTITION BY open.dataset_item_id) AS anon_1 FROM (:open) AS open
 ORDER BY open.list_position, open.slot_no, open.item_no :limit""",
        # The next one he can open.
        """SELECT open.id, CASE WHEN (:owed > :v) THEN :v ELSE :v END AS is_blocked
 FROM (:open) AS open ORDER BY is_blocked,
 CASE WHEN (open.assignment_id = :v) THEN :v ELSE :v END,
 open.list_position, open.slot_no, open.item_no :limit""",
        """SELECT open.id, CASE WHEN (:owed > :v) THEN :v ELSE :v END AS is_blocked
 FROM (:open) AS open ORDER BY is_blocked,
 CASE WHEN (open.assignment_id IS NULL) THEN :v ELSE :v END,
 open.list_position, open.slot_no, open.item_no :limit""",
        # The place of one of them.
        _PARTS[":open"]
        .replace(" AS id", "")
        .replace(" AS assignment_id", "")
        .replace(" AS item_no", "")
        .replace(" AS output_key", "")
        + """ AND annotation_arbitration_vote.id = :v
 ORDER BY list_position, slot_no, annotation_arbitration_vote.item_no""",
        """SELECT count(*) AS count_1 FROM (:open) AS open WHERE open.list_position < :v
 OR open.list_position = :v AND open.slot_no < :v
 OR open.list_position = :v AND open.slot_no = :v AND open.item_no <= :v""",
        # One item, open or resolved.
        """SELECT annotation_arbitration_vote.id, annotation_arbitration_vote.assignment_id,
 :item AS anon_1, :place AS anon_2, annotation_arbitration_vote.item_no,
 :unresolved AS anon_3 FROM annotation_arbitration_vote
 WHERE annotation_arbitration_vote.id = :v AND coalesce(annotation_arbitration_vote.run_id,
 annotation_arbitration_vote.run_id) = :v AND annotation_arbitration_vote.choice = 'neither'
 AND :counts""",
        # Who had a part in its unit.
        """SELECT annotation_arbitration_vote.id, :author AS anon_1,
 annotation_review_unit.reviewer_membership_id,
 annotation_review_unit.ruled_by_membership_id FROM annotation_arbitration_vote
 JOIN annotation_review_unit
 ON annotation_review_unit.assignment_id = annotation_arbitration_vote.assignment_id
 WHERE annotation_arbitration_vote.id IN (:some)""",
    )
)
"""What finds an exception and its place; nothing in them tells what anybody chose or why."""

WHY_LEFT = _whole(
    """SELECT annotation_arbitration_vote.id, annotation_arbitration_vote.reason,
 annotation_arbitration_vote.ruled_as, annotation_arbitration_vote.ruled_at
 FROM annotation_arbitration_vote WHERE annotation_arbitration_vote.id IN (:some)"""
)
"""Why, when and as what somebody ruled on a page of items; for the list of the pool alone."""

RESOLUTIONS = _whole(
    """SELECT annotation_exception_resolution.id, annotation_exception_resolution.vote_id,
 annotation_exception_resolution.batch_no,
 annotation_exception_resolution.action, annotation_exception_resolution.custom_answer
 FROM annotation_exception_resolution WHERE annotation_exception_resolution.assignment_id = :v
 ORDER BY annotation_exception_resolution.batch_no, annotation_exception_resolution.vote_id"""
)
"""What was decided of one unit; the reasons are in no statement at all."""
SENT_BEFORE = _whole(
    """SELECT annotation_exception_resolution.id FROM annotation_exception_resolution
 WHERE annotation_exception_resolution.assignment_id = :v
 AND annotation_exception_resolution.request_digest = :v
 AND (SELECT task_membership.user_id FROM task_membership
 WHERE task_membership.id = annotation_exception_resolution.resolved_by_membership_id) = :v
 :limit"""
)
"""Whether the caller has sent this very request; without his account it does not match."""
VOTES_OF_UNIT = _whole(
    """SELECT annotation_arbitration_vote.id FROM annotation_arbitration_vote
 WHERE annotation_arbitration_vote.assignment_id = :v
 AND coalesce(annotation_arbitration_vote.run_id, annotation_arbitration_vote.run_id) = :v
 AND coalesce(annotation_arbitration_vote.task_id, annotation_arbitration_vote.task_id) = :v"""
)
"""Which items a unit has, to compare a resolution with before it is written."""
ADDS_RESOLUTION = re.compile(
    r"^INSERT INTO :r \([\w, ]+\) VALUES \(:v(?:, :v)*\)$".replace(
        ":r", "annotation_exception_resolution"
    ).replace(":v", BOUND)
)
"""What a resolution adds; no value comes back, so nothing may follow."""

LAST_REVIEWS = re.compile(
    (
        r"^SELECT :s\.assignment_id, :s\.id, :s\.version, :s\.decision_payload FROM :s"
        r" WHERE :s\.assignment_id IN \(:v(?:, :v)*\) AND :s\.version ="
        r" \(SELECT annotation_review_unit\.review_version FROM annotation_review_unit"
        r" WHERE annotation_review_unit\.assignment_id = :s\.assignment_id\)$"
    )
    .replace(":s", "annotation_review_submission_revision")
    .replace(":v", BOUND)
)
"""The last reviews of a page of units, which the rows are named by."""
