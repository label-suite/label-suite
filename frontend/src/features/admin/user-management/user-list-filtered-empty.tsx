import { Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link UserListFilteredEmpty}. */
export interface UserListFilteredEmptyProps {
  /** Clears the keyword and both filters. */
  onClear: () => void;
}

/**
 * Nothing matches the keyword and filters (user-management ui-design §畫面狀態
 * empty; spec 06-01-S11; UXC-09 "篩不到"): not an error, the table and the
 * pagination give way to this card with 「清除篩選」. With no filter the list
 * always holds at least the admin, so there is no first-use empty state.
 */
export function UserListFilteredEmpty({ onClear }: UserListFilteredEmptyProps) {
  const { t } = useTranslation("admin");

  return (
    <Empty
      icon={Users}
      title={t("empty.title")}
      description={t("empty.description")}
      className="py-(--space-2xl)"
      action={
        <Button type="button" variant="ghost" onClick={onClear}>
          {t("empty.clear")}
        </Button>
      }
    />
  );
}
