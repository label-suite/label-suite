import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link BackToProfileLink}. */
export interface BackToProfileLinkProps {
  /** Returns to the profile screen of the same page. */
  onBack: () => void;
}

/**
 * The quiet 「返回個人設定」 above the two Email change states (prototype
 * `.back-link`; ui-design.md §元件樹 BackToProfileLink): a button, not a link,
 * because it switches the screen inside `/account/profile` without
 * navigating. Led by a decorative ArrowLeft, never an arrow character.
 */
export function BackToProfileLink({ onBack }: BackToProfileLinkProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex items-center">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onBack}
        className="text-muted-foreground hover:bg-surface-subtle hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-3.5" />
        {t("emailChange.back")}
      </Button>
    </div>
  );
}
