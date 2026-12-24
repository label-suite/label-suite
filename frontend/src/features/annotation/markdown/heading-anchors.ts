/**
 * The names of the headings in guidelines (spec 04-02 §說明檔案的三種預覽 第 7、8 條;
 * annotation-workspace-instructions design D9). The only place they are made.
 *
 * The rule must never change: a review reason keeps the anchor of the heading it
 * quotes, and after another rule it would point to the wrong place or to none.
 */

/** The anchor a heading's text gives, before it is told apart from equal ones. */
function anchorOf(text: string): string {
  const anchor = text
    .normalize("NFC")
    .trim()
    // Only English letters: toLowerCase alone would change those of other scripts, too.
    .replace(/[A-Z]/g, (letter) => letter.toLowerCase())
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
  return anchor === "" ? "section" : anchor;
}

/**
 * The anchors of one file's headings, in their order. One that is taken already
 * gets `-2`, `-3` and so on, until it is free.
 *
 * @param texts What each heading says on the screen, without marks and addresses.
 */
export function headingAnchors(texts: readonly string[]): string[] {
  const taken = new Set<string>();
  return texts.map((text) => {
    const first = anchorOf(text);
    let anchor = first;
    for (let count = 2; taken.has(anchor); count += 1) {
      anchor = `${first}-${String(count)}`;
    }
    taken.add(anchor);
    return anchor;
  });
}
