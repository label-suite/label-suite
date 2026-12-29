"""Count large answers in a process of its own and say how much memory that took (#1478).

``python -m tests.support.relations_memory 20`` counts 20 answers of 5 MiB, every relation of which
is another one, and prints the peak of the process in bytes, how many relations there were and how
many kinds were found. With a second argument the process may take no more address space than that.
The answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import json
import resource
import sys

from app.modules.task.answer_statistics import OutputTally

ANSWER_BYTES = 5 << 20


def large_answer(number: int) -> str:
    """Return the JSON text of one answer, whose relations are in no other."""
    parts, size, entry = [], 60, 0
    while size < ANSWER_BYTES:
        name = f"{number * 1_000_000 + entry:x}"
        triple = {part: {"text": name if part == "relation" else "a"} for part in PARTS}
        parts.append(json.dumps(triple, separators=(",", ":")))
        size += len(parts[-1]) + 1
        entry += 1
    return '{"triples":[' + ",".join(parts) + "]}"


PARTS = ("subject", "relation", "object")


def main(answers: int) -> None:
    """Count the answers one after the other, as the list does, and print what that took."""
    tally, relations = OutputTally("relations", relations_by="name"), 0
    for number in range(answers):
        value = json.loads(large_answer(number))
        relations += len(value["triples"])
        tally.add(value, bypassed=False)
        del value
    found = tally.result(most_relations=10)
    # Bytes on macOS, KiB on Linux.
    unit = 1 if sys.platform == "darwin" else 1024
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * unit
    print(json.dumps([peak, relations, found.relation_kinds]))  # noqa: T201 - its result


if __name__ == "__main__":
    if len(sys.argv) > 2:
        resource.setrlimit(resource.RLIMIT_AS, (int(sys.argv[2]),) * 2)
    main(int(sys.argv[1]))
