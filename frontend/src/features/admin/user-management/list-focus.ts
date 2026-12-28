/** What the account list's focus hand-overs share, after a delete and after a change of order. */

/** 「重試」 of the error banner: its last button, after the trace id's copy button. */
export function retryButton(): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>('[data-slot="alert"] button')].at(-1) ?? null;
}
