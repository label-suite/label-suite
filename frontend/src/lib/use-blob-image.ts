import { useCallback } from "react";

/** Own one object URL for exactly as long as this image element displays the Blob. */
export function useBlobImage(blob: Blob | null | undefined) {
  return useCallback(
    (element: HTMLImageElement | null) => {
      if (!element || !blob) return;
      const url = URL.createObjectURL(blob);
      element.src = url;
      return () => {
        element.removeAttribute("src");
        URL.revokeObjectURL(url);
      };
    },
    [blob],
  );
}
