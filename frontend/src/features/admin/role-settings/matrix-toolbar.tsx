import { SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link MatrixToolbar}. */
export interface MatrixToolbarProps {
  /** The section title's id, for the matrix region's name. */
  titleId: string;
  /** Hide the section description (the two error states). */
  hideDescription: boolean;
  /** 編輯 can be pressed: the matrix is loaded. */
  canEdit: boolean;
  /** Enters edit mode. */
  onEdit: () => void;
}

/**
 * The matrix section's title, description and actions (role-settings ui-design
 * §元件樹 MatrixToolbar, §版面與控制項對照「區塊動作」): the title and the
 * description on the left, the actions on the right; below 768px the actions
 * move under the title and fill the row. In view mode the only action is
 * 編輯, natively disabled until the matrix is loaded (S08).
 */
export function MatrixToolbar({ titleId, hideDescription, canEdit, onEdit }: MatrixToolbarProps) {
  const { t } = useTranslation("admin");

  return (
    <div className="flex flex-col gap-(--space-md) md:flex-row md:flex-wrap md:items-start md:justify-between md:gap-(--space-lg)">
      <div className="min-w-0 md:flex-1">
        <h2
          id={titleId}
          className="font-(family-name:--font-serif-display) text-(length:--text-h3) font-semibold text-foreground"
        >
          {t("roleSettings.matrix.title")}
        </h2>
        {hideDescription ? null : (
          <p className="mt-(--space-xs) text-(length:--text-meta) leading-relaxed text-muted-foreground">
            {t("roleSettings.matrix.description")}
          </p>
        )}
      </div>
      <div className="flex w-full items-center gap-(--space-sm) md:w-auto md:shrink-0">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!canEdit}
          onClick={onEdit}
          className="max-md:flex-1"
        >
          <SquarePen aria-hidden="true" />
          {t("roleSettings.actions.edit")}
        </Button>
      </div>
    </div>
  );
}
