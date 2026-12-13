import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link SpanRejection}. */
export interface SpanRejectionProps {
  /** The refusal, naming the marks in the way; null when nothing is refused. */
  message: string | null;
}

/**
 * The refused-selection row of sequence tagging (ui-design §八種預覽互動; M4):
 * the error Alert (`--color-error*`, never the prototype's missing
 * `--color-danger*`) with `role="alert"`, so the refusal is read out and does
 * not rely on the red colour alone.
 */
export function SpanRejection({ message }: SpanRejectionProps) {
  if (message === null) return null;
  return (
    <Alert variant="error" role="alert" data-testid="sequence-span-overlap-error">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
