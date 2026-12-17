"""Check the transformed sample configurations with the backend's own rules (#1104).

Run from the backend project so ``app`` imports:

    uv run --directory backend python ../scripts/sample-tasks/validate_configs.py <out-dir>

``<out-dir>`` is what ``seed.mjs`` writes: ``manifest.json`` lists each sample's first-step
choice and its configuration file. Each one goes through ``check_first_step`` (the chosen
categories, input type and output types) and ``validate_task_config`` (the whole
configuration). Prints one line per sample and exits 1 when any sample has a problem.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd()))

from app.modules.task.creation_options import TASK_CREATION_OPTIONS  # noqa: E402
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG  # noqa: E402
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG  # noqa: E402
from app.modules.task.task_config_rules import TaskSelection, validate_task_config  # noqa: E402
from app.modules.task.task_create_rules import TaskCreateRules, check_first_step  # noqa: E402


def main(out_dir: Path) -> int:
    """Validate every sample in ``out_dir``; return the exit code."""
    rules = TaskCreateRules.from_configuration(
        TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
    )
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    failed = 0
    for sample in manifest:
        config = json.loads((out_dir / sample["config"]).read_text(encoding="utf-8"))
        selection = TaskSelection(sample["inputType"], tuple(sample["outputTypes"]))
        problems = [
            f"{'.'.join(map(str, p.path)) or '(root)'}: {p.code}"
            for p in check_first_step(
                sample["categories"], sample["inputType"], sample["outputTypes"], rules, ()
            )
        ]
        problems += [
            f"config.{'.'.join(map(str, p.path)) or '(root)'}: {p.code}"
            for p in validate_task_config(config, selection, rules.config)
        ]
        if problems:
            failed += 1
            print(f"FAIL: {sample['name']}: {'; '.join(problems)}")
        else:
            print(f"PASS: {sample['name']}")
    print(f"{len(manifest) - failed}/{len(manifest)} configurations pass validate_task_config")
    return 1 if failed else 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: validate_configs.py <out-dir>", file=sys.stderr)
        sys.exit(2)
    sys.exit(main(Path(sys.argv[1]).resolve()))
