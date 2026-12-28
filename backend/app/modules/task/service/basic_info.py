"""What saving the basic info shares, whether the source files stay or change (#1200)."""

from collections.abc import Sequence

from app.modules.task.agreement_targets import ThresholdReset
from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.errors import TaskSettingsInvalidError
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas import (
    TaskAgreementThresholdResetData,
    TaskBasicInfoImpactData,
    TaskSettingResetData,
)
from app.modules.task.service.problems import problem_details
from app.modules.task.task_create_rules import CreateProblem, TaskCreateRules
from app.modules.task.task_settings_resets import ResetPlan, SettingReset

__all__ = ["SHIPPED_RULES", "impact_data", "invalid_settings"]

SHIPPED_RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
"""The rules over the shipped configuration, built once when the module is imported."""


def invalid_settings(problems: Sequence[CreateProblem]) -> TaskSettingsInvalidError:
    """Return the refusal of a save with all its problems, in order."""
    return TaskSettingsInvalidError(errors=problem_details(problems))


def _reset_data(
    reset: SettingReset | ThresholdReset,
) -> TaskSettingResetData | TaskAgreementThresholdResetData:
    if isinstance(reset, SettingReset):
        return TaskSettingResetData(setting=reset.setting, current=reset.current, after=reset.after)
    return TaskAgreementThresholdResetData(
        setting="agreementThreshold",
        output_type=reset.output_type,
        current=reset.current,
        after=reset.after,
    )


def impact_data(plan: ResetPlan) -> TaskBasicInfoImpactData:
    """Return what an impact check answers: each value the save would change."""
    return TaskBasicInfoImpactData(resets=[_reset_data(reset) for reset in plan.resets])
