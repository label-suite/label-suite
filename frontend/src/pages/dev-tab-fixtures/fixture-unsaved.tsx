import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerUnsavedConfirm, reportUnsaved } from "@/features/app-shell";

/**
 * The sample answer field of the workspace and new-task fixtures (workspace-
 * tabs design D4, D9): typing reports unsaved changes, the sample submit
 * clears them, and the page registers its own confirmation, drawn with the
 * shared Dialog, which the tab layer calls before closing the tab.
 */
export function FixtureUnsaved() {
  const { t } = useTranslation("devTabFixtures");
  const inputId = useId();
  const [value, setValue] = useState("");
  const [asking, setAsking] = useState<((discard: boolean) => void) | null>(null);

  useEffect(
    () =>
      registerUnsavedConfirm(
        () =>
          new Promise<boolean>((resolve) => {
            setAsking(() => resolve);
          }),
      ),
    [],
  );

  const answer = (discard: boolean) => {
    asking?.(discard);
    setAsking(null);
  };

  return (
    <div className="flex max-w-md flex-col gap-(--space-sm)">
      <Label htmlFor={inputId}>{t("unsaved.label")}</Label>
      <Input
        id={inputId}
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          reportUnsaved(event.target.value !== "");
        }}
      />
      <div>
        <Button
          type="button"
          onClick={() => {
            setValue("");
            reportUnsaved(false);
          }}
        >
          {t("unsaved.submit")}
        </Button>
      </div>
      <Dialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) answer(false);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("unsaved.confirmTitle")}</DialogTitle>
            <DialogDescription>{t("unsaved.confirmDescription")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                answer(false);
              }}
            >
              {t("unsaved.keep")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                answer(true);
              }}
            >
              {t("unsaved.discard")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
