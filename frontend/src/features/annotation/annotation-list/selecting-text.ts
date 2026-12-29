/** True while the person is selecting text: a click then does not leave the page. */
export function isSelectingText(): boolean {
  return (window.getSelection()?.toString() ?? "") !== "";
}
