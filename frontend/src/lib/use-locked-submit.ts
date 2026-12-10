/**
 * The submit lock a confirm or form dialog shares (UXC-06): while a write is
 * in flight every way out is locked, and a kept dialog puts focus back on its
 * submit button; on close, focus goes back to the button that opened the
 * dialog.
 */
import { useRef, useState, type KeyboardEvent, type RefObject } from "react";

/** What a dialog's write asks of the dialog: close it, or keep it open. */
export type LockedSubmitOutcome = "close" | "keep";

/** A dialog's submit state. */
export interface LockedSubmit {
  /** A write is in flight. */
  submitting: boolean;
  /** The submit button, focused again when the dialog stays open. */
  submitRef: RefObject<HTMLButtonElement | null>;
  /** Runs `write` once at a time, then closes or keeps the dialog by its outcome. */
  run: (write: () => Promise<LockedSubmitOutcome>) => Promise<void>;
}

/**
 * Tracks a dialog's in-flight write. The lock is a ref, set synchronously, so a
 * second press that lands before React re-renders (and before `submitting`
 * turns true in the closure it calls) is still refused; the state only drives
 * what the dialog shows.
 */
export function useLockedSubmit(onClose: () => void): LockedSubmit {
  const [submitting, setSubmitting] = useState(false);
  const lockedRef = useRef(false);
  const submitRef = useRef<HTMLButtonElement>(null);

  const run = async (write: () => Promise<LockedSubmitOutcome>) => {
    if (lockedRef.current) return;
    lockedRef.current = true;
    setSubmitting(true);
    const outcome = await write();
    if (outcome === "close") {
      onClose();
      return;
    }
    lockedRef.current = false;
    setSubmitting(false);
    submitRef.current?.focus();
  };

  return { submitting, submitRef, run };
}

/** The Radix close events a dialog content element takes. */
interface CloseEvents {
  onCloseAutoFocus: (event: Event) => void;
  onEscapeKeyDown: (event: KeyboardEvent | globalThis.KeyboardEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onPointerDownOutside: (event: Event) => void;
}

/**
 * The close handling of a dialog's content: no Esc and no click outside while
 * sending (and never a click outside when `maskCloses` is false); focus back
 * to `returnFocus` on close. An error toast shown over the dialog is the top
 * Radix layer and keeps Esc for itself, so Esc inside the dialog closes it
 * here too.
 */
export function closeEvents(options: {
  /** A write is in flight. */
  submitting: boolean;
  /** Closes the dialog. */
  onClose: () => void;
  /** Where focus goes on close. */
  returnFocus: HTMLElement | null;
  /** A click on the mask closes the dialog when nothing is sending. */
  maskCloses: boolean;
}): CloseEvents {
  const { submitting, onClose, returnFocus, maskCloses } = options;
  return {
    onCloseAutoFocus: (event) => {
      // Radix only returns focus to a Dialog.Trigger; these open from list buttons.
      event.preventDefault();
      returnFocus?.focus();
    },
    onEscapeKeyDown: (event) => {
      if (submitting) event.preventDefault();
    },
    onKeyDown: (event) => {
      if (event.key === "Escape" && !submitting) onClose();
    },
    onPointerDownOutside: (event) => {
      if (submitting || !maskCloses) event.preventDefault();
    },
  };
}
