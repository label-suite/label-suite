import { CircleAlert, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { MarkdownDocument } from "../markdown/markdown-document";
import { useGuidelineFile, type GuidelineFileState } from "./use-guideline-file";
import type { OpenGuidelines } from "./workspace-model";

/** What became of a file: `done` was read or is not there any more, and `failed` may come back. */
export type GateOutcome = "done" | "failed";

/** Props of {@link GuidelineGateFile}. */
export interface GuidelineGateFileProps {
  guidelines: OpenGuidelines;
  /** The version the page shows. */
  guidelineId: string;
  /** A Markdown file of it. */
  file: GuidelineFileData;
  /** The files before it are done with: one is read after the other. */
  isItsTurn: boolean;
  /** Tells what became of it. */
  onOutcome: (outcome: GateOutcome) => void;
}

/** The file after its small title. */
function Body(props: Omit<GuidelineGateFileProps, "isItsTurn"> & { onRetried: () => void }) {
  const { guidelines, guidelineId, file, onOutcome, onRetried } = props;
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const state = useGuidelineFile(guidelines, { file, guidelineId });
  /** The failure he asked to try again; it stays on show until there is an answer. */
  const [retried, setRetried] = useState<Extract<GuidelineFileState, { kind: "failed" }> | null>(
    null,
  );
  const [isShown, setShown] = useState(false);
  const { kind } = state;
  const isFailed = kind === "failed" && !state.isGone;
  // What was read counts once he can read it: the formatter may still be on its way.
  const isDone = kind === "failed" ? state.isGone : isShown;
  const isRetried = retried !== null;

  const latest = useRef({ onOutcome, onRetried });
  latest.current = { onOutcome, onRetried };
  useEffect(() => {
    if (isFailed || isDone) latest.current.onOutcome(isDone ? "done" : "failed");
  }, [isFailed, isDone]);
  useEffect(() => {
    if (!isDone || !isRetried) return;
    // The button he pressed is gone with the failure.
    latest.current.onRetried();
    setRetried(null);
  }, [isDone, isRetried]);

  if (kind === "markdown") {
    return (
      <MarkdownDocument
        text={state.text}
        size={state.size}
        topLevel={4}
        onShown={() => {
          setShown(true);
        }}
      />
    );
  }
  const failed = kind === "failed" ? state : retried;
  if (failed === null) return <Skeleton className="h-24 w-full" />;
  const name = file.fileName;
  return (
    <Alert variant="error">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        <p>{failed.isGone ? t("guide.cannotOpen", { name }) : t("gate.unread", { name })}</p>
        <TraceIdLine traceId={failed.traceId} />
        {failed.isGone ? null : (
          <Button
            type="button"
            variant="neutral-outline"
            size="sm"
            loading={kind === "loading"}
            onClick={() => {
              setRetried(failed);
              failed.retry();
            }}
          >
            {kind === "loading" ? null : <RefreshCw aria-hidden="true" />}
            {t("annotation.retry", { ns: "common" })}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** One Markdown file among the instructions he reads first, under its name. */
export function GuidelineGateFile({ isItsTurn, ...props }: GuidelineGateFileProps): ReactNode {
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <section className="mt-(--space-md) first:mt-0">
      <h3
        ref={title}
        tabIndex={-1}
        data-testid="ws-guideline-gate-file-name"
        className="mb-(--space-sm) border-b border-border pb-(--space-xs) text-(length:--text-label) font-bold text-muted-foreground outline-none"
      >
        {props.file.fileName}
      </h3>
      {isItsTurn ? (
        <Body {...props} onRetried={() => title.current?.focus()} />
      ) : (
        <Skeleton className="h-24 w-full" />
      )}
    </section>
  );
}
