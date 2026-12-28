/** A part whose 「重試」 also says that it was pressed, so the focus can follow. */
export function retrying<Part extends { kind: string; retry?: () => void }>(
  part: Part,
  onRetry: () => void,
): Part {
  const { retry } = part;
  if (retry === undefined) return part;
  return {
    ...part,
    retry: () => {
      onRetry();
      retry();
    },
  };
}
