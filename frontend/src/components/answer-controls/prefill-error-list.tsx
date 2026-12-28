import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link PrefillErrorList}. */
export interface PrefillErrorListProps {
  /** One sentence for each pre-annotation left out, in order; nothing is drawn without any. */
  sentences: readonly string[];
}

/**
 * The pre-annotations that were not brought in, one line each in an error
 * Alert (alert-banner.md, as SpanRejection). The page that uses it words them:
 * where one is and why, never its label or text (Hard Rule 6).
 */
export function PrefillErrorList({ sentences }: PrefillErrorListProps) {
  if (sentences.length === 0) return null;
  return (
    <Alert variant="error" role="status" data-testid="prefill-error-list">
      <AlertDescription>
        <ul className="flex flex-col gap-(--space-xs)">
          {sentences.map((sentence, index) => (
            <li key={index} data-testid="sequence-span-prefill-error">
              {sentence}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
