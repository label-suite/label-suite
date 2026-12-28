/**
 * The notice after a settings text was applied (spec 03-02 §無法判定 第 11 條,
 * S274; 03-03 S392). When the text turned off a switch the platform keeps on,
 * the same notice says so under its title and stays longer: a second notice
 * would replace the first. New Task and the task detail both raise it.
 */
import type { TFunction } from "i18next";

import type { ToastNotice } from "@/components/ui/toast";

import type { NamedOutputType } from "./config-error-text";

/**
 * How the notice looks and what it adds under its title.
 *
 * @param keptOn the output types the text turned off and that stayed on, in
 *   the chosen order
 * @param types the chosen output types, named in the interface language
 */
export function bypassFixedNotice(
  keptOn: readonly string[],
  types: readonly NamedOutputType[],
  t: TFunction<"taskNew">,
): Pick<ToastNotice, "variant" | "description"> {
  if (keptOn.length === 0) return { variant: "success" };
  const names = keptOn.map((key) => types.find((type) => type.key === key)?.name ?? key);
  return {
    variant: "warning",
    description: t("labelConfig.bypassNotApplied", {
      types: names.join(t("labelConfig.bypassTypeSeparator")),
    }),
  };
}
