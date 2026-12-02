import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/button";

import { LOGIN_PATH } from "../paths";

/**
 * "Self-registration is closed" (spec 01-02 §註冊頁 第 7–9 條; ui-design
 * §畫面狀態 › 說明卡): the explanation, the hint and one primary button back to
 * sign-in. The card's title is the notice's title; there is no form. Not in
 * the design hand-off's views, built from the prototype (clarification D14).
 */
export function RegistrationClosedNotice() {
  const { t } = useTranslation("auth");
  return (
    <div data-testid="closed-notice" className="flex flex-col gap-(--space-sm)">
      <p className="text-(length:--text-body) text-foreground">{t("register.closed.body")}</p>
      <p className="text-(length:--text-caption) text-muted-foreground">
        {t("register.closed.hint")}
      </p>
      <Button
        asChild
        variant="cta"
        className="mt-(--space-sm) w-full rounded-(--radius-md) text-(length:--text-body) focus-visible:ring-cta/50"
      >
        <Link to={LOGIN_PATH} data-testid="closed-back-btn">
          {t("register.closed.back")}
        </Link>
      </Button>
    </div>
  );
}
