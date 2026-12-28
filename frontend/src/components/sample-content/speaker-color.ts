/** How many data colours the avatars share (data-palette.css `--data-regression-*`). */
const COLOURS = 8;

/**
 * How much of a speaker's colour is in the avatar, in percent: the ground takes
 * the rest from what is under it, the letter from the ink (ui-design §頭像的顏色).
 */
export const AVATAR_MIX = { ground: 20, letter: 70 } as const;

/**
 * The data colour of a speaker, from the name alone: the same person has the
 * same one in every item and block. Two people may share one, so the name is
 * always written beside it.
 */
export function speakerColor(name: string): string {
  let sum = 0;
  for (let index = 0; index < name.length; index += 1) {
    sum = (sum * 31 + name.charCodeAt(index)) % COLOURS;
  }
  return `var(--data-regression-${String(sum)})`;
}
