import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** The four field placeholders: a label line above an input-height block. */
const FIELDS = ["name", "email", "password", "confirmPassword"] as const;

/**
 * The register card while the deployment's options load (self-register
 * clarification D12, ui-design §畫面狀態 › 部署設定): the card's frame with a
 * skeleton of the brand mark, the title, the four fields and the button, sized
 * like the form so nothing jumps (UXC-08). Announced once as 「載入中」.
 */
export function RegisterCardSkeleton() {
  const { t } = useTranslation("auth");
  return (
    <Card
      role="status"
      aria-label={t("loading")}
      aria-busy="true"
      className="w-full max-w-120 gap-(--space-md) rounded-(--radius-lg) border-0 px-(--space-lg) py-(--space-lg) md:px-(--space-xl) md:py-(--space-xl)"
    >
      <div className="mb-(--space-sm) flex flex-col items-center gap-(--space-sm)">
        <Skeleton className="size-13 rounded-(--radius-lg) md:size-14" />
        <Skeleton className="h-8 w-40" />
      </div>
      {FIELDS.map((field) => (
        <div key={field} className="flex flex-col gap-(--space-sm)">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-11 w-full rounded-(--radius-md)" />
        </div>
      ))}
      <Skeleton className="mt-(--space-xs) h-11 w-full rounded-(--radius-md)" />
    </Card>
  );
}
