/** What the account list's focus hand-overs share: whether focus is lost, and where 「重試」 is. */

/** Whether focus is nowhere: the element that had it is gone. */
export function focusIsNowhere(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

/** 「重試」 of the error banner: its last button, after the trace id's copy button. */
export function retryButton(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="alert"] button')].at(-1) ?? null;
}
