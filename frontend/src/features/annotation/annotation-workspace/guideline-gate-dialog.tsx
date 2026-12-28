import { CircleAlert, Info } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";

import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { listHrefFromWorkspace } from "@/lib/annotation-address";
import { cn } from "@/lib/utils";

import { GUIDELINE_BOX } from "./dimensions";
import { kindOf } from "./guideline-files-context";
import { GuidelineGateFile, type GateOutcome } from "./guideline-gate-file";
import { useGuidelineGate, type GateNote } from "./use-guideline-gate";
import type { OpenGuidelines } from "./workspace-model";

/** Props of {@link GuidelineGateDialog}. */
export interface GuidelineGateDialogProps {
  /** The version he has to read. */
  guidelines: OpenGuidelines;
  /** The window has gone, and nothing has the focus. */
  onGone: () => void;
}

/** Keeps the focus where it is when he presses beside the window, which does not close it. */
function useFocusKept(content: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      const isInside = event.target instanceof Node && content.current?.contains(event.target);
      if (isInside !== true) event.preventDefault();
    };
    document.addEventListener("mousedown", onMouseDown, { capture: true });
    return () => {
      document.removeEventListener("mousedown", onMouseDown, { capture: true });
    };
  }, [content]);
}

/** Why the window is still there. */
function Note({ note }: { note: GateNote }) {
  const { t } = useTranslation("annotationWorkspace");
  if (note.kind === "renewed") {
    return (
      <Alert variant="info" role="status">
        <Info aria-hidden="true" />
        <AlertDescription>{t("gate.renewed")}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="error">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        <p>{t("gate.notRecorded")}</p>
        <TraceIdLine traceId={note.traceId} />
      </AlertDescription>
    </Alert>
  );
}

/** Props of {@link Instructions}. */
interface InstructionsProps {
  guidelines: OpenGuidelines;
  /** Tells whether everything there is to read is there. */
  onRead: (isRead: boolean) => void;
}

/** The instructions in the order of the right column; the names of the files when there is nothing to read here. */
function Instructions({ guidelines, onRead }: InstructionsProps) {
  const { t } = useTranslation("annotationWorkspace");
  const box = useRef<HTMLDivElement>(null);
  /** What became of each file, by its version and place. */
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, GateOutcome>>(new Map());
  const { text, files } = guidelines;
  const guidelineId = guidelines.guidelineId ?? "";
  const keyOf = (index: number) => `${guidelineId}/${String(index)}`;
  const markdown = files.filter((file) => kindOf(file) === "markdown");
  const next = markdown.findIndex(({ index }) => !outcomes.has(keyOf(index)));
  const isRead = markdown.every(({ index }) => outcomes.get(keyOf(index)) === "done");
  const hasText = text.trim() !== "";

  // Another version starts at its beginning.
  useEffect(() => {
    if (box.current !== null) box.current.scrollTop = 0;
  }, [guidelineId]);
  useLayoutEffect(() => {
    onRead(isRead);
  }, [isRead, onRead]);

  return (
    <div
      ref={box}
      role="region"
      aria-label={t("gate.title")}
      tabIndex={0}
      data-testid="ws-guideline-gate-body"
      className={cn(GUIDELINE_BOX, "max-h-[55vh]")}
    >
      {hasText ? (
        <p data-testid="ws-guideline-gate-text" className="whitespace-pre-wrap">
          {text}
        </p>
      ) : null}
      {markdown.map((file, at) => (
        <GuidelineGateFile
          key={keyOf(file.index)}
          guidelines={guidelines}
          guidelineId={guidelineId}
          file={file}
          isItsTurn={next < 0 || at <= next}
          onOutcome={(outcome) => {
            setOutcomes((now) => new Map(now).set(keyOf(file.index), outcome));
          }}
        />
      ))}
      {hasText || markdown.length > 0 ? null : (
        <ul className="list-disc pl-5">
          {files.map(({ index, fileName }) => (
            <li key={index}>{fileName}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 「請先閱讀任務說明」 (spec 04-02 §指引閘門): what the right column has, in one
 * window that has two ways out and no other. It lies over the workspace and
 * takes nothing from it: what he filled in before stays behind it.
 */
export function GuidelineGateDialog({ guidelines, onGone }: GuidelineGateDialogProps) {
  const { t } = useTranslation("annotationWorkspace");
  const [search] = useSearchParams();
  const content = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { confirm, isSending, note } = useGuidelineGate(guidelines);
  const [isRead, setRead] = useState(false);
  useFocusKept(content);

  return (
    <Dialog open>
      <DialogContent
        ref={content}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          button.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onGone();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("gate.title")}</DialogTitle>
        </DialogHeader>
        <Instructions guidelines={guidelines} onRead={setRead} />
        {note === null ? null : <Note note={note} />}
        <DialogFooter>
          <Button asChild variant="outline">
            <Link to={listHrefFromWorkspace(search)} data-testid="ws-guideline-gate-back">
              {t("gate.back")}
            </Link>
          </Button>
          <Button
            ref={button}
            type="button"
            variant="cta"
            loading={isSending}
            aria-disabled={!isRead}
            data-testid="ws-guideline-gate-confirm"
            onClick={confirm}
          >
            {t("gate.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
